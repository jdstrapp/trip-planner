// Google Calendar sync rules (V1.2, docs/15-google-calendar-sync.md). Pure code, tested in
// tests/gcal.test.ts: which entries become events, what each event says, and how an edit made in
// Google maps back onto an entry. Times are worked out here with the app's own time code; Google
// never decides a day, a night or an overlap.
import { addDays, daysBetween } from '../../../src/domain/dates.ts';
import { localToUtc, utcToLocal } from '../../../src/domain/time.ts';
import { timeFixed } from '../../../src/domain/timing.ts';
import type { EntryFieldsInput, EntryRow, TripContext } from '../trip-mcp/logic.ts';

// ---------------------------------------------------------------------------------------------
// Fixed settings
// ---------------------------------------------------------------------------------------------

/** Only calendars the app makes; email to show which Google account is connected. */
export const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.app.created'];
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
export const REDIRECT_URI = 'https://jdstrapp.github.io/trip-planner/google-callback';
export const APP_URL = 'https://jdstrapp.github.io/trip-planner/';
export const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE = 'https://oauth2.googleapis.com/revoke';
export const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';

/** The line between the owner's notes and the app's footer in an event's description. */
export const SEPARATOR = '———— Trip Planner ————';
/** Shown on an entry archived because its Google event was deleted (docs 15 §4). */
export const ARCHIVED_NOTE = 'Archived because its Google Calendar event was deleted. Nothing was cancelled or changed with the provider.';
/** custom_metadata key for the latest To check note from Google Calendar. */
export const GCAL_NOTE_KEY = 'gcal_change';

/**
 * Event colours by type (owner, Dec 14, 2026), from Google's fixed event palette:
 * 3 Grape, 6 Tangerine, 7 Peacock, 10 Basil, 11 Tomato. Other types use the calendar's colour.
 */
export const TYPE_COLORS: Record<string, string> = {
  Stay: '3',
  'Getting around': '7',
  'Tours and tickets': '10',
  Restaurants: '6',
  'Cafés and treats': '6',
};
export const MONEY_COLOR = '11';

const DEFAULT_CHECK_IN = '15:00';
const DEFAULT_CHECK_OUT = '11:00';

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

export type Kind = 'entry' | 'payment' | 'deadline';

/** A time as the app means it: an instant with its zone, or a whole local date. */
export type When = { at: string; tz: string } | { date: string };

/** What an event says. `pushed` in calendar_events holds this as last written. */
export type Snapshot = { title: string; start: When; end: When; location: string; description: string; color?: string | null };

export type Desired = Snapshot & {
  kind: Kind;
  sourceId: string;
  eventId: string;
  /** Entries go both ways; payment and deadline events are app → Google only. */
  twoWay: boolean;
};

type PaymentWithId = NonNullable<EntryRow['payments']>[number] & { id: string };
type DeadlineWithId = NonNullable<EntryRow['deadlines']>[number] & { id: string };
export type SyncEntry = Omit<EntryRow, 'payments' | 'deadlines'> & { payments?: PaymentWithId[]; deadlines?: DeadlineWithId[]; updated_at?: string };

/** A Google event as read back (only the fields the app uses). */
export type GoogleEvent = {
  id: string;
  status?: string;
  etag?: string;
  updated?: string;
  summary?: string;
  location?: string;
  description?: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
  extendedProperties?: { private?: Record<string, string> };
};

// ---------------------------------------------------------------------------------------------
// Which entries are in the calendar, and what each event says
// ---------------------------------------------------------------------------------------------

/** Google event IDs use base32hex (0-9, a-v): a letter for the kind plus the UUID's hex digits. */
export function eventIdFor(kind: Kind, sourceId: string): string {
  return `${kind === 'entry' ? 'e' : kind === 'payment' ? 'p' : 'd'}${sourceId.replace(/-/g, '').toLowerCase()}`;
}

const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

/** The entry's own start and end (all types but stays and journeys). Null: no date at all. */
function entryWhen(e: SyncEntry, ctx: TripContext): { start: When; end: When } | null {
  if (e.start_at && e.start_time_zone) {
    const start: When = { at: e.start_at, tz: e.start_time_zone };
    const end: When = e.end_at ? { at: e.end_at, tz: e.end_time_zone ?? e.start_time_zone } : start;
    return { start, end };
  }
  const day = e.day_id ? ctx.days.find((d) => d.id === e.day_id) : undefined;
  return day ? { start: { date: day.date }, end: { date: addDays(day.date, 1) } } : null;
}

