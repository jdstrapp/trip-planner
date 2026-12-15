// Google Calendar sync (V1.2, docs/15-google-calendar-sync.md). One function, three callers:
//
//  * The owner's app (signed in; withSupabase verifies the session): connect, finish the Google
//    sign-in, disconnect, turn sync on or off for a trip, and sync a trip now.
//  * The 5-minute schedule (pg_cron + pg_net, migration 20261215000000): carries the shared
//    secret GCAL_CRON_SECRET; pushes changed trips, pulls Google edits every 30 minutes in case a
//    notification was lost, and renews Google's notification channels before they expire.
//  * Google's push notifications: carry the channel's random token, checked against the stored
//    one; anything else is ignored.
//
// Google tokens, the client secret, channel secrets and sync tokens never leave the server. The
// function only touches calendars it created (scope calendar.app.created) and saves entries
// through the app's own save_entry, so the app's checks apply. Archive, never delete.
// verify_jwt is off (supabase/config.jsonc) so Google's notifications reach it; the app's calls
// are verified by withSupabase.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { pipeline } from 'npm:@supabase/middleware@^1.0.0';
import { withSupabase } from 'npm:@supabase/server@^1.10.0';
import { createClient } from 'npm:@supabase/supabase-js@^2.57.0';

import { corsHeaders } from '../maps/logic.ts';
import { buildEntryPayload, type DayRow, type PlaceRow, type TripContext, type TripRow } from '../trip-mcp/logic.ts';
import {
  ARCHIVED_NOTE,
  authUrl,
  b64url,
  CALENDAR_API,
  CALENDAR_SCOPE,
  changedFields,
  desiredEvents,
  emailFromIdToken,
  fieldsText,
  GCAL_NOTE_KEY,
  gcalNote,
  GOOGLE_REVOKE,
  GOOGLE_TOKEN,
  inputFromGoogle,
  needsWrite,
  plainGoogleError,
  REDIRECT_URI,
  sameSecret,
  snapshotFromGoogle,
  snapshotOf,
  toGoogle,
  type Desired,
  type Field,
  type GoogleEvent,
  type Snapshot,
  type SyncEntry,
} from './logic.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const CLIENT_ID = Deno.env.get('GOOGLE_CALENDAR_CLIENT_ID') ?? '';
const CLIENT_SECRET = Deno.env.get('GOOGLE_CALENDAR_CLIENT_SECRET') ?? '';
const CRON_SECRET = Deno.env.get('GCAL_CRON_SECRET') ?? '';
const WEBHOOK_URL = `${SUPABASE_URL}/functions/v1/gcal`;
const ENTRY_SELECT = '*,stay:entry_stays(*),transport:entry_transports(*),payments(*),deadlines:cancellation_deadlines(*)';
const PULL_EVERY_MS = 30 * 60_000;
const RENEW_BEFORE_MS = 24 * 3600_000;
const CHANNEL_TTL_S = 7 * 24 * 3600;

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

class Plain extends Error {}

// ---------------------------------------------------------------------------------------------
// Google calls
// ---------------------------------------------------------------------------------------------

type Sync = {
  trip_id: string;
  owner_id: string;
  enabled: boolean;
  google_calendar_id: string | null;
  calendar_summary: string | null;
  sync_token: string | null;
  channel_id: string | null;
  channel_resource_id: string | null;
  channel_token: string | null;
  channel_expires_at: string | null;
  dirty: boolean;
  last_pulled_at: string | null;
};

const tokens = new Map<string, string>();

async function accessToken(owner: string): Promise<string> {
  const cached = tokens.get(owner);
  if (cached) return cached;
  const { data: refresh, error } = await admin.rpc('gcal_token', { p_owner: owner });
  if (error) throw error;
  if (!refresh) throw new Plain('Google Calendar is not connected.');
  const res = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: refresh as string, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.access_token) {
    const text = body?.error === 'invalid_grant' ? 'Google access was removed or ran out. Connect Google Calendar again.' : `Google sign-in failed (${res.status}).`;
    await admin.from('google_connections').update({ status: 'error', last_error: text, updated_at: new Date().toISOString() }).eq('owner_id', owner);
    throw new Plain(text);
  }
  tokens.set(owner, body.access_token);
  return body.access_token;
}

type GResult = { status: number; body: any };

