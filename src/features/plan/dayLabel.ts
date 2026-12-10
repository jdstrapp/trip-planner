// Time label for an entry on a given day and its sort key (shared by the day page and the day route).
import type { Entry } from '@/data/models';
import { localSpan, rangeOnStartDay, stayRole } from '@/domain/alerts';
import { stayTime } from '@/domain/calendar';

/** Time label for a row on this day, plus a sort key in minutes. */
export function dayLabel(e: Entry, date: string, fmt: (t: string) => string): { label: string; sort: number } {
  const role = stayRole(e, date);
  if (role === 'check_in' || role === 'check_out') {
    // Planned arrival/departure (the itinerary); the hotel's policy time stands in until set.
    const t = stayTime(e, role === 'check_in' ? 'arrive' : 'leave')!;
    const word = role === 'check_in' ? 'Arrive' : 'Leave';
    return { label: `${word} ${fmt(minutes(t.min))}${t.set ? '' : ' (not set)'}`, sort: t.min };
  }
  if (role === 'tonight') return { label: 'Tonight', sort: 1440 };
  const span = localSpan(e);
  if (!span) return { label: 'No time', sort: 1439 };
  const isTransport = !!e.transport;
  if (span.startDate === date) {
    const r = rangeOnStartDay(span);
    const end = span.endDate === date && span.endMin !== null ? `–${fmt(minutes(span.endMin))}` : '';
    return { label: `${isTransport ? 'Departs ' : ''}${fmt(minutes(r.s))}${isTransport ? '' : end}`, sort: r.s };
  }
  if (span.endDate === date && span.endMin !== null) return { label: `${isTransport ? 'Arrives' : 'Ends'} ${fmt(minutes(span.endMin))}`, sort: span.endMin };
  return { label: 'All day', sort: -1 };
}

export const minutes = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Minutes after midnight for the day's route, or null when the entry has no time that day. */
export function routeTime(e: Entry, date: string): number | null {
  const { sort } = dayLabel(e, date, (x) => x);
  return sort < 0 || sort >= 1439 ? null : sort;
}
