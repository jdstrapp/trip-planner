// Details panel rules (change set Dec 12, 2026: B star, F date row, O one start -> end).
// Interface only: the Stage values (Idea, Shortlisted, Planned, Done) do not change.
import { addDays, formatDate, isIsoDate } from '@/domain/dates';
import type { EntryDraft } from './draft';

/** The entry's date: a stay's check-in day, a journey's departure day, else its date. */
export function draftDate(d: EntryDraft): string | null {
  const v = d.stay ? d.stay.check_in_day : d.transport ? d.transport.dep_date : d.date;
  return v && isIsoDate(v) ? v : null;
}

/** The star is on for Shortlisted, Planned and Done; off for Idea. */
export const starred = (d: Pick<EntryDraft, 'stage'>) => d.stage !== 'idea';

/**
 * Star clicked. Starring an Idea makes it Shortlisted, or Planned if it has a date. Unstarring
 * makes it an Idea and keeps any date. Done is never changed here (it is set in the travel app).
 */
export function toggleStar(d: EntryDraft): EntryDraft {
  if (d.stage === 'done') return d;
  if (d.stage === 'idea') return { ...d, stage: draftDate(d) ? 'planned' : 'shortlisted' };
  return { ...d, stage: 'idea' };
}

/**
 * After the date was edited. Giving an entry a date makes it Planned. Removing it returns a
 * Planned entry to Shortlisted (star still on), except a Booked one, which stays Planned and
 * shows "Add date". Changing one date to another changes nothing.
 */
export function stageAfterDateChange(before: EntryDraft, after: EntryDraft): EntryDraft {
  const had = !!draftDate(before);
  const has = !!draftDate(after);
  if (had === has || after.stage === 'done') return after;
  if (has) return after.stage === 'planned' ? after : { ...after, stage: 'planned' };
  if (after.stage === 'planned' && after.booking_status !== 'booked') return { ...after, stage: 'shortlisted' };
  return after;
}

/**
 * Remove from schedule (V1.2, owner Dec 14, 2026): the date, both times and the end date go in
 * one step; the place, address, bookings and notes stay. The stage follows the date rule above.
 */
export function unscheduledDraft(d: EntryDraft): EntryDraft {
  return stageAfterDateChange(d, { ...d, date: '', start_time: '', end_time: '', end_date: '' });
}

/** Nights between check-in and check-out days (null unless both are dates and out is later). */
export function nightsBetween(checkIn: string, checkOut: string): number | null {
  if (!isIsoDate(checkIn) || !isIsoDate(checkOut)) return null;
  const n = Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000);
  return n > 0 ? n : null;
}

/** A stay's check-out day, from its check-in day and nights. */
export function checkOutOf(stay: NonNullable<EntryDraft['stay']>): string | null {
  const n = Number(stay.nights);
  return isIsoDate(stay.check_in_day) && Number.isInteger(n) && n > 0 ? addDays(stay.check_in_day, n) : null;
}

/**
 * The Date row: "Mon 15 Feb, 12:30 → 13:30" (times optional, no time zone). The end's day is
 * written only when it differs from the start's. Null when the entry has no date.
 */
export function dateLine(d: EntryDraft, fmt: (hhmm: string) => string): string | null {
  const day = (x: string) => formatDate(x, { weekday: true });
  const part = (date: string, time: string | null | undefined, showDay: boolean) =>
    [showDay ? day(date) : '', time ? fmt(time) : ''].filter(Boolean).join(', ');
  const span = (start: string, startTime: string | null | undefined, end: string | null, endTime: string | null | undefined) => {
    const head = part(start, startTime, true);
    if (!end && !endTime) return head;
    const tail = part(end ?? start, endTime, !!end && end !== start);
    return tail ? `${head} → ${tail}` : head;
  };
  if (d.stay) {
    if (!isIsoDate(d.stay.check_in_day)) return null;
    return span(d.stay.check_in_day, d.stay.planned_arrival_time, checkOutOf(d.stay), d.stay.planned_departure_time);
  }
  if (d.transport) {
    const t = d.transport;
    if (!isIsoDate(t.dep_date)) return null;
    return span(t.dep_date, t.dep_time, isIsoDate(t.arr_date) ? t.arr_date : null, t.arr_time);
  }
  if (!isIsoDate(d.date)) return null;
  return span(d.date, d.start_time, isIsoDate(d.end_date) ? d.end_date : null, d.start_time ? d.end_time : null);
}
