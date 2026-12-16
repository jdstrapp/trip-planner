// Planning alerts: missing nights, missing travel, timed overlaps and deadlines.
// Ordinary deterministic code only (CLAUDE.md): no AI, no device-time-zone assumptions.
// Times are compared in each entry's own local wall time on its local date, as in the
// approved prototype (web-prototype/index.html: rng, overlaps, dayIssues, prepEntries).
import type { Entry, Place, TripDay } from '@/data/models';
import { addDays, daysBetween } from './dates';
import { utcToLocal } from './time';
import { timeFixed } from './timing';

/** Default length of a timed entry without an end time (prototype: 60 minutes). */
export const DEFAULT_MINUTES = 60;
/** Deadlines and payments within this many days are "soon" (prototype: 14). */
export const SOON_DAYS = 14;

export const isLive = (e: Pick<Entry, 'archived_at'>) => !e.archived_at;
/** Planned or Done, and not archived: the entries that make up the actual plan. */
export const isPlanned = (e: Pick<Entry, 'archived_at' | 'stage'>) =>
  !e.archived_at && (e.stage === 'planned' || e.stage === 'done');

export type LocalSpan = { startDate: string; startMin: number; endDate: string | null; endMin: number | null };

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const minToHhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** An entry's start and end in its own local wall time (stays excluded: they have nights). */
export function localSpan(e: Entry): LocalSpan | null {
  if (e.stay) return null;
  const t = e.transport;
  const startAt = t?.departure_at ?? e.start_at;
  const startZone = t?.departure_at ? t.departure_time_zone : e.start_time_zone;
  if (!startAt || !startZone) return null;
  const endAt = t?.departure_at ? t.arrival_at : e.end_at;
  const endZone = t?.departure_at ? t.arrival_time_zone : e.end_time_zone ?? startZone;
  const s = utcToLocal(startAt, startZone);
  const en = endAt && endZone ? utcToLocal(endAt, endZone) : null;
  return { startDate: s.date, startMin: toMin(s.time), endDate: en?.date ?? null, endMin: en ? toMin(en.time) : null };
}

/** Minutes [s, e) an entry occupies on the date it starts. Multi-day entries hold their first hour. */
export function rangeOnStartDay(span: LocalSpan): { s: number; e: number } {
  const s = span.startMin;
  let e: number;
  if (span.endDate === null || span.endMin === null) e = s + DEFAULT_MINUTES;
  else if (span.endDate === span.startDate) e = span.endMin > s ? span.endMin : s + DEFAULT_MINUTES;
  else e = s + DEFAULT_MINUTES;
  return { s, e: Math.min(1440, e) };
}

const isMultiDay = (span: LocalSpan) => span.endDate !== null && span.endDate !== span.startDate;

/** Pairs the owner chose to keep ("Keep both"), stored on either entry's custom_metadata. */
export function keptPairs(e: Pick<Entry, 'custom_metadata'>): string[] {
  const v = (e.custom_metadata ?? {})['overlap_ok'];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/** `soft`: at least one of the two is a flexible time, so the note is quieter (owner, Dec 15, 2026). */
export type Overlap = { a: Entry; b: Entry; date: string; soft: boolean };

/** Timed Planned/Done entries starting on `date` whose times overlap. Tour parent/child pairs never count. */
export function overlapsOn(date: string, entries: Entry[]): Overlap[] {
  const timed = entries
    .filter((e) => isPlanned(e) && !e.stay)
    .map((e) => ({ e, span: localSpan(e) }))
    .filter((x): x is { e: Entry; span: LocalSpan } => !!x.span && x.span.startDate === date)
    .sort((x, y) => x.span.startMin - y.span.startMin || x.e.id.localeCompare(y.e.id));
  const out: Overlap[] = [];
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      const A = timed[i];
      const B = timed[j];
      if (A.e.parent_entry_id === B.e.id || B.e.parent_entry_id === A.e.id) continue;
      if (keptPairs(A.e).includes(B.e.id) || keptPairs(B.e).includes(A.e.id)) continue;
      const ra = rangeOnStartDay(A.span);
      const rb = rangeOnStartDay(B.span);
      if (ra.s < rb.e && rb.s < ra.e) out.push({ a: A.e, b: B.e, date, soft: !timeFixed(A.e) || !timeFixed(B.e) });
    }
  }
  return out;
}

/** Overlaps involving one entry, for its row and details panel. */
export function overlapsFor(entry: Entry, entries: Entry[]): Entry[] {
  const span = localSpan(entry);
  if (!span || !isPlanned(entry)) return [];
  return overlapsOn(span.startDate, entries)
    .filter((o) => o.a.id === entry.id || o.b.id === entry.id)
    .map((o) => (o.a.id === entry.id ? o.b : o.a));
}