async function gcal(owner: string, method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<GResult> {
  const token = await accessToken(owner);
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${CALENDAR_API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const out = res.status === 204 ? null : await res.json().catch(() => null);
    const slow = res.status === 429 || (res.status === 403 && /rateLimit/i.test(JSON.stringify(out ?? '')));
    if (slow && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      continue;
    }
    return { status: res.status, body: out };
  }
}

function must(r: GResult, okStatuses: number[] = [200]): any {
  if (!okStatuses.includes(r.status)) throw new Plain(plainGoogleError(r.status, r.body));
  return r.body;
}

const cal = (id: string) => `/calendars/${encodeURIComponent(id)}`;

// ---------------------------------------------------------------------------------------------
// Loading a trip
// ---------------------------------------------------------------------------------------------

async function loadTrip(tripId: string): Promise<{ ctx: TripContext; entries: SyncEntry[]; owner: string }> {
  const [trip, places, days, entries] = await Promise.all([
    admin.from('trips').select('id,owner_id,name,exact_start_date,exact_end_date,approximate_timing,interests,home_time_zone,home_currency,default_time_format,archived_at').eq('id', tripId).single(),
    admin.from('places').select('id,name,country,first_day,last_day,night_count,sort_order').eq('trip_id', tripId).order('sort_order'),
    admin.from('trip_days').select('id,date,place_id,night_covered').eq('trip_id', tripId).order('date'),
    admin.from('entries').select(ENTRY_SELECT).eq('trip_id', tripId),
  ]);
  for (const r of [trip, places, days, entries]) if (r.error) throw r.error;
  const { owner_id, ...t } = trip.data as TripRow & { owner_id: string };
  const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
  const list = (entries.data as any[]).map((e) => ({ ...e, stay: one(e.stay), transport: one(e.transport) })) as SyncEntry[];
  return { ctx: { trip: t, places: places.data as PlaceRow[], days: days.data as DayRow[] }, entries: list, owner: owner_id };
}

async function loadSync(tripId: string): Promise<Sync | null> {
  const { data, error } = await admin.from('trip_calendar_sync').select('*').eq('trip_id', tripId).maybeSingle();
  if (error) throw error;
  return data as Sync | null;
}

async function saveSync(tripId: string, patch: Partial<Sync> & Record<string, unknown>) {
  const { error } = await admin.from('trip_calendar_sync').update({ ...patch, updated_at: new Date().toISOString() }).eq('trip_id', tripId);
  if (error) throw error;
}

type Row = { id: string; kind: string; source_id: string; google_event_id: string; etag: string | null; pushed: Snapshot | Record<string, never> };

async function loadRows(tripId: string): Promise<Row[]> {
  const { data, error } = await admin.from('calendar_events').select('id,kind,source_id,google_event_id,etag,pushed').eq('trip_id', tripId);
  if (error) throw error;
  return data as Row[];
}

const isSnap = (p: Row['pushed']): p is Snapshot => !!p && 'title' in p;

// ---------------------------------------------------------------------------------------------
// App → Google
// ---------------------------------------------------------------------------------------------

/** Up to `n` at a time, in order. */
async function each<T>(items: T[], n: number, f: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await f(items[i++]);
  }));
}

async function writeEvent(owner: string, calendarId: string, d: Desired, existingId: string | null): Promise<{ id: string; etag: string }> {
  const body = toGoogle(d);
  if (existingId) {
    const r = await gcal(owner, 'PUT', `${cal(calendarId)}/events/${encodeURIComponent(existingId)}`, { ...body, id: existingId });
    if (r.status === 200) return { id: r.body.id, etag: r.body.etag };
    if (r.status !== 404 && r.status !== 410) must(r);
  }
  const ins = await gcal(owner, 'POST', `${cal(calendarId)}/events`, body);
  if (ins.status === 200) return { id: ins.body.id, etag: ins.body.etag };
  // The ID was used before (an event deleted in Google): bring that event back.
  if (ins.status === 409) {
    const put = must(await gcal(owner, 'PUT', `${cal(calendarId)}/events/${encodeURIComponent(d.eventId)}`, body));
    return { id: put.id, etag: put.etag };
  }
  must(ins);
  throw new Plain('Google did not save the event.');
}

