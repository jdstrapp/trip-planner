// Calendar contents per date: timed events, all-day items, the night, and the agenda.
// Deterministic; times are each entry's own local wall time (05-feature-specification §8:
// "times in provider time zone"). Follows the prototype's calEvents / allDay / night.
import type { Entry, Place, TripDay } from '@/data/models';
import {
  checkOutDay,
  dayIssues,
  deadlines,
  isPlanned,
  localSpan,
  rangeOnStartDay,
  stayCoversNight,
  type DeadlineItem,
  type LocalSpan,
} from './alerts';
import { addDays, daysBetween } from './dates';
import { utcToLocal } from './time';
import { applyFilters, type Filters } from './filters';

/** Daytime band (prototype: sun up 06:00, sun down 19:00). */
export const DAY_START = 6 * 60;
export const DAY_END = 19 * 60;
export const SNAP = 15;
export const DEFAULT_CHECK_IN = 15 * 60;
export const DEFAULT_CHECK_OUT = 11 * 60;

export type CalEvent = {
  entry: Entry;
  /** Minutes from local midnight on this date. */
  s: number;
  e: number;
  label: '' | 'Arrive' | 'Leave' | 'Starts' | 'Ends' | 'Departs' | 'Arrives';
  /** Timed drag allowed (never multi-day entries; for stays, only the planned arrive/leave time). */
  movable: boolean;
  /** Stay moments: which planned time this is, whether it is set, and a gentle note. */
  stay?: { role: 'arrive' | 'leave'; notSet: boolean; note: string | null };
};

export type AllDayItem =
  | { kind: 'missing'; text: string; date: string }
  | { kind: 'untimed'; entry: Entry; text: string }
  | { kind: 'span'; entry: Entry; text: string }
  | { kind: 'deadline'; item: DeadlineItem };

export type Night = { kind: 'stay'; entry: Entry; inTour: Entry | null } | { kind: 'missing' } | { kind: 'trip_ends' } | { kind: 'outside' };

const toMin = (hhmm: string | null | undefined) => (hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : null);
const isMulti = (span: LocalSpan) => span.endDate !== null && span.endDate !== span.startDate;

export const snap = (m: number) => Math.max(0, Math.min(1440, Math.round(m / SNAP) * SNAP));

/** A drag of `dy` pixels (at `pxPerMin`) as a change in minutes, in whole 15-minute steps, up or down. */
export const snapDelta = (dy: number, pxPerMin: number) => Math.round(dy / pxPerMin / SNAP) * SNAP || 0;

/** Timed events on a date: entries starting or ending that day, and stay check-in/check-out moments. */
export function calEvents(date: string, entries: Entry[], filters: Filters): CalEvent[] {
  const ok = new Set(applyFilters(entries, filters).map((e) => e.id));
  const out: CalEvent[] = [];
  for (const e of entries) {
    if (!ok.has(e.id)) continue;
    if (e.stay) {
      if (e.parent_entry_id) continue; // tour nights show in the night band
      for (const role of ['arrive', 'leave'] as const) {
        if ((role === 'arrive' ? e.stay.check_in_day : checkOutDay(e)) !== date) continue;
        const t = stayTime(e, role)!;
        out.push({ entry: e, s: t.min, e: Math.min(1440, t.min + 30), label: role === 'arrive' ? 'Arrive' : 'Leave', movable: true, stay: { role, notSet: !t.set, note: t.note } });
      }
      continue;
    }
    const span = localSpan(e);
    if (!span) continue;
    const travel = !!e.transport;
    if (span.startDate === date) {
      const r = rangeOnStartDay(span);
      out.push({ entry: e, s: r.s, e: r.e, label: isMulti(span) ? (travel ? 'Departs' : 'Starts') : '', movable: !isMulti(span) });
    } else if (span.endDate === date && span.endMin !== null) {
      out.push({ entry: e, s: Math.max(0, span.endMin - 60), e: Math.max(span.endMin, 1), label: travel ? 'Arrives' : 'Ends', movable: false });
    }
  }
  return out.sort((a, b) => a.s - b.s || a.e - b.e || a.entry.title.localeCompare(b.entry.title));
}

