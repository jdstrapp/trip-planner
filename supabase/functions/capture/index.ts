// Capture: reads a pasted link for the signed-in owner and suggests an entry (Phase 5).
//
// The function fetches the page itself (public web pages only, checked again after every
// redirect), keeps the page's title, description, structured data and text, and asks Claude to
// fill in the entry's fields from them. It returns suggestions only: it never reads or writes
// the database. The app opens them as a new, unsaved entry with every field marked for review.
// The Claude key (ANTHROPIC_API_KEY, a Supabase secret) never leaves this function.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Anthropic from 'npm:@anthropic-ai/sdk@^1.20.0';
import { pipeline } from 'npm:@supabase/middleware@^1.0.0';
import { withSupabase } from 'npm:@supabase/server@^1.10.0';

import { corsHeaders } from '../maps/logic.ts';
import {
  type CaptureAnswer,
  checkUrl,
  cleanExtraction,
  EXTRACT_SCHEMA,
  fromMetadata,
  MAX_PAGE_BYTES,
  MODEL,
  type PageFacts,
  pageFacts,
  privateIPv4,
  privateIPv6,
  SYSTEM,
  userPrompt,
} from './logic.ts';

const KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
const claude = KEY ? new Anthropic({ apiKey: KEY, timeout: 60_000, maxRetries: 1 }) : null;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

class Refused extends Error {}

/** Refuses host names that point at private addresses (when the runtime can look them up). */
async function publicHost(host: string): Promise<void> {
  const lookups: Promise<string[]>[] = [Deno.resolveDns(host, 'A'), Deno.resolveDns(host, 'AAAA')];
  const results = await Promise.allSettled(lookups);
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const ip of r.value) if (privateIPv4(ip) || privateIPv6(ip)) throw new Refused('This link is not a public web page.');
  }
}

/** The page's HTML, following up to four redirects, each one checked; cut at MAX_PAGE_BYTES. */
async function fetchPage(start: URL): Promise<{ html: string; url: string }> {
  let url = start;
  for (let hop = 0; hop < 5; hop++) {
    await publicHost(url.hostname).catch((e) => {
      if (e instanceof Refused) throw e; // lookups the runtime does not support are skipped
    });
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TripPlanner/1.0; +https://jdstrapp.github.io/trip-planner/)', Accept: 'text/html,application/xhtml+xml' },
    });
    if (res.status >= 300 && res.status < 400) {
      const next = checkUrl(new URL(res.headers.get('location') ?? '', url).toString());
      if (typeof next === 'string') throw new Refused(next);
      url = next;
      continue;
    }
    if (!res.ok) throw new Refused(res.status === 403 || res.status === 401 ? 'This site does not let apps read its pages.' : `The page did not load (error ${res.status}).`);
    const type = res.headers.get('content-type') ?? '';
    if (!/text\/html|application\/xhtml/i.test(type)) throw new Refused('This link is not a web page (it may be a PDF or a file).');
    const reader = res.body?.getReader();
    if (!reader) return { html: '', url: url.toString() };
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < MAX_PAGE_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    await reader.cancel().catch(() => undefined);
    const all = new Uint8Array(Math.min(size, MAX_PAGE_BYTES));
    let at = 0;
    for (const c of chunks) {
      const part = c.subarray(0, all.length - at);
      all.set(part, at);
      at += part.length;
      if (at >= all.length) break;
    }
    return { html: new TextDecoder().decode(all), url: url.toString() };
  }
  throw new Refused('The link redirects too many times.');
}

/** Claude's suggestions, or null when Claude is not set up, declines or fails. */
async function ask(f: PageFacts): Promise<CaptureAnswer['fields'] | null> {
  if (!claude) return null;
  try {
    const res = await claude.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: EXTRACT_SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: userPrompt(f) }],
    } as never);
    const msg = res as unknown as { stop_reason: string; content: { type: string; text?: string }[]; usage?: unknown };
    console.log('capture usage', JSON.stringify(msg.usage ?? {}));
    if (msg.stop_reason === 'refusal' || msg.stop_reason === 'max_tokens') return null;
    const text = msg.content.find((b) => b.type === 'text')?.text;
    return text ? cleanExtraction(JSON.parse(text)) : null;
  } catch (e) {
    console.error('Claude request failed', e instanceof Error ? e.message : String(e));
    return null;
  }
}

const handle = pipeline([withSupabase({ auth: 'user' })], async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const body = (await req.json().catch(() => null)) as { url?: unknown } | null;
  const url = checkUrl(body?.url);
  if (typeof url === 'string') return json({ error: url }, 400);
  try {
    const page = await fetchPage(url);
    const facts = pageFacts(page.html, page.url);
    const fields = await ask(facts);
    const answer: CaptureAnswer = fields
      ? { fields, by: 'claude' }
      : { fields: fromMetadata(facts), by: 'page', note: claude ? 'Claude could not read this page, so only its title was used.' : 'Reading pages with Claude is not set up, so only the page title was used.' };
    return json(answer);
  } catch (e) {
    if (e instanceof Refused) return json({ error: e.message }, 422);
    const timeout = e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return json({ error: timeout ? 'The page took too long to load.' : 'The page could not be read.' }, 502);
  }
});

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const res = await handle(req);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
});
