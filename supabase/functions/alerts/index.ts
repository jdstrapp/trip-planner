// V3.3 alerts and notifications (docs/06 V3.3, docs/14 §8). Three jobs:
//   * briefings (hourly schedule): writes the weekly or daily briefing that is due, stores it and
//     sends a push notification. Code writes the plan, deadlines and gaps; Claude Opus 5.5 (owner,
//     Dec 19, 2026) researches news, weather and advice with web search and writes their wording.
//     Without ANTHROPIC_API_KEY the briefing still goes out with the code-written sections.
//   * urgent (every 15 minutes): from 2 days before a trip to its end, reads the official feeds
//     (USGS earthquakes, GDACS disasters, Canada's travel advice), keeps items that touch a
//     planned entry by place and date (code), stores them and pushes the ones that matter.
//     Three times a day it also looks for strikes and protests (news.ts; owner, Dec 27, 2026):
//     Claude searches the news, code keeps those at the trip's own places and times.
//   * the owner's own calls: a test notification, "write today's briefing now" and "check for alerts
//     now" (change request 102): the official feeds at once, the news search at most once an hour.
// Schedules call it with the shared cron secret (GCAL_CRON_SECRET). Owner calls need their sign-in.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Anthropic from 'npm:@anthropic-ai/sdk@^1.21.0';
import { pipeline } from 'npm:@supabase/middleware@^1.0.0';
import { withSupabase } from 'npm:@supabase/server@^1.10.0';
import { createClient } from 'npm:@supabase/supabase-js@^2.57.0';

import { corsHeaders } from '../maps/logic.ts';
import { sameSecret } from '../gcal/logic.ts';
import {
  addDays,
  airPeak,
  buildDaily,
  buildWeekly,
  dayPlan,
  dueBriefing,
  headline,
  wakeZone,
  wallClock,
  watchingAlerts,
  type BEntry,
  type Air,
  type BriefingBody,
  type BTrip,
  type ClaudeDaily,
  type ClaudeWeekly,
  type DueBriefing,
} from '../../../src/domain/briefing.ts';
import {
  ADVICE_FEED,
  adviceChanges,
  adviceFor,
  adviceUrl,
  affected,
  affectedText,
  deadTokens,
  EXPO_PUSH,
  GDACS_FEED,
  gdacsItems,
  homeToday,
  pushesFor,
  pushMessages,
  USGS_FEED,
  usgsItems,
  watchPoints,
  type FeedItem,
  type PushData,
} from './logic.ts';
import { BRIEFING_MODEL, DAILY_SCHEMA, dailyFormatPrompt, dailyResearchPrompt, FORMAT_SYSTEM, localLanguage, WEEKLY_SCHEMA, weeklyFormatPrompt, weeklyResearchPrompt } from './prompts.ts';
import {
  CALLED_OFF,
  checkAgain,
  cleanNews,
  instantOf,
  NEWS_SCHEMA,
  newsDue,
  newsFormatPrompt,
  newsKey,
  newsPrompt,
  newsStep,
  occasions,
  sameStory,
  touchedBy,
  touchedText,
  whereNow,
  type KnownAlert,
  type NewsItem,
} from './news.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const CRON_SECRET = Deno.env.get('GCAL_CRON_SECRET') ?? '';
const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
// Optional cap on scheduled briefings per trip, e.g. for a test trip: "trip-uuid:5,other-uuid:2".
// Counts briefings written with Claude; at the cap the trip's scheduled briefings stop.
const BRIEFING_LIMITS = new Map(
  (Deno.env.get('BRIEFING_LIMITS') ?? '')
    .split(',')
    .map((x) => x.trim().split(':'))
    .filter(([id, n]) => id && Number(n) >= 0)
    .map(([id, n]) => [id, Number(n)] as const),
);
// Booking details (confirmation numbers) are not readable by the server, as for calendar sync:
// briefings leave out "Book by" dates; cancellation deadlines and payments still show.
const ENTRY_SELECT = '*,stay:entry_stays(*),transport:entry_transports(*),payments(*),deadlines:cancellation_deadlines(*)';

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const anthropic = ANTHROPIC_KEY ? new Anthropic({ apiKey: ANTHROPIC_KEY }) : null;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
class Plain extends Error {}

// ---------------------------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------------------------

