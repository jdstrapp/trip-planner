// What's this? (V3.4, docs/14; owner decisions Dec 26, 2026): the signed-in owner sends a photo or
// a name with their position, or the position alone ("What's here?"), and Claude answers like a
// local guide, with whether they can go in and sources. It also reads a journal photo ("what did I have?") when asked.
//   * At most 40 questions in 24 hours, counted in the database before Claude is called. A question
//     that fails is given back.
//   * The photo and position go to Claude for the answer and are not stored or logged here.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Anthropic from 'npm:@anthropic-ai/sdk@^1.21.0';
import { pipeline } from 'npm:@supabase/middleware@^1.0.0';
import { withSupabase } from 'npm:@supabase/server@^1.10.0';
import { createClient } from 'npm:@supabase/supabase-js@^2.57.0';

import { corsHeaders } from '../maps/logic.ts';
import { ANSWER_TOOL, ASK_SYSTEM, askPrompt, cleanAnswer, DAILY_QUESTIONS, MODEL, READ_SCHEMA, readPrompt, readRequest, textAnswer, type Answer, type AskRequest, type ReadRequest } from './logic.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? '';

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const anthropic = ANTHROPIC_KEY ? new Anthropic({ apiKey: ANTHROPIC_KEY }) : null;
const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as const;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
class Plain extends Error {}

const image = (data: string) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });

async function ask(r: AskRequest): Promise<Answer> {
  const messages: any[] = [{ role: 'user', content: [...(r.photo ? [image(r.photo)] : []), { type: 'text', text: askPrompt(r, new Date().toISOString().slice(0, 10)) }] }];
  for (let turn = 0; turn < 3; turn++) {
    const res: any = await (anthropic as any).beta.messages.create(
      {
        model: MODEL,
        max_tokens: 6000,
        ...FALLBACK,
        system: ASK_SYSTEM,
        output_config: { effort: 'low' },
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 4 }, ANSWER_TOOL],
        messages,
      },
      { timeout: 120_000, maxRetries: 1 },
    );
    if (res.stop_reason === 'refusal') throw new Plain('Claude could not answer this one.');
    if (res.stop_reason === 'schema_enforcement_failed') throw new Plain('The answer did not come through. Ask again.');
    const call = (res.content as any[]).find((b) => b.type === 'tool_use' && b.name === 'answer');
    if (call && res.stop_reason === 'tool_use') {
      const answer = cleanAnswer(call.input);
      if (answer) return answer;
    }
    if (res.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: res.content });
      continue;
    }
    const said = textAnswer((res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join(''));
    if (said && res.stop_reason === 'end_turn') return said;
    break;
  }
  throw new Plain('The answer did not come through. Ask again.');
}

async function readPhoto(r: ReadRequest): Promise<string> {
  const res: any = await (anthropic as any).beta.messages.create(
    {
      model: MODEL,
      max_tokens: 2000,
      ...FALLBACK,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: READ_SCHEMA } },
      messages: [{ role: 'user', content: [image(r.photo), { type: 'text', text: readPrompt(r) }] }],
    },
    { timeout: 60_000, maxRetries: 1 },
  );
  if (res.stop_reason !== 'end_turn') throw new Plain('The photo could not be read. Type it instead.');
  const text = (res.content as any[]).find((b) => b.type === 'text')?.text ?? '{}';
  return String(JSON.parse(text).had ?? '').trim().slice(0, 500);
}

function ownerFrom(req: Request): string | null {
  try {
    const part = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').split('.')[1] ?? '';
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))).sub ?? null;
  } catch {
    return null;
  }
}

// The owner's session is verified by withSupabase (as in alerts); the owner id is the token's subject.
const ownerCall = pipeline([withSupabase({ auth: 'user' })], async (req: Request) => {
  const owner = ownerFrom(req);
  if (!owner) return json({ error: 'Sign in first.' }, 401);
  const r = readRequest(await req.json().catch(() => null));
  if (typeof r === 'string') return json({ error: r }, 400);
  if (r.action === 'left') {
    const { count, error } = await admin.from('claude_questions').select('id', { count: 'exact', head: true }).eq('owner_id', owner).gt('asked_at', new Date(Date.now() - 86_400_000).toISOString());
    if (error) return json({ error: 'That did not work. Try again in a minute.' }, 500);
    return json({ left: Math.max(0, DAILY_QUESTIONS - (count ?? 0)) });
  }
  if (!anthropic) return json({ error: 'Questions need the Claude API key on the server.' }, 409);
  const { data: taken, error } = await admin.rpc('take_claude_question', { p_owner: owner, p_kind: r.action === 'ask' ? 'whats_this' : 'journal_photo', p_limit: DAILY_QUESTIONS });
  if (error) {
    console.error('question count failed', error.message);
    return json({ error: 'That did not work. Try again in a minute.' }, 500);
  }
  if (!taken) return json({ error: `You have asked ${DAILY_QUESTIONS} questions in the last 24 hours. More come back as the day goes on.`, left: 0 }, 429);
  const { id, left } = taken as { id: string; left: number };
  try {
    return json(r.action === 'ask' ? { answer: await ask(r), left } : { had: await readPhoto(r), left });
  } catch (e) {
    await admin.from('claude_questions').delete().eq('id', id);
    if (e instanceof Plain) return json({ error: e.message }, 409);
    // Only the kind of failure is logged, never the question, photo or position.
    console.error('question failed', r.action, e instanceof Error ? `${e.name} ${(e as { status?: number }).status ?? ''}` : 'unknown');
    return json({ error: 'Claude did not answer. Try again in a minute.' }, 502);
  }
});

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Not allowed.' }, 405);
  const res = await ownerCall(req);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
});
