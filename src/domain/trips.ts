// Trip timing, Upcoming/Past sorting and trip-card text (02-information-architecture §2, §4).
import { daysBetween, formatDateRange, monthName } from './dates';

export type Season = 'Spring' | 'Summer' | 'Autumn' | 'Winter';
export const SEASONS: Season[] = ['Spring', 'Summer', 'Autumn', 'Winter'];

export type ApproximateTiming =
  | { mode: 'month'; month: string } // "2031-04"
  | { mode: 'season'; season: Season; year: number };

export type TripTiming = {
  exact_start_date: string | null;
  exact_end_date: string | null;
  approximate_timing: ApproximateTiming | null;
};

const SEASON_ORDER: Record<Season, string> = { Spring: '03', Summer: '06', Autumn: '09', Winter: '12' };

/** A sortable key: start date for exact trips, month or season start for approximate ones. */
export function timingSortKey(t: TripTiming): string {
  if (t.exact_start_date) return t.exact_start_date;
  const a = t.approximate_timing;
  if (a?.mode === 'month') return `${a.month}-01`;
  if (a?.mode === 'season') return `${a.year}-${SEASON_ORDER[a.season]}-01`;
  return '9999-12-31'; // no timing yet: sorts last among upcoming
}

/** Past = ended before today. Approximate trips are past once their month/year is over. */
export function isPastTrip(t: TripTiming, today: string): boolean {
  if (t.exact_end_date) return t.exact_end_date < today;
  const a = t.approximate_timing;
  if (a?.mode === 'month') return a.month < today.slice(0, 7);
  if (a?.mode === 'season') return a.year < Number(today.slice(0, 4));
  return false;
}

/** Upcoming: soonest start first. Past: most recent end first. Ties by name. */
export function splitTrips<T extends TripTiming & { name: string }>(
  trips: T[],
  today: string,
): { upcoming: T[]; past: T[] } {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  const upcoming = trips
    .filter((t) => !isPastTrip(t, today))
    .sort((a, b) => timingSortKey(a).localeCompare(timingSortKey(b)) || byName(a, b));
  const past = trips
    .filter((t) => isPastTrip(t, today))
    .sort((a, b) => {
      const ae = a.exact_end_date ?? timingSortKey(a);
      const be = b.exact_end_date ?? timingSortKey(b);
      return be.localeCompare(ae) || byName(a, b);
    });
  return { upcoming, past };
}

export function timingLabel(t: TripTiming): string {
  if (t.exact_start_date && t.exact_end_date) return formatDateRange(t.exact_start_date, t.exact_end_date);
  const a = t.approximate_timing;
  if (a?.mode === 'month') {
    const [y, m] = a.month.split('-').map(Number);
    return `${monthName(m)} ${y}`;
  }
  if (a?.mode === 'season') return `${a.season} ${a.year}`;
  return 'Dates not set';
}

/** "12 days · in 40 days" / "underway" / "ended"; only for exact dates. */
export function lengthAndCountdown(t: TripTiming, today: string): string | null {
  if (!t.exact_start_date || !t.exact_end_date) return null;
  const length = daysBetween(t.exact_start_date, t.exact_end_date) + 1;
  const lengthText = `${length} ${length === 1 ? 'day' : 'days'}`;
  if (today < t.exact_start_date) {
    const n = daysBetween(today, t.exact_start_date);
    return `${lengthText} · ${n === 1 ? 'tomorrow' : `in ${n} days`}`;
  }
  if (today > t.exact_end_date) return `${lengthText} · ended`;
  return `${lengthText} · day ${daysBetween(t.exact_start_date, today) + 1} of ${length}`;
}

export type TripSummary = { to_book_count: number; missing_nights: number };

/** Concise planning status for a trip card: booking tasks and trip issues. */
export function tripStatus(s: TripSummary | undefined): { text: string; tone: 'clear' | 'warn' } {
  if (!s) return { text: 'All clear', tone: 'clear' };
  const parts: string[] = [];
  if (s.to_book_count) parts.push(`${s.to_book_count} to book`);
  if (s.missing_nights) parts.push(`${s.missing_nights} ${s.missing_nights === 1 ? 'night' : 'nights'} without a stay`);
  return parts.length ? { text: parts.join(' · '), tone: 'warn' } : { text: 'All clear', tone: 'clear' };
}

/** Validates the trip editor form; returns field errors (empty object when valid). */
export function validateTripForm(f: {
  name: string;
  mode: 'exact' | 'month' | 'season' | 'none';
  start: string;
  end: string;
  month: string;
  year: string;
  home_time_zone: string;
  home_currency: string;
}, isDate: (s: string) => boolean, isZone: (s: string) => boolean): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.name.trim()) e.name = 'Give the trip a name.';
  if (f.mode === 'exact') {
    if (!isDate(f.start)) e.start = 'Enter the start date as YYYY-MM-DD.';
    if (!isDate(f.end)) e.end = 'Enter the end date as YYYY-MM-DD.';
    if (!e.start && !e.end && f.end < f.start) e.end = 'The end date must be on or after the start date.';
    if (!e.start && !e.end && daysBetween(f.start, f.end) > 365) e.end = 'Trips can be at most a year long.';
  }
  if (f.mode === 'month' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(f.month)) e.month = 'Enter the month as YYYY-MM.';
  if (f.mode === 'season' && !/^\d{4}$/.test(f.year)) e.year = 'Enter a four-digit year.';
  if (!isZone(f.home_time_zone)) e.home_time_zone = 'Enter a time zone such as America/Toronto.';
  if (!/^[A-Z]{3}$/.test(f.home_currency)) e.home_currency = 'Enter a three-letter currency code such as CAD.';
  return e;
}