type TripRow = BTrip & { id: string; owner_id: string; archived_at: string | null };
type PlaceRow = { id: string; name: string; country: string | null; first_day: string | null; last_day: string | null; sort_order: number };
type DayRow = { id: string; date: string; place_id: string | null };
type Loaded = { trip: TripRow; places: PlaceRow[]; days: DayRow[]; entries: BEntry[] };

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

async function loadTrip(tripId: string): Promise<Loaded> {
  const [trip, places, days, entries] = await Promise.all([
    admin.from('trips').select('id,owner_id,name,exact_start_date,exact_end_date,home_time_zone,archived_at').eq('id', tripId).single(),
    admin.from('places').select('id,name,country,first_day,last_day,sort_order').eq('trip_id', tripId).order('sort_order'),
    admin.from('trip_days').select('id,date,place_id').eq('trip_id', tripId).order('date'),
    admin.from('entries').select(ENTRY_SELECT).eq('trip_id', tripId),
  ]);
  for (const r of [trip, places, days, entries]) if (r.error) throw r.error;
  const list = (entries.data as any[]).map((e) => ({ ...e, stay: one(e.stay), transport: one(e.transport), booking: null, payments: e.payments ?? [], deadlines: e.deadlines ?? [] })) as BEntry[];
  return { trip: trip.data as TripRow, places: places.data as PlaceRow[], days: days.data as DayRow[], entries: list };
}

/** Trips with dates whose briefing or watch window is open (8 weeks before to the day after). */
async function activeTrips(now: Date): Promise<TripRow[]> {
  const { data, error } = await admin.from('trips').select('id,owner_id,name,exact_start_date,exact_end_date,home_time_zone,archived_at').is('archived_at', null).not('exact_start_date', 'is', null).not('exact_end_date', 'is', null);
  if (error) throw error;
  return (data as TripRow[]).filter((t) => {
    const today = wallClock(now, t.home_time_zone).date;
    return today >= addDays(t.exact_start_date!, -57) && today <= addDays(t.exact_end_date!, 1);
  });
}

// ---------------------------------------------------------------------------------------------
// Push notifications
// ---------------------------------------------------------------------------------------------

async function push(owner: string, title: string, body: string, data: PushData): Promise<number> {
  const { data: rows, error } = await admin.from('push_devices').select('token').eq('owner_id', owner);
  if (error) throw error;
  const tokens = (rows ?? []).map((r: { token: string }) => r.token);
  if (!tokens.length) return 0;
  const res = await fetch(EXPO_PUSH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(pushMessages(tokens, title, body, data)),
    signal: AbortSignal.timeout(15_000),
  });
  const out = await res.json().catch(() => null);
  const dead = deadTokens(tokens, out);
  if (dead.length) await admin.from('push_devices').delete().in('token', dead);
  return tokens.length - dead.length;
}

// ---------------------------------------------------------------------------------------------
// Claude: research with web search, then the notes as the briefing's JSON
// ---------------------------------------------------------------------------------------------

const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as const;

/** Notes from web research, with the web addresses Claude cited kept beside each passage. */
async function research(prompt: string, maxSearches: number): Promise<string> {
  const messages: any[] = [{ role: 'user', content: prompt }];
  for (let turn = 0; turn < 4; turn++) {
    const res: any = await (anthropic as any).beta.messages.create({
      model: BRIEFING_MODEL,
      max_tokens: 8000,
      ...FALLBACK,
      output_config: { effort: 'medium' },
      tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: maxSearches }],
      messages,
    });
    if (res.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: res.content });
      continue;
    }
    if (res.stop_reason === 'refusal') throw new Plain('Claude declined the research.');
    return (res.content as any[])
      .filter((b) => b.type === 'text')
      .map((b) => {
        const cites = (b.citations ?? []).map((c: any) => (c.url ? ` [${c.title ?? 'source'}](${c.url})` : '')).join('');
        return `${b.text}${cites}`;
      })
      .join('')
      .trim();
  }
  throw new Plain('The research did not finish.');
}

async function format<T>(schema: object, content: string): Promise<T> {
  const res: any = await (anthropic as any).beta.messages.create({
    model: BRIEFING_MODEL,
    max_tokens: 6000,
    ...FALLBACK,
    system: FORMAT_SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content }],
  });
  if (res.stop_reason !== 'end_turn') throw new Plain(`Formatting stopped (${res.stop_reason}).`);
  const text = (res.content as any[]).find((b) => b.type === 'text')?.text ?? '';
  return JSON.parse(text) as T;
}