/**
 * A stay's planned arrival (check-in day) or departure (check-out day). The planned time is the
 * itinerary; the hotel's check-in/check-out times are policy. Until a planned time is set, the
 * policy time (else 15:00 / 11:00) stands in. `note` is the gentle early-arrival / late-departure note.
 */
export function stayTime(e: Entry, role: 'arrive' | 'leave'): { min: number; set: boolean; note: string | null } | null {
  const t = stayTimesOf(e);
  return t ? stayTimeOf(t, role) : null;
}

/**
 * A stay's four times. The planned arrival and departure are the entry's own start and end
 * (change O, Dec 12, 2026), shown in the zone saved with them; policy times stay on the stay.
 */
export function stayTimesOf(e: Entry): { check_in_time: string | null; check_out_time: string | null; planned_arrival_time: string | null; planned_departure_time: string | null } | null {
  if (!e.stay) return null;
  return {
    check_in_time: e.stay.check_in_time,
    check_out_time: e.stay.check_out_time,
    planned_arrival_time: e.start_at && e.start_time_zone ? utcToLocal(e.start_at, e.start_time_zone).time : null,
    planned_departure_time: e.end_at && (e.end_time_zone ?? e.start_time_zone) ? utcToLocal(e.end_at, (e.end_time_zone ?? e.start_time_zone)!).time : null,
  };
}

/** The same, from a stay's four times (saved values or the details panel's draft). */
export function stayTimeOf(
  st: { check_in_time: string | null; check_out_time: string | null; planned_arrival_time: string | null; planned_departure_time: string | null },
  role: 'arrive' | 'leave',
): { min: number; set: boolean; note: string | null } {
  const planned = toMin(role === 'arrive' ? st.planned_arrival_time : st.planned_departure_time);
  const policySet = toMin(role === 'arrive' ? st.check_in_time : st.check_out_time);
  const policy = policySet ?? (role === 'arrive' ? DEFAULT_CHECK_IN : DEFAULT_CHECK_OUT);
  const min = planned ?? policy;
  let note: string | null = null;
  if (planned !== null && role === 'arrive' && planned < policy) note = `before check-in ${hhmmOf(policy)}: ask about early check-in or bag storage`;
  if (planned !== null && role === 'leave' && planned > policy) note = `after check-out ${hhmmOf(policy)}: ask about late check-out or bag storage`;
  return { min, set: planned !== null, note };
}

const hhmmOf = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** All-day band: missing travel, entries on the day without a time, middle days of long entries, deadlines. */
export function allDayItems(
  date: string,
  ctx: { days: TripDay[]; places: Place[]; entries: Entry[]; today: string; defaultZone: string },
  filters: Filters,
): AllDayItem[] {
  const out: AllDayItem[] = [];
  const day = ctx.days.find((d) => d.date === date);
  // Missing nights and travel always show, whatever the filters.
  if (day) {
    for (const x of dayIssues(day, ctx.days, ctx.places, ctx.entries)) if (x.kind === 'travel') out.push({ kind: 'missing', text: x.text, date });
  }
  const shown = applyFilters(ctx.entries, filters);
  for (const e of shown) {
    if (e.stay) continue;
    const span = localSpan(e);
    if (!span) {
      if (day && e.day_id === day.id) out.push({ kind: 'untimed', entry: e, text: 'Time not set' });
      continue;
    }
    if (isMulti(span) && span.startDate < date && date < span.endDate!) {
      out.push({ kind: 'span', entry: e, text: `All day, day ${daysBetween(span.startDate, date) + 1} of ${daysBetween(span.startDate, span.endDate!) + 1}` });
    }
  }
  if (filters.alert !== 'to_book') {
    const stageOk = new Set(applyFilters(ctx.entries, { ...filters, alert: 'all' }).map((e) => e.id));
    for (const d of deadlines(ctx.entries, ctx.today, ctx.defaultZone)) {
      if (d.date !== date || !stageOk.has(d.entry.id)) continue;
      if (filters.alert === 'deadlines' || filters.alert === 'all' || (filters.alert === 'to_check' && shown.some((e) => e.id === d.entry.id))) out.push({ kind: 'deadline', item: d });
    }
  }
  return out;
}