async function pushTrip(tripId: string): Promise<void> {
  const sync = await loadSync(tripId);
  if (!sync?.enabled || !sync.google_calendar_id) return;
  const calendarId = sync.google_calendar_id;
  // Clear the flag first: a change made during the push marks the trip again.
  await saveSync(tripId, { dirty: false, dirty_at: null });
  const { ctx, entries, owner } = await loadTrip(tripId);
  if (sync.calendar_summary !== ctx.trip.name) {
    must(await gcal(owner, 'PATCH', cal(calendarId), { summary: ctx.trip.name }));
    await saveSync(tripId, { calendar_summary: ctx.trip.name });
  }
  const desired = desiredEvents(ctx, entries);
  const rows = await loadRows(tripId);
  const byKey = new Map(rows.map((r) => [`${r.kind}:${r.source_id}`, r]));
  const wanted = new Set(desired.map((d) => `${d.kind}:${d.sourceId}`));

  await each(desired, 4, async (d) => {
    const row = byKey.get(`${d.kind}:${d.sourceId}`);
    const snap = snapshotOf(d);
    if (row && isSnap(row.pushed) && !needsWrite(row.pushed, snap)) return;
    const saved = await writeEvent(owner, calendarId, d, row?.google_event_id ?? null);
    const rec = { trip_id: tripId, owner_id: owner, kind: d.kind, source_id: d.sourceId, google_event_id: saved.id, etag: saved.etag, pushed: snap, last_synced_at: new Date().toISOString() };
    const { error } = await admin.from('calendar_events').upsert(rec, { onConflict: 'trip_id,kind,source_id' });
    if (error) throw error;
  });

  await each(rows.filter((r) => !wanted.has(`${r.kind}:${r.source_id}`)), 4, async (r) => {
    const del = await gcal(owner, 'DELETE', `${cal(calendarId)}/events/${encodeURIComponent(r.google_event_id)}`);
    if (![200, 204, 404, 410].includes(del.status)) must(del);
    const { error } = await admin.from('calendar_events').delete().eq('id', r.id);
    if (error) throw error;
  });
  await saveSync(tripId, { last_pushed_at: new Date().toISOString(), last_error: null, last_error_at: null });
}

// ---------------------------------------------------------------------------------------------
// Google → app
// ---------------------------------------------------------------------------------------------

/** Saves the entry with the given update_entry fields and a To check note. False if refused. */
async function saveFromGoogle(owner: string, ctx: TripContext, e: SyncEntry, input: Record<string, unknown>, note: ReturnType<typeof gcalNote>): Promise<string | null> {
  const built = buildEntryPayload(input, ctx, e as never);
  if (!built.ok) return built.errors.join(' ');
  const payload = { ...built.payload, custom_metadata: { ...((built.payload.custom_metadata as object) ?? {}), [GCAL_NOTE_KEY]: note } };
  const { error } = await admin.rpc('gcal_save_entry', { p_owner: owner, p: payload });
  if (error) return error.message;
  return null;
}

