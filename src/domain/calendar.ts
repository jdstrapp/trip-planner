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
  label: '' | 'Check-in' | 'Check-out' | 'Starts' | 'Ends' | 'Departs' | 'Arrives';
  /** Timed drag/resize allowed (never for stays or multi-day entries). */
  movable: boolean;
};

export type AllDayItem =
  | { kind: 'missing'; text: string; date: string }
  | { kind: 'untimed'; entry: Entry; text: string }
  | { kind: 'span'; entry: Entry; text: string }
  | { kind: 'deadline'; item: DeadlineItem };

export type Night = { kind: 'stay'; entry: Entry; inTour: Entry | null } | { kind: 'missing' } | { kind: 'trip_ends' } | { kind: 'outside' };

const toMin = (hhmm: string | null) => (hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : null);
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
      if (e.stay.check_in_day === date) {
        const s = toMin(e.stay.check_in_time) ?? DEFAULT_CHECK_IN;
        out.push({ entry: e, s, e: Math.min(1440, s + 30), label: 'Check-in', movable: false });
      }
      if (checkOutDay(e) === date) {
        const s = toMin(e.stay.check_out_time) ?? DEFAULT_CHECK_OUT;
        out.push({ entry: e, s, e: Math.min(1440, s + 30), label: 'Check-out', movable: false });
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

/** Dates the Agenda lists: every trip day plus any date with a deadline or payment. */
export function agendaDates(days: TripDay[], entries: Entry[], filters: Filters, today: string, zone: string): string[] {
  const dates = new Set(days.map((d) => d.date));
  if (filters.alert !== 'to_book') {
    const stageOk = new Set(applyFilters(entries, { ...filters, alert: 'all' }).map((e) => e.id));
    for (const d of deadlines(entries, today, zone)) if (stageOk.has(d.entry.id)) dates.add(d.date);
  }
  return [...dates].sort();
}

/** Booking look for calendar items: booked (or in a tour), to book, stay, or plain. */
export function eventTone(e: Entry): 'booked' | 'to_book' | 'stay' | 'plain' {
  if (e.booking_status === 'to_book' && !e.parent_entry_id) return 'to_book';
  if (e.stay) return 'stay';
  if (e.booking_status === 'booked' || e.parent_entry_id) return 'booked';
  return 'plain';
}