/** Where you sleep. Shown whatever the filters, like the prototype's night band. */
export function nightOf(date: string, days: TripDay[], entries: Entry[]): Night {
  const stay = entries
    .filter((e) => isPlanned(e) && e.stay && stayCoversNight(e, date))
    .sort((a, b) => (b.stay!.check_in_day.localeCompare(a.stay!.check_in_day)) || a.id.localeCompare(b.id))[0];
  if (stay) return { kind: 'stay', entry: stay, inTour: stay.parent_entry_id ? entries.find((e) => e.id === stay.parent_entry_id) ?? null : null };
  if (!days.some((d) => d.date === date)) return { kind: 'outside' };
  if (date === days[days.length - 1].date) return { kind: 'trip_ends' };
  return { kind: 'missing' };
}

/** Column layout for overlapping events in the Day view (side by side). */
export function layoutColumns(events: CalEvent[]): { ev: CalEvent; col: number; cols: number }[] {
  const out: { ev: CalEvent; col: number; cols: number }[] = [];
  let group: { ev: CalEvent; col: number; cols: number }[] = [];
  let ends: number[] = [];
  let groupEnd = -1;
  const finish = () => {
    for (const g of group) g.cols = ends.length;
    out.push(...group);
  };
  for (const ev of events) {
    if (ev.s >= groupEnd) {
      finish();
      group = [];
      ends = [];
    }
    let c = ends.findIndex((x) => x <= ev.s);
    if (c < 0) {
      c = ends.length;
      ends.push(ev.e);
    } else ends[c] = ev.e;
    group.push({ ev, col: c, cols: 1 });
    groupEnd = Math.max(groupEnd, ev.e);
  }
  finish();
  return out;
}

/** Monday of the week containing a date. */
export function mondayOf(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

/** Month grid from the Monday on or before the 1st, whole weeks, ending with the month. */
/**
 * Month view as one continuous run of weeks (owner, Dec 13, 2026): Monday to Sunday, from the
 * week before the trip starts to the week after it ends, scrolled up and down.
 */
/**
 * The dates Month covers: the trip, widened to take in the deadlines and payments still ahead
 * (from today on), so a balance due weeks before the trip shows on its date (owner, Dec 14, 2026).
 * The Days panel keeps only the trip's own days.
 */
export function calendarSpan(days: TripDay[], entries: Entry[], today: string, defaultZone: string): { first: string; last: string } | null {
  if (!days.length) return null;
  let first = days[0].date;
  let last = days[days.length - 1].date;
  for (const d of deadlines(entries, today, defaultZone)) {
    if (d.date < today) continue;
    if (d.date < first) first = d.date;
    if (d.date > last) last = d.date;
  }
  return { first, last };
}

export function tripWeeks(first: string, last: string): string[][] {
  const weeks: string[][] = [];
  const end = addDays(mondayOf(last), 7);
  for (let m = addDays(mondayOf(first), -7); m <= end; m = addDays(m, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(m, i)));
  return weeks;
}

export function monthCells(date: string): string[] {
  const first = `${date.slice(0, 7)}-01`;
  const month = first.slice(0, 7);
  const cells: string[] = [];
  for (let d = mondayOf(first); cells.length < 42; d = addDays(d, 1)) {
    if (cells.length % 7 === 0 && cells.length && d.slice(0, 7) !== month) break;
    cells.push(d);
  }
  return cells;
}

/** Booking look for calendar items: booked (or in a tour), to book, stay, or plain. */
export function eventTone(e: Entry): 'booked' | 'to_book' | 'stay' | 'plain' {
  if (e.booking_status === 'to_book' && !e.parent_entry_id) return 'to_book';
  if (e.stay) return 'stay';
  if (e.booking_status === 'booked' || e.parent_entry_id) return 'booked';
  return 'plain';
}
