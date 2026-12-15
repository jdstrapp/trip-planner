// Exchange rates (V1.3, change set I; docs/16-change-set-dec-12.md). Two callers:
//
//  * The daily schedule (pg_cron + pg_net, migration 20261216000000): carries the shared secret
//    RATES_CRON_SECRET; stores the last week of Bank of Canada rates and today's currency-api
//    rate for every other currency the app has used in the last 90 days.
//  * The owner's app (signed in; withSupabase verifies the session): "ensure" the rates it needs
//    for some currencies and dates (today, and the days payments were made). Missing ones are
//    fetched and stored.
//
// Only this function writes exchange_rates (service role). No keys: both sources are public.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { pipeline } from 'npm:@supabase/middleware@^1.0.0';
import { withSupabase } from 'npm:@supabase/server@^1.10.0';
import { createClient } from 'npm:@supabase/supabase-js@^2.57.0';

import { sameSecret } from '../gcal/logic.ts';
import { corsHeaders } from '../maps/logic.ts';
import {
  addDays,
  BOC_GROUP_URL,
  cleanRequest,
  covered,
  currencyApiUrls,
  parseBoc,
  parseCurrencyApi,
  type RateRow,
  sourceFor,
} from './logic.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const CRON_SECRET = Deno.env.get('RATES_CRON_SECRET') ?? '';

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const today = () => new Date().toISOString().slice(0, 10);

async function getJson(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function store(rows: RateRow[]): Promise<number> {
  if (!rows.length) return 0;
  const { error } = await admin.from('exchange_rates').upsert(
    rows.map((r) => ({ ...r, fetched_at: new Date().toISOString() })),
    { onConflict: 'currency,rate_date' },
  );
  if (error) throw error;
  return rows.length;
}

async function bocRange(from: string, to: string): Promise<number> {
  const body = await getJson(`${BOC_GROUP_URL}?start_date=${from}&end_date=${to}`);
  return store(parseBoc(body));
}

/** currency-api for one date ('latest' stores under the date the file carries). */
async function currencyApi(date: string, wanted: string[]): Promise<number> {
  const asked = date === today() ? 'latest' : date;
  for (const url of currencyApiUrls(asked)) {
    const body = await getJson(url);
    if (!body) continue;
    const fileDate = String((body as { date?: unknown }).date ?? date).slice(0, 10);
    return store(parseCurrencyApi(body, wanted, asked === 'latest' ? fileDate : date));
  }
  return 0;
}

async function daily() {
  const t = today();
  let stored = await bocRange(addDays(t, -7), t);
  const { data } = await admin.from('exchange_rates').select('currency').eq('source', 'currency-api').gte('rate_date', addDays(t, -90));
  const { data: paid } = await admin.from('payments').select('currency').not('currency', 'is', null);
  const wanted = [...new Set([...(data ?? []), ...(paid ?? [])].map((r) => String(r.currency)))].filter((c) => sourceFor(c) === 'currency-api' && c !== 'CAD');
  if (wanted.length) stored += await currencyApi(t, wanted);
  return json({ ok: true, stored });
}

async function ensure(body: unknown) {
  const t = today();
  const { currencies, dates } = cleanRequest(body, t);
  const all = [...new Set([...dates, t])].sort();
  if (!currencies.length) return json({ ok: true, stored: 0 });
  const { data: have } = await admin.from('exchange_rates').select('currency,rate_date').in('currency', currencies).gte('rate_date', addDays(all[0], -7)).lte('rate_date', t);
  const rows = (have ?? []) as { currency: string; rate_date: string }[];
  let stored = 0;
  const missing = (c: string, d: string) => !covered(rows, c, d);

  const boc = currencies.filter((c) => sourceFor(c) === 'boc');
  const bocDates = all.filter((d) => boc.some((c) => missing(c, d)));
  if (bocDates.length) stored += await bocRange(addDays(bocDates[0], -7), bocDates[bocDates.length - 1]);

  const other = currencies.filter((c) => sourceFor(c) === 'currency-api');
  const otherDates = all.filter((d) => other.some((c) => missing(c, d))).slice(-30);
  for (const d of otherDates) stored += await currencyApi(d, other.filter((c) => missing(c, d)));
  return json({ ok: true, stored });
}

const userHandler = pipeline([withSupabase({ auth: 'user' })], async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { action?: string } | null;
  try {
    if (body?.action === 'ensure') return await ensure(body);
    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    console.error('rates action failed', body?.action, e);
    return json({ error: 'Rates are not available right now.' }, 500);
  }
});

Deno.serve(async (req: Request) => {
  if (req.headers.get('x-rates-cron') !== null) {
    if (!CRON_SECRET || !sameSecret(req.headers.get('x-rates-cron'), CRON_SECRET)) return json({ error: 'Not allowed.' }, 401);
    return daily().catch((e) => {
      console.error('rates daily failed', e);
      return json({ error: 'daily failed' }, 500);
    });
  }
  const cors = corsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const res = await userHandler(req);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
});