/** Reads what changed in the trip's calendar since the last pull and applies it. */
async function pullTrip(tripId: string): Promise<void> {
  const sync = await loadSync(tripId);
  if (!sync?.enabled || !sync.google_calendar_id) return;
  const owner = sync.owner_id;
  const calendarId = sync.google_calendar_id;

  // Collect the changed events (all of them on a first or expired sync).
  const changed: GoogleEvent[] = [];
  let calendarZone = 'UTC';
  let token = sync.sync_token;
  let page: string | undefined;
  let next: string | undefined;
  for (;;) {
    const q = new URLSearchParams({ showDeleted: 'true', maxResults: '250' });
    if (token) q.set('syncToken', token);
    if (page) q.set('pageToken', page);
    const r = await gcal(owner, 'GET', `${cal(calendarId)}/events?${q}`);
    if (r.status === 410 && token) {
      // Google forgot the sync point: read everything again.
      token = null;
      page = undefined;
      changed.length = 0;
      continue;
    }
    const body = must(r);
    calendarZone = body.timeZone ?? calendarZone;
    changed.push(...(body.items ?? []));
    page = body.nextPageToken;
    next = body.nextSyncToken;
    if (!page) break;
  }

  const rows = await loadRows(tripId);
  const byEvent = new Map(rows.map((r) => [r.google_event_id, r]));
  const mine = changed.filter((ev) => byEvent.has(ev.id));
  if (mine.length) {
    const { ctx, entries } = await loadTrip(tripId);
    const desired = new Map(desiredEvents(ctx, entries).map((d) => [`${d.kind}:${d.sourceId}`, d]));
    const now = new Date();
    for (const ev of mine) {
      const row = byEvent.get(ev.id)!;
      const e = row.kind === 'entry' ? entries.find((x) => x.id === row.source_id) : undefined;

      if (ev.status === 'cancelled') {
        // Deleted in Google: the entry is archived (reversible); money dates come back.
        await admin.from('calendar_events').delete().eq('id', row.id);
        if (e && !e.archived_at) {
          await saveFromGoogle(owner, ctx, e, {}, gcalNote(ARCHIVED_NOTE, [], now));
          const { error } = await admin.rpc('gcal_set_archived', { p_owner: owner, p_entry: e.id, p_archived: true });
          if (error) throw error;
        }
        continue;
      }
      if (ev.etag && ev.etag === row.etag) continue; // the app's own write
      const current = snapshotFromGoogle(ev, calendarZone);
      if (!current || !isSnap(row.pushed)) continue;
      const fields = changedFields(row.pushed, current);
      if (!fields.length) {
        await admin.from('calendar_events').update({ etag: ev.etag }).eq('id', row.id);
        continue;
      }
      const forcePush = () => admin.from('calendar_events').update({ etag: ev.etag, pushed: {} }).eq('id', row.id);
      if (row.kind !== 'entry' || !e) {
        await forcePush(); // one way: the app's values go back
        continue;
      }
      const want = desired.get(`entry:${e.id}`);
      const appChanged = !want || changedFields(row.pushed, snapshotOf(want)).length > 0;
      if (appChanged && e.updated_at && ev.updated && new Date(e.updated_at) > new Date(ev.updated)) {
        // Both changed; the app's change is newer and wins (docs 15 rule 6).
        await saveFromGoogle(owner, ctx, e, {}, gcalNote(`Your change in Google Calendar (${fieldsText(fields)}) was replaced by a newer change made here.`, fields, now));
        await forcePush();
        continue;
      }
      const mapped = inputFromGoogle(e, fields, current);
      const refused =
        'refused' in mapped
          ? mapped.refused
          : await saveFromGoogle(
              owner,
              ctx,
              e,
              mapped.input as Record<string, unknown>,
              gcalNote(appChanged ? `Changed in Google Calendar (${fieldsText(fields)}), replacing a change made here.` : `Changed in Google Calendar: ${fieldsText(fields)}.`, fields, now),
            );
      if (refused) {
        await saveFromGoogle(owner, ctx, e, {}, gcalNote(`A change in Google Calendar was not saved and was put back: ${refused}.`, [], now));
        await forcePush();
        continue;
      }
      await admin.from('calendar_events').update({ etag: ev.etag, pushed: current, last_synced_at: now.toISOString() }).eq('id', row.id);
    }
  }
  await saveSync(tripId, { sync_token: next ?? token, last_pulled_at: new Date().toISOString() });
}

// ---------------------------------------------------------------------------------------------
// Notification channels
// ---------------------------------------------------------------------------------------------

async function stopChannel(sync: Sync) {
  if (!sync.channel_id || !sync.channel_resource_id) return;
  await gcal(sync.owner_id, 'POST', '/channels/stop', { id: sync.channel_id, resourceId: sync.channel_resource_id }).catch(() => null);
}

async function watch(sync: Sync) {
  if (!sync.google_calendar_id) return;
  await stopChannel(sync);
  const id = crypto.randomUUID();
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const r = must(await gcal(sync.owner_id, 'POST', `${cal(sync.google_calendar_id)}/events/watch`, { id, type: 'web_hook', address: WEBHOOK_URL, token, params: { ttl: String(CHANNEL_TTL_S) } }));
  await saveSync(sync.trip_id, { channel_id: id, channel_resource_id: r.resourceId, channel_token: token, channel_expires_at: new Date(Number(r.expiration)).toISOString() });
}

// ---------------------------------------------------------------------------------------------
// Running a trip, with its error kept for the status line
// ---------------------------------------------------------------------------------------------