// ---------------------------------------------------------------------------------------------
// Briefings
// ---------------------------------------------------------------------------------------------

/** The places of a date and the next day, by the trip days (before the trip: its first places). */
function placesAround(l: Loaded, date: string, during: boolean): PlaceRow[] {
  const dates = during ? [date, addDays(date, 1)] : [l.trip.exact_start_date!, addDays(l.trip.exact_start_date!, 1)];
  const ids = [...new Set(l.days.filter((d) => dates.includes(d.date) && d.place_id).map((d) => d.place_id!))];
  const found = ids.map((id) => l.places.find((p) => p.id === id)).filter((p): p is PlaceRow => !!p);
  return found.length ? found : l.places.slice(0, 1);
}

/** What the trip's last briefing said (Claude's lines only), for the next one not to repeat. */
async function toldBefore(tripId: string): Promise<string[]> {
  const { data } = await admin.from('briefings').select('body').eq('trip_id', tripId).eq('status', 'ready').not('model', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
  const sections = ((data as { body?: BriefingBody } | null)?.body?.sections ?? []).filter((s) => s.key !== 'weather');
  return sections.flatMap((s) => s.items.filter((i) => i.ai).map((i) => `${s.title}: ${i.text.slice(0, 240)}`)).slice(0, 30);
}

/**
 * The day's air quality in each place, from Open-Meteo (no key; CC BY 4.0). It gets only the place's
 * position to about 10 km: a hotel's pin there, rounded. A place without one, or no answer, is left out.
 */
async function airFor(l: Loaded, places: PlaceRow[], date: string): Promise<Air[]> {
  const found = await Promise.all(
    places.map(async (p): Promise<Air | null> => {
      const here = l.entries.filter((e) => !e.archived_at && (e as BEntry & { place_id?: string | null }).place_id === p.id && e.latitude != null && e.longitude != null && !e.transport);
      const at = here.find((e) => e.stay) ?? here[0];
      if (!at) return null;
      try {
        const data = await getJson(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${at.latitude!.toFixed(1)}&longitude=${at.longitude!.toFixed(1)}&hourly=us_aqi&timezone=auto&start_date=${date}&end_date=${date}`);
        const aqi = airPeak(data, date);
        return aqi == null ? null : { place: p.name, aqi };
      } catch (e) {
        console.error('air quality', p.name, e);
        return null;
      }
    }),
  );
  return found.filter((a): a is Air => !!a);
}

async function writeBriefing(l: Loaded, due: DueBriefing, opts: { replace?: boolean } = {}): Promise<{ id: string; pushed: number } | null> {
  const { trip } = l;
  if (opts.replace) await admin.from('briefings').delete().eq('trip_id', trip.id).eq('kind', due.kind).eq('for_date', due.forDate);
  // One per trip, kind and date: a second run finds the row and stops.
  const { data: row, error } = await admin
    .from('briefings')
    .insert({ trip_id: trip.id, owner_id: trip.owner_id, kind: due.kind, for_date: due.forDate, time_zone: due.zone, title: 'Briefing', status: 'writing' })
    .select('id')
    .maybeSingle();
  if (error) {
    if ((error as { code?: string }).code === '23505') return null;
    throw error;
  }
  const id = (row as { id: string }).id;
  const told = await toldBefore(trip.id);
  let body: BriefingBody;
  let note: string | null = null;
  try {
    if (due.kind === 'daily') {
      const places = placesAround(l, due.forDate, due.during);
      const hotel = l.entries.find((e) => !e.archived_at && e.stay && e.stay.check_in_day <= due.forDate && due.forDate < addDays(e.stay.check_in_day, e.stay.nights));
      let claude: ClaudeDaily | null = null;
      if (anthropic) {
        try {
          const notes = await research(
            dailyResearchPrompt({
              date: due.forDate,
              during: due.during,
              places: places.map((p) => p.name),
              countries: [...new Set(places.map((p) => p.country).filter((c): c is string => !!c))],
              hotel: hotel ? hotel.stay!.accommodation_name || hotel.title : null,
              hotelPoint: hotel?.latitude != null && hotel.longitude != null ? { lat: hotel.latitude, lng: hotel.longitude } : null,
              plan: dayPlan(l.entries, due.forDate).map((p) => `${p.time ?? ''} ${p.text}`.trim()),
              told,
            }),
            8,
          );
          claude = await format<ClaudeDaily>(DAILY_SCHEMA, dailyFormatPrompt(notes, localLanguage(places[0]?.country)));
        } catch (e) {
          note = e instanceof Plain ? e.message : 'News and weather could not be gathered this time.';
          console.error('briefing research failed', trip.id, e);
        }
      }
      body = buildDaily({ air: await airFor(l, places, due.forDate), forDate: due.forDate, place: places[0]?.name ?? null, entries: l.entries, homeZone: trip.home_time_zone, claude });
    } else {
      let claude: ClaudeWeekly | null = null;
      if (anthropic) {
        try {
          const notes = await research(
            weeklyResearchPrompt({ date: due.forDate, tripName: trip.name, start: trip.exact_start_date!, end: trip.exact_end_date!, places: l.places.map((p) => ({ name: p.name, country: p.country, first: p.first_day, last: p.last_day })), told }),
            10,
          );
          claude = await format<ClaudeWeekly>(WEEKLY_SCHEMA, weeklyFormatPrompt(notes));
        } catch (e) {
          note = e instanceof Plain ? e.message : 'News and weather could not be gathered this time.';
          console.error('briefing research failed', trip.id, e);
        }
      }
      body = buildWeekly({ forDate: due.forDate, trip, entries: l.entries, claude });
    }
  } catch (e) {
    await admin.from('briefings').update({ status: 'failed', error: 'The briefing could not be written.', updated_at: new Date().toISOString() }).eq('id', id);
    throw e;
  }
  const head = headline(body, trip.name);
  if (!anthropic) note = 'News, weather and advice are added once the Claude API key is set.';
  const { error: upd } = await admin
    .from('briefings')
    .update({ title: head.title, body: { ...body, note }, status: 'ready', error: null, model: anthropic ? BRIEFING_MODEL : null, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (upd) throw upd;
  const pushed = await push(trip.owner_id, head.title, head.body, { type: 'briefing', trip_id: trip.id, id }).catch((e) => {
    console.error('briefing push failed', e);
    return 0;
  });
  if (pushed) await admin.from('briefings').update({ pushed_at: new Date().toISOString() }).eq('id', id);
  return { id, pushed };
}

async function briefingsCron(now: Date): Promise<string[]> {
  const report: string[] = [];
  for (const t of await activeTrips(now)) {
    try {
      const l = await loadTrip(t.id);
      const limit = BRIEFING_LIMITS.get(t.id);
      if (limit !== undefined) {
        const { count } = await admin.from('briefings').select('id', { count: 'exact', head: true }).eq('trip_id', t.id).eq('status', 'ready').not('model', 'is', null);
        if ((count ?? 0) >= limit) {
          report.push(`${t.name}: limit of ${limit} reached`);
          continue;
        }
      }
      const due = dueBriefing(l.trip, l.entries, now);
      report.push(`${t.name}: ${due ? `${due.kind} ${due.forDate}` : 'none due'}`);
      if (due) await writeBriefing(l, due);
    } catch (e) {
      console.error('briefing failed', t.id, e);
      report.push(`${t.name}: failed: ${errorText(e)}`);
    }
  }
  return report;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e));

/** "Write today's briefing now" (owner): today's daily during the trip window, else this week's. */
function dueNow(l: Loaded, now: Date): DueBriefing {
  const start = l.trip.exact_start_date!;
  const end = l.trip.exact_end_date!;
  const home = wallClock(now, l.trip.home_time_zone).date;
  if (home > start && home <= addDays(end, 1)) {
    for (let d = addDays(start, 1); d <= end; d = addDays(d, 1)) {
      const zone = wakeZone(l.trip, l.entries, d);
      if (wallClock(now, zone).date === d) return { kind: 'daily', forDate: d, zone, during: true };
    }
  }
  if (home >= addDays(start, -7) && home <= start) return { kind: 'daily', forDate: home, zone: l.trip.home_time_zone, during: false };
  return { kind: 'weekly', forDate: home, zone: l.trip.home_time_zone, during: false };
}

// ---------------------------------------------------------------------------------------------
// Urgent alerts (official feeds)
// ---------------------------------------------------------------------------------------------

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { 'User-Agent': 'TripPlanner/1.0 (trip planning app)' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}
async function getText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': 'TripPlanner/1.0 (trip planning app)' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.text();
}

async function saveAlert(trip: TripRow, row: Record<string, unknown>, shouldPush: boolean, pushTitle: string, pushBody: string) {
  const { data, error } = await admin
    .from('trip_alerts')
    .upsert({ trip_id: trip.id, owner_id: trip.owner_id, ...row }, { onConflict: 'trip_id,source,source_key', ignoreDuplicates: true })
    .select('id');
  if (error) throw error;
  const id = (data as { id: string }[] | null)?.[0]?.id;
  if (!id || !shouldPush) return; // already known, or not worth a notification
  const n = await push(trip.owner_id, pushTitle, pushBody, { type: 'alert', trip_id: trip.id, id }).catch(() => 0);
  if (n) await admin.from('trip_alerts').update({ pushed_at: new Date().toISOString() }).eq('id', id);
}

async function urgentCron(now: Date) {
  const trips = (await activeTrips(now)).filter((t) => watchingAlerts(t, now));
  if (!trips.length) return;
  await officialCheck(trips, now);
  for (const t of trips) await newsCheck(t, now).catch((e) => console.error('news check failed', t.id, e));
}

/** Reads the official feeds for these trips; returns the ones that did not answer. */
async function officialCheck(trips: TripRow[], now: Date): Promise<string[]> {
  const missed: string[] = [];
  const [quakes, disasters, advice] = await Promise.all([
    getJson(USGS_FEED).then(usgsItems).catch((e) => (console.error('usgs', e), missed.push('USGS earthquakes'), [] as FeedItem[])),
    getText(GDACS_FEED).then(gdacsItems).catch((e) => (console.error('gdacs', e), missed.push('GDACS disasters'), [] as FeedItem[])),
    getJson(ADVICE_FEED).catch((e) => (console.error('advice', e), missed.push('Canada’s travel advice'), null)),
  ]);
  for (const t of trips) {
    try {
      const l = await loadTrip(t.id);
      const points = watchPoints(l.entries);
      const today = homeToday(l.trip, now);
      for (const item of [...quakes, ...disasters]) {
        const hit = affected(item, points, today);
        if (!hit.length) continue;
        const text = affectedText(hit);
        await saveAlert(
          t,
          {
            source: item.source,
            source_key: item.key,
            category: item.category,
            severity: item.severity,
            title: item.title,
            summary: `${item.title}. Source: ${item.credit}.`,
            summary_ai: false,
            original_url: item.url,
            original_language: 'en',
            sources: [{ name: item.credit, url: item.url }],
            source_count: 1,
            official: true,
            confirmed: true,
            starts_at: item.from,
            ends_at: item.to,
            latitude: item.lat,
            longitude: item.lng,
            affected_entry_ids: [...new Set(hit.map((p) => p.entryId))],
            affected_text: text,
          },
          pushesFor(item.severity, hit.length),
          item.severity === 'warning' ? `Warning: ${item.category === 'weather' ? 'weather' : 'hazard'} near your plans` : 'Alert near your plans',
          `${item.title}. Affects: ${text}`,
        );
      }
      if (advice) await checkAdvice(t, l, advice, now);
    } catch (e) {
      console.error('urgent failed', t.id, e);
      missed.push(t.name);
    }
  }
  return missed;
}

async function checkAdvice(t: TripRow, l: Loaded, feed: unknown, now: Date) {
  const countries = [...new Set(l.places.map((p) => p.country).filter((c): c is string => !!c))];
  const current = adviceFor(feed, countries);
  const { data: watch } = await admin.from('alert_watch').select('advice').eq('trip_id', t.id).maybeSingle();
  const stored = ((watch as { advice?: Record<string, { level: number; regional: boolean; updated: string }> } | null)?.advice ?? {}) as Record<string, { level: number; regional: boolean; updated: string }>;
  for (const c of adviceChanges(current, stored)) {
    const a = c.advice;
    const levelChange = c.kind === 'level';
    await saveAlert(
      t,
      {
        source: 'travel.gc.ca',
        source_key: `${a.iso}-${a.updated}`,
        category: 'advice',
        severity: levelChange ? 'warning' : 'information',
        title: levelChange ? `Canada's travel advice for ${a.name} changed: ${a.text}${a.regional ? ' (with regional advisories)' : ''}` : `Canada's travel advice for ${a.name} was updated`,
        summary: levelChange ? `The advice is now "${a.text}". Read the page for what changed and where.` : `${a.updateType}. The advice level stays "${a.text}".`,
        summary_ai: false,
        original_url: adviceUrl(a),
        original_language: 'en',
        sources: [{ name: 'Travel.gc.ca', url: adviceUrl(a) }],
        official: true,
        confirmed: true,
        starts_at: new Date(now).toISOString(),
      },
      levelChange,
      `Travel advice changed: ${a.name}`,
      `Canada now says "${a.text}" for ${a.name}.`,
    );
  }
  const next = Object.fromEntries(current.map((a) => [a.iso, { level: a.level, regional: a.regional, updated: a.updated }]));
  await admin.from('alert_watch').upsert({ trip_id: t.id, advice: next, last_official_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString() });
}

// ---------------------------------------------------------------------------------------------
// Urgent alerts: strikes and protests at the trip's own places and times (news.ts)
// ---------------------------------------------------------------------------------------------

/** Takes the look for this trip, so two runs never do it twice. False: another run has it. */
async function claimNews(tripId: string, before: string | null, at: string): Promise<boolean> {
  await admin.from('alert_watch').upsert({ trip_id: tripId }, { onConflict: 'trip_id', ignoreDuplicates: true });
  const q = admin.from('alert_watch').update({ last_news_at: at }).eq('trip_id', tripId);
  const { data, error } = await (before ? q.eq('last_news_at', before) : q.is('last_news_at', null)).select('trip_id');
  if (error) throw error;
  return !!data?.length;
}

/**
 * The owner's "Check for alerts". The official feeds are read at once, unless they were in the last
 * two minutes; the news search, which costs, runs at most once an hour and goes on in the background.
 */
async function checkNow(t: TripRow, now: Date): Promise<{ found: number; missed: string[]; news: 'looking' | 'recent' | 'none' }> {
  const count = async () => {
    const { count: n, error } = await admin.from('trip_alerts').select('id', { count: 'exact', head: true }).eq('trip_id', t.id);
    if (error) throw error;
    return n ?? 0;
  };
  const { data, error } = await admin.from('alert_watch').select('last_official_at,last_news_at').eq('trip_id', t.id).maybeSingle();
  if (error) throw error;
  const watch = data as { last_official_at: string | null; last_news_at: string | null } | null;
  const before = await count();
  const missed = checkAgain(watch?.last_official_at ?? null, now, 2) ? await officialCheck([t], now) : [];
  const found = Math.max(0, (await count()) - before);
  if (!anthropic || BRIEFING_LIMITS.has(t.id)) return { found, missed, news: 'none' };
  const last = watch?.last_news_at ?? null;
  if (!checkAgain(last, now, 60)) return { found, missed, news: 'recent' };
  const l = await loadTrip(t.id);
  const here = whereNow(l.trip, l.entries, now);
  const all = occasions(l.trip, l.entries, l.days, l.places, now, here.date);
  if (!all.length) return { found, missed, news: 'none' };
  if (!(await claimNews(t.id, last, now.toISOString()))) return { found, missed, news: 'looking' };
  EdgeRuntime.waitUntil(
    findNews(t, l, all, here).catch(async (e) => {
      console.error('news check now failed', t.id, e);
      await admin.from('alert_watch').update({ last_news_at: last }).eq('trip_id', t.id);
    }),
  );
  return { found, missed, news: 'looking' };
}

async function newsCheck(t: TripRow, now: Date) {
  // A trip with a cap on its briefings (a test trip) costs nothing here either.
  if (!anthropic || BRIEFING_LIMITS.has(t.id)) return;
  const l = await loadTrip(t.id);
  const here = whereNow(l.trip, l.entries, now);
  const { data: watch, error } = await admin.from('alert_watch').select('last_news_at').eq('trip_id', t.id).maybeSingle();
  if (error) throw error;
  const before = (watch as { last_news_at: string | null } | null)?.last_news_at ?? null;
  if (!newsDue(here, before)) return;
  const all = occasions(l.trip, l.entries, l.days, l.places, now, here.date);
  if (!all.length) return;
  if (!(await claimNews(t.id, before, now.toISOString()))) return;
  try {
    await findNews(t, l, all, here);
  } catch (e) {
    // One more try at the next run, only within the first half hour of the slot.
    if (here.minute < 30) await admin.from('alert_watch').update({ last_news_at: before }).eq('trip_id', t.id);
    throw e;
  }
}

async function findNews(t: TripRow, l: Loaded, all: ReturnType<typeof occasions>, here: { date: string; zone: string }) {
  const { data, error } = await admin
    .from('trip_alerts')
    .select('id,source_key,category,severity,title,starts_at,ends_at,latitude,longitude')
    .eq('trip_id', t.id)
    .eq('source', 'news')
    .gte('ends_at', new Date(Date.parse(`${here.date}T00:00:00Z`) - 86_400_000).toISOString());
  if (error) throw error;
  const known = (data ?? []) as KnownAlert[];
  const until = addDays(here.date, 7);
  const places = l.places
    .map((p) => ({ p, dates: l.days.filter((d) => d.place_id === p.id && d.date >= here.date && d.date <= until).map((d) => d.date) }))
    .filter((x) => x.dates.length)
    .map(({ p, dates }) => ({ name: p.name, country: p.country, dates: dates.length > 1 ? `${dates[0]} to ${dates[dates.length - 1]}` : dates[0] }));
  const journeys = l.entries
    .filter((e) => all.some((o) => o.entryId === e.id && o.kind === 'journey'))
    .map((e) => `${e.transport!.transport_mode} ${[e.transport!.origin, e.transport!.destination].filter(Boolean).join(' to ')} on ${all.find((o) => o.entryId === e.id)!.first}${e.transport!.provider_number ? ` (${e.transport!.provider_number})` : ''}`);
  const notes = await research(newsPrompt({ today: here.date, places, journeys, known: known.map((k) => ({ key: k.source_key, title: k.title })) }), 5);
  const { items } = await format<{ items: NewsItem[] }>(NEWS_SCHEMA, newsFormatPrompt(notes, here.date));
  for (const item of cleanNews(items)) {
    if (item.to_date < here.date) continue;
    await keepNews(t, item, touchedBy(item, all), known, here.zone);
  }
}

async function keepNews(t: TripRow, item: NewsItem, hit: ReturnType<typeof occasions>, known: KnownAlert[], zoneHere: string) {
  const old = sameStory(item, known);
  const step = newsStep(item, hit.length, old);
  if (step.action === 'skip') return;
  const zone = hit.find((o) => o.zone)?.zone ?? zoneHere;
  const text = touchedText(hit);
  const facts = {
    summary: item.summary || null,
    summary_ai: true,
    original_url: item.sources[0].url,
    sources: item.sources,
    source_count: step.count,
    official: step.official,
    confirmed: step.confirmed,
    checked_at: new Date().toISOString(),
  };
  const place = {
    starts_at: instantOf(item.from_date, item.from_time ?? '00:00', zone),
    ends_at: instantOf(item.to_date, item.to_time ?? '23:59', zone),
    latitude: item.points[0]?.lat ?? null,
    longitude: item.points[0]?.lng ?? null,
    affected_entry_ids: [...new Set(hit.map((o) => o.entryId))],
    affected_text: text,
  };
  const pushTitle = item.category === 'strike' ? 'Strike affects your plans' : 'Protest near your plans';
  if (step.action === 'save') {
    const title = step.confirmed ? item.title : `Unconfirmed reports: ${item.title}`;
    await saveAlert(t, { source: 'news', source_key: newsKey(item), category: item.category, severity: step.severity, title, ...facts, ...place }, step.push, pushTitle, `${item.title}. Affects: ${text}`);
    return;
  }
  const off = step.action === 'call_off';
  const title = off ? `${CALLED_OFF}${old!.title}` : step.confirmed ? item.title : `Unconfirmed reports: ${item.title}`;
  const { error } = await admin
    .from('trip_alerts')
    // A confirmed or called-off story shows again even if its earlier version was dismissed.
    .update({ title, severity: step.severity, ...facts, ...(off ? {} : place), ...(step.action === 'update' ? {} : { dismissed_at: null }) })
    .eq('id', old!.id);
  if (error) throw error;
  if (!step.push) return;
  const n = await push(t.owner_id, off ? `${item.category === 'strike' ? 'Strike' : 'Protest'} called off` : pushTitle, off ? old!.title : `${item.title}. Affects: ${text}`, { type: 'alert', trip_id: t.id, id: old!.id }).catch(() => 0);
  if (n) await admin.from('trip_alerts').update({ pushed_at: new Date().toISOString() }).eq('id', old!.id);
}

// ---------------------------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------------------------

function ownerFrom(req: Request): string | null {
  try {
    const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const part = jwt.split('.')[1] ?? '';
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))).sub ?? null;
  } catch {
    return null;
  }
}

// The owner's session is verified by withSupabase (as in gcal); the owner id is the token's subject.
const ownerCall = pipeline([withSupabase({ auth: 'user' })], async (req: Request, { supabase: userClient }: { supabase: any }) => {
  const owner = ownerFrom(req)!;
  const body = (await req.json().catch(() => null)) as { action?: string; trip_id?: string } | null;
  try {
    switch (body?.action) {
      case 'test_push': {
        const n = await push(owner, 'Trip Planner', 'Notifications work. Briefings and alerts will arrive like this.', { type: 'test' });
        if (!n) throw new Plain('No phone is registered for notifications yet. Open the iPhone app and allow notifications.');
        return json({ sent: n });
      }
      case 'briefing_now': {
        const { data: t } = await userClient.from('trips').select('id').eq('id', body.trip_id ?? '').maybeSingle();
        if (!t) throw new Plain('Trip not found.');
        const l = await loadTrip(t.id);
        if (!l.trip.exact_start_date || !l.trip.exact_end_date) throw new Plain('The trip needs exact dates for briefings.');
        const due = dueNow(l, new Date());
        // Written in the background: it can take a minute or two with web research.
        EdgeRuntime.waitUntil(writeBriefing(l, due, { replace: true }).catch((e) => console.error('briefing_now failed', e)));
        return json({ started: true, kind: due.kind, for_date: due.forDate });
      }
      case 'check_alerts': {
        const { data: t } = await userClient.from('trips').select('id').eq('id', body.trip_id ?? '').maybeSingle();
        if (!t) throw new Plain('Trip not found.');
        const now = new Date();
        const { trip } = await loadTrip(t.id);
        if (trip.archived_at || !trip.exact_start_date || !trip.exact_end_date) throw new Plain('Alerts need a trip with exact dates.');
        if (homeToday(trip, now) > addDays(trip.exact_end_date, 1)) throw new Plain('This trip is over.');
        return json({ ...(await checkNow(trip, now)), checked_at: now.toISOString() });
      }
      default:
        return json({ error: 'Unknown action.' }, 400);
    }
  } catch (e) {
    if (e instanceof Plain) return json({ error: e.message }, 409);
    console.error('alerts action failed', body?.action, e);
    return json({ error: 'That did not work. Try again in a minute.' }, 500);
  }
});

Deno.serve(async (req: Request) => {
  if (req.headers.get('x-alerts-cron') !== null) {
    if (!CRON_SECRET || !sameSecret(req.headers.get('x-alerts-cron'), CRON_SECRET)) return json({ error: 'Not allowed.' }, 401);
    const body = (await req.json().catch(() => null)) as { action?: string; at?: string; wait?: boolean } | null;
    // A check by hand (same secret): "at" runs the briefings as at that time, "wait" answers with the result.
    const at = body?.at ? new Date(body.at) : null;
    const now = at && !Number.isNaN(at.getTime()) ? at : new Date();
    const work: Promise<unknown> = body?.action === 'urgent' ? urgentCron(new Date()) : body?.action === 'briefings' ? briefingsCron(now) : Promise.resolve();
    if (body?.wait) {
      try {
        return json({ ok: true, report: await work });
      } catch (e) {
        return json({ ok: false, error: errorText(e) }, 500);
      }
    }
    // Answer the schedule at once; the work goes on in the background.
    EdgeRuntime.waitUntil(work.catch((e) => console.error('alerts cron failed', body?.action, e)));
    return json({ ok: true });
  }
  const cors = corsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const res = await ownerCall(req);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
});