/** Local dates a transport entry touches (departure and arrival). */
function travelDates(e: Entry): string[] {
  const t = e.transport;
  if (!t) return [];
  const out: string[] = [];
  if (t.departure_at && t.departure_time_zone) out.push(utcToLocal(t.departure_at, t.departure_time_zone).date);
  if (t.arrival_at && t.arrival_time_zone) out.push(utcToLocal(t.arrival_at, t.arrival_time_zone).date);
  return out;
}

export type DayIssue =
  | { kind: 'night'; date: string; text: string }
  | { kind: 'travel'; date: string; text: string }
  | { kind: 'overlap'; date: string; text: string; a: Entry; b: Entry; soft: boolean };

/** Whether an issue counts as an alert: a soft overlap (a flexible time involved) is only a note. */
export const isAlert = (x: DayIssue) => !(x.kind === 'overlap' && x.soft);

/**
 * Alerts for one trip day:
 * - no Planned/Done stay covers the night (except the last day, when you go home);
 * - no Planned/Done travel on the first day, the last day, or a day the place changes;
 * - timed Planned/Done entries that overlap.
 */
export function dayIssues(day: TripDay, days: TripDay[], places: Place[], entries: Entry[]): DayIssue[] {
  const out: DayIssue[] = [];
  if (!days.length) return out;
  const idx = days.findIndex((d) => d.id === day.id);
  const first = idx === 0;
  const last = idx === days.length - 1;
  if (!last && day.night_covered === false) out.push({ kind: 'night', date: day.date, text: 'No accommodation tonight' });

  const travel = entries.filter((e) => isPlanned(e) && e.transport);
  const travelOn = (dates: string[]) => travel.some((e) => travelDates(e).some((d) => dates.includes(d)));
  if (first && !travelOn([day.date])) out.push({ kind: 'travel', date: day.date, text: 'No arrival travel' });
  if (last && !first && !travelOn([day.date])) out.push({ kind: 'travel', date: day.date, text: 'No travel home' });
  if (!first && !last) {
    const prev = days[idx - 1];
    if (prev.place_id && day.place_id && prev.place_id !== day.place_id && !travelOn([prev.date, day.date])) {
      const from = places.find((p) => p.id === prev.place_id)?.name ?? 'the last place';
      const to = places.find((p) => p.id === day.place_id)?.name ?? 'the next place';
      out.push({ kind: 'travel', date: day.date, text: `No travel from ${from} to ${to}` });
    }
  }
  for (const o of overlapsOn(day.date, entries)) {
    out.push({
      kind: 'overlap',
      date: day.date,
      text: o.soft ? `${o.a.title} runs into ${o.b.title}: a flexible time can move` : `${o.a.title} overlaps ${o.b.title}`,
      a: o.a,
      b: o.b,
      soft: o.soft,
    });
  }
  return out;
}

export function tripIssues(days: TripDay[], places: Place[], entries: Entry[]): DayIssue[] {
  return days.flatMap((d) => dayIssues(d, days, places, entries));
}

// ---------------------------------------------------------------------------------------------
// Overlap quick fixes (prototype fixMenu). Only for entries that are not booked, not tour
// children and not multi-day. Every fix is applied through the normal save and can be undone.
// ---------------------------------------------------------------------------------------------

export type QuickFix =
  | { kind: 'move'; entry: Entry; label: string; time: string }
  | { kind: 'shorten'; entry: Entry; label: string; endTime: string }
  | { kind: 'day'; entry: Entry; label: string; date: string }
  | { kind: 'keep'; entry: Entry; other: Entry; label: string };

export function canQuickFix(e: Entry): boolean {
  const span = localSpan(e);
  return e.booking_status !== 'booked' && !e.parent_entry_id && !e.transport && !!span && !isMultiDay(span);
}

export function quickFixes(o: Overlap, days: TripDay[], fmt: (hhmm: string) => string, fmtDate: (d: string) => string): QuickFix[] {
  const opts: QuickFix[] = [];
  const next = days[days.findIndex((d) => d.date === o.date) + 1]?.date;
  for (const [X, Y] of [
    [o.a, o.b],
    [o.b, o.a],
  ] as const) {
    if (!canQuickFix(X)) continue;
    const rx = rangeOnStartDay(localSpan(X)!);
    const ry = rangeOnStartDay(localSpan(Y)!);
    const len = rx.e - rx.s;
    if (ry.e + len <= 1440) opts.push({ kind: 'move', entry: X, time: minToHhmm(ry.e), label: `Move ${X.title} to ${fmt(minToHhmm(ry.e))}, after ${Y.title}` });
    if (ry.s - len >= 0) opts.push({ kind: 'move', entry: X, time: minToHhmm(ry.s - len), label: `Move ${X.title} to ${fmt(minToHhmm(ry.s - len))}, before ${Y.title}` });
    if (rx.s < ry.s && ry.s - rx.s >= 15) opts.push({ kind: 'shorten', entry: X, endTime: minToHhmm(ry.s), label: `Shorten ${X.title} to end at ${fmt(minToHhmm(ry.s))}` });
    if (next) opts.push({ kind: 'day', entry: X, date: next, label: `Move ${X.title} to ${fmtDate(next)}` });
  }
  if (opts.length) opts.push({ kind: 'keep', entry: o.a, other: o.b, label: 'Keep both (stop flagging this pair)' });
  return opts;
}