async function runTrip(tripId: string, what: { pull?: boolean; push?: boolean }) {
  try {
    if (what.pull) await pullTrip(tripId);
    if (what.push) await pushTrip(tripId);
  } catch (e) {
    const text = e instanceof Plain ? e.message : 'The sync did not finish. It will try again in a few minutes.';
    console.error('gcal sync failed', tripId, e);
    await admin.from('trip_calendar_sync').update({ last_error: text, last_error_at: new Date().toISOString(), dirty: true }).eq('trip_id', tripId);
    throw e;
  }
}

async function cron(): Promise<Response> {
  await admin.from('google_oauth_states').delete().lt('created_at', new Date(Date.now() - 10 * 60_000).toISOString());
  const { data, error } = await admin.from('trip_calendar_sync').select('*').eq('enabled', true);
  if (error) throw error;
  const now = Date.now();
  for (const s of data as Sync[]) {
    try {
      if (!s.channel_expires_at || new Date(s.channel_expires_at).getTime() - now < RENEW_BEFORE_MS) await watch(s);
      const due = !s.last_pulled_at || now - new Date(s.last_pulled_at).getTime() > PULL_EVERY_MS;
      if (s.dirty || due) await runTrip(s.trip_id, { pull: true, push: true });
    } catch {
      // kept on the trip's status line; the next run tries again
    }
  }
  return json({ ok: true });
}

async function webhook(req: Request): Promise<Response> {
  const channel = req.headers.get('x-goog-channel-id');
  const token = req.headers.get('x-goog-channel-token');
  const state = req.headers.get('x-goog-resource-state');
  const { data } = await admin.from('trip_calendar_sync').select('*').eq('channel_id', channel ?? '').maybeSingle();
  const s = data as Sync | null;
  // Unknown or wrong channel: ignored, with the same answer.
  if (!s?.enabled || !sameSecret(token, s.channel_token)) return new Response(null, { status: 200 });
  // Answer Google at once; the sync carries on after the reply.
  if (state !== 'sync') EdgeRuntime.waitUntil(runTrip(s.trip_id, { pull: true, push: true }).catch(() => null));
  return new Response(null, { status: 200 });
}

// ---------------------------------------------------------------------------------------------
// The owner's actions
// ---------------------------------------------------------------------------------------------

function ownerFrom(req: Request): string {
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const part = jwt.split('.')[1] ?? '';
  const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')));
  return claims.sub as string;
}

async function sha256(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}

async function enable(owner: string, tripId: string) {
  const { ctx } = await loadTrip(tripId);
  if (ctx.trip.archived_at) throw new Plain('Restore the trip first.');
  let sync = await loadSync(tripId);
  let calendarId = sync?.google_calendar_id ?? null;
  if (calendarId) {
    const r = await gcal(owner, 'GET', cal(calendarId));
    if (r.status === 404 || r.status === 403 || r.body?.deleted) calendarId = null;
    else must(r);
  }
  if (!calendarId) {
    const made = must(await gcal(owner, 'POST', '/calendars', { summary: ctx.trip.name, timeZone: ctx.trip.home_time_zone, description: 'Made by Trip Planner. Events change when the trip changes.' }));
    calendarId = made.id as string;
    await admin.from('calendar_events').delete().eq('trip_id', tripId); // a new calendar starts empty
  }
  const row = { trip_id: tripId, owner_id: owner, enabled: true, google_calendar_id: calendarId, calendar_summary: ctx.trip.name, sync_token: null, dirty: true, last_error: null, last_error_at: null, updated_at: new Date().toISOString() };
  const { error } = await admin.from('trip_calendar_sync').upsert(row, { onConflict: 'trip_id' });
  if (error) throw error;
  // Read Google first (an event changed while sync was off), then write, then listen.
  await runTrip(tripId, { pull: true, push: true });
  sync = await loadSync(tripId);
  if (sync) await watch(sync);
}

async function disable(tripId: string) {
  const sync = await loadSync(tripId);
  if (!sync) return;
  if (sync.enabled) await stopChannel(sync).catch(() => null);
  await saveSync(tripId, { enabled: false, channel_id: null, channel_resource_id: null, channel_token: null, channel_expires_at: null, sync_token: null, dirty: false });
}