/**
 * A stay is an all-day bar over its nights: check-in day up to, not including, check-out day
 * (owner, Dec 14, 2026). Back-to-back hotels then sit end to end, the same in every time zone.
 * Arrival and departure times go in the event's text (stayTimesText).
 */
function stayWhen(e: SyncEntry): { start: When; end: When } | null {
  const s = e.stay;
  if (!s?.check_in_day || !s.nights) return null;
  const checkOut = s.check_out_day ?? addDays(s.check_in_day, s.nights);
  return { start: { date: s.check_in_day }, end: { date: checkOut } };
}

/** "Arrive 13:30 · Leave 10:00 · Check-in from 15:00 · Check-out by 11:00", local at the stay. */
export function stayTimesText(e: SyncEntry): string {
  const s = e.stay;
  if (!s) return '';
  const zone = e.start_time_zone ?? e.end_time_zone;
  const arrive = e.start_at && zone ? utcToLocal(e.start_at, e.start_time_zone ?? zone).time : null;
  const leave = e.end_at && zone ? utcToLocal(e.end_at, e.end_time_zone ?? zone).time : null;
  return [
    arrive ? `Arrive ${arrive}` : '',
    leave ? `Leave ${leave}` : '',
    `Check-in from ${hhmm(s.check_in_time) ?? DEFAULT_CHECK_IN}`,
    `Check-out by ${hhmm(s.check_out_time) ?? DEFAULT_CHECK_OUT}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** A journey from departure to arrival, each in its own zone. */
function journeyWhen(e: SyncEntry, ctx: TripContext): { start: When; end: When } | null {
  const t = e.transport;
  if (t?.departure_at && t.departure_time_zone) {
    const start: When = { at: t.departure_at, tz: t.departure_time_zone };
    const end: When = t.arrival_at ? { at: t.arrival_at, tz: t.arrival_time_zone ?? t.departure_time_zone } : start;
    return { start, end };
  }
  return entryWhen(e, ctx);
}

const BOOKING_TEXT: Record<string, string> = { booked: 'Booked', to_book: 'To book', not_needed: '' };

/** Notes, the separator, then the app's footer (no booking references, prices or payments). */
export function descriptionFor(e: SyncEntry, tripId: string, appUrl = APP_URL): string {
  // A timed entry says whether its time is fixed or flexible (item 20, owner Dec 15, 2026).
  const timed = !e.stay && (e.start_at || e.transport?.departure_at);
  const timing = timed ? (timeFixed(e) ? 'Fixed time' : 'Flexible time') : '';
  const facts = [e.type, BOOKING_TEXT[e.booking_status] ?? '', timing].filter(Boolean).join(' · ');
  const link = e.reserve_url || e.website || e.source_url;
  const footer = [facts, stayTimesText(e), link ?? '', `Open in Trip Planner: ${appUrl}trip/${tripId}?e=${e.id}`].filter(Boolean).join('\n');
  const notes = (e.notes ?? '').trim();
  return `${notes ? `${notes}\n\n` : ''}${SEPARATOR}\n${footer}`;
}

export function locationFor(e: SyncEntry): string {
  const address = (e.address ?? '').trim();
  const local = (e.local_name ?? '').trim();
  if (address && local) return `${local}, ${address}`;
  return address || (e.local_address ?? '').trim() || local;
}

/**
 * Every event the trip's calendar should hold (docs 15 §4, change K, owner Dec 14, 2026):
 * Planned and Done entries with a date (timed or all day), and for booked entries their payment
 * due dates and cancellation deadlines, without amounts. Nothing for an archived trip.
 */
export function desiredEvents(ctx: TripContext, entries: SyncEntry[], appUrl = APP_URL): Desired[] {
  if (ctx.trip.archived_at) return [];
  const out: Desired[] = [];
  for (const e of entries) {
    if (e.archived_at) continue;
    if (e.stage === 'planned' || e.stage === 'done') {
      const when = e.stay ? stayWhen(e) : e.transport ? journeyWhen(e, ctx) : entryWhen(e, ctx);
      if (when) {
        out.push({
          kind: 'entry',
          sourceId: e.id,
          eventId: eventIdFor('entry', e.id),
          twoWay: true,
          title: e.title,
          ...when,
          location: e.transport ? '' : locationFor(e),
          description: descriptionFor(e, ctx.trip.id, appUrl),
          color: TYPE_COLORS[e.type] ?? null,
        });
      }
    }
    if (e.booking_status !== 'booked') continue;
    for (const p of e.payments ?? []) {
      if (!p.due_at) continue;
      const date = utcToLocal(p.due_at, p.due_time_zone ?? ctx.trip.home_time_zone).date;
      const label = (p.label ?? '').trim();
      out.push({
        kind: 'payment',
        sourceId: p.id,
        eventId: eventIdFor('payment', p.id),
        twoWay: false,
        title: `${p.paid_at ? '✓ Paid' : 'Payment due'}: ${e.title}${label ? ` (${label})` : ''}`,
        color: MONEY_COLOR,
        start: { date },
        end: { date: addDays(date, 1) },
        location: '',
        description: `${SEPARATOR}\nOpen in Trip Planner: ${appUrl}trip/${ctx.trip.id}?e=${e.id}`,
      });
    }
    for (const d of e.deadlines ?? []) {
      const local = utcToLocal(d.deadline_at, d.deadline_time_zone);
      // A deadline saved without a time is kept at 23:59: shown as all day.
      const when: When = { at: d.deadline_at, tz: d.deadline_time_zone };
      const allDay = local.time === '23:59';
      out.push({
        kind: 'deadline',
        sourceId: d.id,
        eventId: eventIdFor('deadline', d.id),
        twoWay: false,
        title: `Free cancellation ends: ${e.title}`,
        color: MONEY_COLOR,
        start: allDay ? { date: local.date } : when,
        end: allDay ? { date: addDays(local.date, 1) } : when,
        location: '',
        description: `${SEPARATOR}\nOpen in Trip Planner: ${appUrl}trip/${ctx.trip.id}?e=${e.id}`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// To and from Google's event format
// ---------------------------------------------------------------------------------------------

const isOffset = (tz: string) => /^[+-]\d{2}:\d{2}$/.test(tz);

/** Google wants a local wall time with an IANA zone (or a time with its offset when the app has only an offset). */
export function googleTime(w: When): { date: string } | { dateTime: string; timeZone?: string } {
  if ('date' in w) return { date: w.date };
  const l = utcToLocal(w.at, w.tz);
  const wall = `${l.date}T${l.time}:00`;
  return isOffset(w.tz) ? { dateTime: `${wall}${w.tz}` } : { dateTime: wall, timeZone: w.tz };
}

export function toGoogle(d: Desired): Record<string, unknown> {
  return {
    id: d.eventId,
    status: 'confirmed',
    summary: d.title,
    location: d.location,
    description: d.description,
    start: googleTime(d.start),
    end: googleTime(d.end),
    // Left out, a full update puts the calendar's own colour back.
    ...(d.color ? { colorId: d.color } : {}),
    // Money dates do not block time; entries keep Google's default.
    ...(d.twoWay ? {} : { transparency: 'transparent' }),
    reminders: { useDefault: true },
    extendedProperties: { private: { tp_kind: d.kind, tp_id: d.sourceId } },
  };
}

export function snapshotOf(d: Desired): Snapshot {
  return { title: d.title, start: d.start, end: d.end, location: d.location, description: d.description, color: d.color ?? null };
}

/** Google edits descriptions as HTML in its web page: back to plain text. */
export function htmlToText(s: string): string {
  if (!/<[a-z][\s\S]*>/i.test(s)) return s;
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n');
}

/** A Google time as the app means it. A time without a zone uses the calendar's zone. */
export function whenFromGoogle(t: GoogleEvent['start'], calendarZone: string): When | null {
  if (!t) return null;
  if (t.date) return { date: t.date };
  if (!t.dateTime) return null;
  const tz = t.timeZone || calendarZone;
  // A dateTime always carries its offset from Google; read it as an instant.
  const at = /[zZ]|[+-]\d{2}:\d{2}$/.test(t.dateTime) ? new Date(t.dateTime).toISOString() : localToUtc(t.dateTime.slice(0, 10), t.dateTime.slice(11, 16), tz);
  return { at, tz };
}

export function snapshotFromGoogle(ev: GoogleEvent, calendarZone: string): Snapshot | null {
  const start = whenFromGoogle(ev.start, calendarZone);
  const end = whenFromGoogle(ev.end, calendarZone) ?? start;
  if (!start || !end) return null;
  return { title: ev.summary ?? '', start, end, location: ev.location ?? '', description: htmlToText(ev.description ?? '') };
}

const sameWhen = (a: When, b: When) => ('date' in a ? 'date' in b && a.date === b.date : !('date' in b) && new Date(a.at).getTime() === new Date(b.at).getTime());
const norm = (s: string) => s.replace(/\r\n/g, '\n').trim();

export type Field = 'title' | 'time' | 'location' | 'description';

/** Which parts differ. The zone alone does not count as a change of time. */
export function changedFields(a: Snapshot, b: Snapshot): Field[] {
  const out: Field[] = [];
  if (norm(a.title) !== norm(b.title)) out.push('title');
  if (!sameWhen(a.start, b.start) || !sameWhen(a.end, b.end)) out.push('time');
  if (norm(a.location) !== norm(b.location)) out.push('location');
  if (norm(a.description) !== norm(b.description)) out.push('description');
  return out;
}

/** Whether the app needs to write the event again: a change it shows, or a new colour (colours are never read back). */
export function needsWrite(pushed: Snapshot, want: Snapshot): boolean {
  return changedFields(pushed, want).length > 0 || (pushed.color ?? null) !== (want.color ?? null);
}

/** The owner's notes from an event description: the text above the separator. */
export function notesFrom(description: string): string {
  const i = description.indexOf(SEPARATOR);
  return (i >= 0 ? description.slice(0, i) : description).trim();
}

// ---------------------------------------------------------------------------------------------
// A Google edit, as a change to the entry
// ---------------------------------------------------------------------------------------------

const FIELD_TEXT: Record<Field, string> = { title: 'name', time: 'time', location: 'address', description: 'notes' };
export const fieldsText = (fs: Field[]) => fs.map((f) => FIELD_TEXT[f]).join(', ');

/**
 * The update_entry fields for what the owner changed in Google, or why it is refused (then the
 * event is put back). The result goes through the same checks as Claude's and the app's saves.
 * Stays and journeys keep their times (owner, Dec 14, 2026): nights and legs are the app's.
 */
export function inputFromGoogle(e: SyncEntry, fields: Field[], now: Snapshot): { input: EntryFieldsInput } | { refused: string } {
  const input: EntryFieldsInput = {};
  if (fields.includes('time')) {
    if (e.stay || e.transport) return { refused: `the time of ${e.stay ? 'a stay' : 'a journey'} is changed in Trip Planner` };
    if ('date' in now.start) {
      const days = 'date' in now.end ? daysBetween(now.start.date, now.end.date) : 1;
      if (days > 1) return { refused: 'an entry without a time covers one day' };
      Object.assign(input, { date: now.start.date, start_time: null, end_time: null, end_date: null });
    } else {
      const tz = now.start.tz;
      const s = utcToLocal(now.start.at, tz);
      const endAt = 'date' in now.end ? now.start.at : now.end.at;
      const en = utcToLocal(endAt, tz);
      const hasEnd = endAt !== now.start.at && new Date(endAt).getTime() !== new Date(now.start.at).getTime();
      Object.assign(input, {
        date: s.date,
        start_time: s.time,
        end_time: hasEnd ? en.time : null,
        end_date: hasEnd && en.date !== s.date ? en.date : null,
        time_zone: tz,
      });
    }
  }
  if (fields.includes('title')) {
    if (!now.title.trim()) return { refused: 'an entry needs a name' };
    input.title = now.title.trim();
  }
  if (fields.includes('location')) input.address = now.location.trim() || null;
  if (fields.includes('description')) input.notes = notesFrom(now.description) || null;
  return { input };
}

/** The To check note saved on the entry (shown in its details). */
export function gcalNote(text: string, fields: Field[], at: Date): { at: string; fields: Field[]; text: string } {
  return { at: at.toISOString(), fields, text };
}

// ---------------------------------------------------------------------------------------------
// Sign-in helpers
// ---------------------------------------------------------------------------------------------

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function authUrl(clientId: string, state: string, challenge: string): string {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `${GOOGLE_AUTH}?${q.toString()}`;
}

/** The email in Google's ID token (received straight from Google over TLS, so not re-verified). */
export function emailFromIdToken(idToken: string | undefined): string | null {
  if (!idToken) return null;
  try {
    const part = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')));
    return typeof json.email === 'string' ? json.email : null;
  } catch {
    return null;
  }
}

/** Equal-time comparison for the shared secrets. */
export function sameSecret(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** A Google error in plain words for the status line. */
export function plainGoogleError(status: number, body: unknown): string {
  const reason = (body as { error?: { errors?: { reason?: string }[]; message?: string } } | null)?.error;
  const r = reason?.errors?.[0]?.reason ?? '';
  if (status === 401 || r === 'authError') return 'Google access ran out. Connect Google Calendar again.';
  if (status === 403 && /rateLimit|quota/i.test(r)) return 'Google asked the app to slow down. It will try again shortly.';
  if (status === 403) return 'Google refused: the app can only use calendars it made. Turn sync off and on to make a new one.';
  if (status === 404) return 'The Google calendar is gone. Turn sync off and on to make a new one.';
  return `Google answered ${status}${reason?.message ? `: ${reason.message}` : ''}`.slice(0, 300);
}