// ---------------------------------------------------------------------------------------------
// Deadlines and payments (Overview "Next deadlines", Alerts filter, later the Agenda)
// ---------------------------------------------------------------------------------------------

export type DeadlineStatus = 'passed' | 'soon' | 'upcoming' | 'paid' | 'overdue' | 'due';
export type DeadlineItem = {
  kind: 'cancel' | 'pay' | 'book_by';
  entry: Entry;
  date: string;
  time: string | null;
  /** Zone of the time, for display (cancellation deadlines). */
  zone: string | null;
  what: string;
  amount: number | null;
  currency: string | null;
  status: DeadlineStatus;
};

export const DEADLINE_STATUS_LABEL: Record<DeadlineStatus, string> = {
  passed: 'Passed',
  soon: 'Soon',
  upcoming: 'Upcoming',
  paid: 'Paid',
  overdue: 'Overdue',
  due: 'Due soon',
};

/**
 * Cancellation deadlines and payments of booked entries, plus "book by" dates of entries
 * still To book. Tour children never carry their own booking.
 */
export function deadlines(entries: Entry[], today: string, defaultZone: string): DeadlineItem[] {
  const out: DeadlineItem[] = [];
  const near = (date: string) => daysBetween(today, date);
  for (const e of entries) {
    if (!isLive(e) || e.parent_entry_id) continue;
    if (e.booking_status === 'booked') {
      for (const d of e.deadlines) {
        const l = utcToLocal(d.deadline_at, d.deadline_time_zone);
        const n = near(l.date);
        out.push({ kind: 'cancel', entry: e, date: l.date, time: l.time, zone: d.deadline_time_zone, what: d.description || 'Free cancellation ends', amount: null, currency: null, status: n < 0 ? 'passed' : n <= SOON_DAYS ? 'soon' : 'upcoming' });
      }
      for (const p of e.payments) {
        if (!p.due_at) continue;
        const date = utcToLocal(p.due_at, p.due_time_zone ?? defaultZone).date;
        const n = near(date);
        out.push({ kind: 'pay', entry: e, date, time: null, zone: null, what: p.label || 'Payment', amount: p.amount, currency: p.currency, status: p.paid_at ? 'paid' : n < 0 ? 'overdue' : n <= SOON_DAYS ? 'due' : 'upcoming' });
      }
    }
    if (e.booking_status === 'to_book' && e.booking?.book_by) {
      const date = e.booking.book_by.slice(0, 10);
      const n = near(date);
      out.push({ kind: 'book_by', entry: e, date, time: null, zone: null, what: 'Book by', amount: null, currency: null, status: n < 0 ? 'passed' : n <= SOON_DAYS ? 'soon' : 'upcoming' });
    }
  }
  return out.sort((a, b) => `${a.date}${a.time ?? ''}`.localeCompare(`${b.date}${b.time ?? ''}`) || a.entry.title.localeCompare(b.entry.title));
}

/** Whether an entry has any deadline or payment (Alerts filter "Deadlines and payments"). */
export function hasDeadlines(e: Entry): boolean {
  if (e.parent_entry_id) return false;
  return e.deadlines.length > 0 || e.payments.some((p) => !!p.due_at) || (e.booking_status === 'to_book' && !!e.booking?.book_by);
}

// ---------------------------------------------------------------------------------------------
// Which entries belong to a day (day page)
// ---------------------------------------------------------------------------------------------

export function stayCoversNight(e: Entry, date: string): boolean {
  if (!e.stay) return false;
  return e.stay.check_in_day <= date && date < addDays(e.stay.check_in_day, e.stay.nights);
}

export function checkOutDay(e: Entry): string | null {
  return e.stay ? addDays(e.stay.check_in_day, e.stay.nights) : null;
}

/** Planned/Done entries on a day: stays covering the night or checking out, and anything dated that day. */
export function plannedOnDay(day: TripDay, entries: Entry[]): Entry[] {
  return entries.filter((e) => isPlanned(e) && datedOnDay(day, e));
}

/** The entry falls on this day by its date, whatever its stage (Planned or not). */
export function datedOnDay(day: TripDay, e: Entry): boolean {
  if (e.stay) return stayCoversNight(e, day.date) || checkOutDay(e) === day.date;
  if (e.day_id === day.id) return true;
  const span = localSpan(e);
  return !!span && (span.startDate === day.date || (span.endDate !== null && span.startDate < day.date && day.date <= span.endDate));
}

/** How a stay reads on a given day. */
export function stayRole(e: Entry, date: string): 'check_in' | 'check_out' | 'tonight' | null {
  if (!e.stay) return null;
  if (e.stay.check_in_day === date) return 'check_in';
  if (checkOutDay(e) === date) return 'check_out';
  return stayCoversNight(e, date) ? 'tonight' : null;
}