const userHandler = pipeline([withSupabase({ auth: 'user' })], async (req: Request, { supabase }: { supabase: any }) => {
  const owner = ownerFrom(req);
  const body = (await req.json().catch(() => null)) as { action?: string; trip_id?: string; code?: string; state?: string } | null;
  const tripOk = async () => {
    // The owner's own trip: RLS decides.
    const { data } = await supabase.from('trips').select('id').eq('id', body?.trip_id ?? '').maybeSingle();
    if (!data) throw new Plain('Trip not found.');
    return data.id as string;
  };
  try {
    switch (body?.action) {
      case 'start': {
        if (!CLIENT_ID || !CLIENT_SECRET) throw new Plain('Google Calendar is not set up on the server.');
        const state = b64url(crypto.getRandomValues(new Uint8Array(24)));
        const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
        const { error } = await admin.from('google_oauth_states').insert({ state, owner_id: owner, code_verifier: verifier });
        if (error) throw error;
        return json({ url: authUrl(CLIENT_ID, state, b64url(await sha256(verifier))) });
      }
      case 'finish': {
        const { data: st } = await admin.from('google_oauth_states').select('*').eq('state', body.state ?? '').eq('owner_id', owner).maybeSingle();
        await admin.from('google_oauth_states').delete().eq('state', body.state ?? '');
        if (!st || Date.now() - new Date(st.created_at).getTime() > 10 * 60_000) throw new Plain('That sign-in link expired. Try Connect again.');
        const res = await fetch(GOOGLE_TOKEN, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ code: body.code ?? '', client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT_URI, grant_type: 'authorization_code', code_verifier: st.code_verifier }),
        });
        const t = await res.json().catch(() => null);
        if (!res.ok || !t?.refresh_token) throw new Plain('Google did not finish the sign-in. Try Connect again.');
        if (!String(t.scope ?? '').includes(CALENDAR_SCOPE)) {
          await fetch(`${GOOGLE_REVOKE}?token=${encodeURIComponent(t.refresh_token)}`, { method: 'POST' }).catch(() => null);
          throw new Plain('Google Calendar access was not ticked. Try Connect again and allow the calendar access.');
        }
        const email = emailFromIdToken(t.id_token);
        const { error } = await admin.rpc('gcal_save_token', { p_owner: owner, p_email: email, p_scopes: t.scope ?? '', p_token: t.refresh_token });
        if (error) throw error;
        tokens.delete(owner);
        return json({ email });
      }
      case 'disconnect': {
        const { data: trips } = await admin.from('trip_calendar_sync').select('*').eq('owner_id', owner).eq('enabled', true);
        for (const s of (trips ?? []) as Sync[]) await stopChannel(s).catch(() => null);
        const { data: refresh } = await admin.rpc('gcal_token', { p_owner: owner });
        if (refresh) await fetch(`${GOOGLE_REVOKE}?token=${encodeURIComponent(refresh as string)}`, { method: 'POST' }).catch(() => null);
        const { error } = await admin.rpc('gcal_forget', { p_owner: owner });
        if (error) throw error;
        tokens.delete(owner);
        return json({ ok: true });
      }
      case 'enable':
        await enable(owner, await tripOk());
        return json({ ok: true });
      case 'disable':
        await disable(await tripOk());
        return json({ ok: true });
      case 'sync': {
        const id = await tripOk();
        const s = await loadSync(id);
        if (s?.enabled) await runTrip(id, { pull: !!s.sync_token, push: true });
        return json({ ok: true });
      }
      default:
        return json({ error: 'Unknown action.' }, 400);
    }
  } catch (e) {
    if (e instanceof Plain) return json({ error: e.message }, 409);
    console.error('gcal action failed', body?.action, e);
    return json({ error: 'That did not work. Try again in a minute.' }, 500);
  }
});

Deno.serve(async (req: Request) => {
  // Google's notifications: no body, identified by their channel headers.
  if (req.headers.get('x-goog-channel-id')) return webhook(req);
  if (req.headers.get('x-gcal-cron') !== null) {
    if (!CRON_SECRET || !sameSecret(req.headers.get('x-gcal-cron'), CRON_SECRET)) return json({ error: 'Not allowed.' }, 401);
    return cron().catch((e) => {
      console.error('gcal cron failed', e);
      return json({ error: 'cron failed' }, 500);
    });
  }
  const cors = corsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const res = await userHandler(req);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
});

export type { Field };
