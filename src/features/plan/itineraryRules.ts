// Rules for the Itinerary view and the map on top (change set P and M, Dec 12, 2026).
// Plain, deterministic code: which days and entries a scope shows, the day words, night counts,
// free time between rows, the Not scheduled list and the counts for the overview line.
import type { Entry, Place, TripDay } from '@/data/models';
import { deadlines, isAlert, isLive, isPlanned, datedOnDay, localSpan, plannedOnDay, tripIssues, type DeadlineItem } from '@/domain/alerts';
import { addDays, daysBetween } from '@/domain/dates';
import { groupOf, GROUP_ORDER } from '@/domain/entryTypes';
import { applyFilters, matchesAlert, type Filters } from '@/domain/filters';
import { durationText, metresBetween, type Stop } from '@/domain/route';
import { stayForNight } from '@/features/entries/facts';
import { routeTime } from './dayLabel';
import type { Scope } from '@/features/trip/Sidebar';

export type MainView = 'itinerary' | 'week' | 'month';

/** The days a scope shows: every trip day, a place's days, or one day. */
export function scopeDays(scope: Scope, days: TripDay[]): TripDay[] {
  if (scope.kind === 'trip') return days;
  if (scope.kind === 'place') return days.filter((d) => d.place_id === scope.id);
  return days.filter((d) => d.id === scope.id);
}

/** The place a scope is in (a day's place), if any. */
export function scopePlaceId(scope: Scope, days: TripDay[]): string | null {
  if (scope.kind === 'place') return scope.id;
  if (scope.kind === 'day') return days.find((d) => d.id === scope.id)?.place_id ?? null;
  return null;
}

/** Days in a row that share a place: one section each in the Itinerary. */
export function sections(days: TripDay[], places: Place[]): { place: Place | null; days: TripDay[] }[] {
  const out: { place: Place | null; days: TripDay[] }[] = [];
  for (const d of days) {
    const last = out[out.length - 1];
    if (last && (last.place?.id ?? null) === (d.place_id ?? null)) last.days.push(d);
    else out.push({ place: places.find((p) => p.id === d.place_id) ?? null, days: [d] });
  }
  return out;
}

/** The word after a day: the trip's first day, a day the place changes, the last day. */
export function dayWord(days: TripDay[], i: number): 'arrive' | 'travel' | 'leave' | null {
  if (i < 0 || i >= days.length) return null;
  if (i === 0) return 'arrive';
  if (i === days.length - 1) return 'leave';
  return days[i].place_id && days[i - 1].place_id && days[i].place_id !== days[i - 1].place_id ? 'travel' : null;
}

/** "night 2 of 5" for a stay on a night it covers. */
export function nightText(stay: Entry, date: string): string {
  if (!stay.stay) return '';
  return `night ${daysBetween(stay.stay.check_in_day, date) + 1} of ${stay.stay.nights}`;
}

/**
 * Free time between two rows once the travel between them is taken off (minutes; negative
 * when the travel does not fit). Null when there is nothing worth saying (under 15 minutes).
 */
export function freeMinutes(prevEnd: number, nextStart: number, travel: number | null): number | null {
  const gap = nextStart - prevEnd - (travel ?? 0);
  if (gap < 0) return travel !== null ? gap : null;
  return gap >= 15 ? gap : null;
}

/** "free 1 h 08" or "10 min short". */
export function freeText(m: number): string {
  return m < 0 ? `${durationText(-m)} short` : `free ${durationText(m)}`;
}

/** Whether an entry has no place in time yet: no date, no day and not a Planned stay. */
export function unscheduled(e: Entry): boolean {
  if (e.stay) return !isPlanned(e);
  return !e.day_id && !localSpan(e);
}

/**
 * Not scheduled at a place (null: entries with no place), after the shared filter: entries with
 * no date yet, and stays that are not Planned. Planned first (they still need a date), then
 * starred (Shortlisted), then ideas; by name within each.
 */
export function notScheduled(entries: Entry[], placeId: string | null, filters: Filters): Entry[] {
  const rank = (e: Entry) => (e.archived_at ? 3 : isPlanned(e) ? 0 : e.stage === 'shortlisted' ? 1 : 2);
  return applyFilters(entries, filters)
    .filter((e) => (e.place_id ?? null) === placeId && !e.parent_entry_id && !e.breakfast_of && unscheduled(e))
    .sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
}

/** "2 starred · 3 ideas". */
export function notScheduledSummary(list: Entry[]): string {
  const live = list.filter(isLive);
  const parts: string[] = [];
  const planned = live.filter((e) => isPlanned(e)).length;
  const starred = live.filter((e) => e.stage === 'shortlisted').length;
  const ideas = live.filter((e) => e.stage === 'idea').length;
  const archived = list.length - live.length;
  if (planned) parts.push(`${planned} to date`);
  if (starred) parts.push(`${starred} starred`);
  if (ideas) parts.push(`${ideas} ${ideas === 1 ? 'idea' : 'ideas'}`);
  if (archived) parts.push(`${archived} archived`);
  return parts.join(' · ');
}

/** Lists longer than this are grouped by broad type (owner, Dec 13, 2026). */
export const GROUP_AT = 8;

/** The list in broad-type groups (Restaurants, Do and see, …), each opened on its own (owner, Dec 13, 2026). */
export function groupByType<T extends { type: string }>(list: T[]): { heading: string; entries: T[] }[] {
  return GROUP_ORDER.map((g) => ({ heading: g as string, entries: list.filter((e) => groupOf(e.type) === g) })).filter((g) => g.entries.length);
}

/** A long list in broad-type groups (Stay, Getting around, …); a short one as it is. */
export function groupIfLong<T extends { type: string }>(list: T[]): { heading: string | null; entries: T[] }[] {
  if (list.length <= GROUP_AT) return list.length ? [{ heading: null, entries: list }] : [];
  return GROUP_ORDER.map((g) => ({ heading: g as string, entries: list.filter((e) => groupOf(e.type) === g) })).filter((g) => g.entries.length);
}

/** Planned entries at a place still To book (the place header's amber count). */
export function toBookAt(entries: Entry[], placeId: string): number {
  return entries.filter((e) => isLive(e) && isPlanned(e) && e.place_id === placeId && matchesAlert(e, 'to_book')).length;
}

/** Counts for the whole-trip overview line; each matches its Alerts filter. */
export function tripCounts(entries: Entry[], days: TripDay[], places: Place[]): { toBook: number; deadlines: number; toCheck: number; issues: number } {
  const live = entries.filter(isLive);
  return {
    toBook: live.filter((e) => matchesAlert(e, 'to_book')).length,
    deadlines: live.filter((e) => matchesAlert(e, 'deadlines')).length,
    toCheck: live.filter((e) => matchesAlert(e, 'to_check')).length,
    // A flexible time running into another is a quiet note on its day, not an alert.
    issues: tripIssues(days, places, entries).filter(isAlert).length,
  };
}

export type ScopePin = { entry: Entry; role: 'hotel' | 'planned' | 'idea' };

/**
 * What the map shows for a scope (change M). Planned hotels always show, whatever the filter.
 * Other entries follow the shared filter: Planned ones as stops, Ideas and Shortlisted as small
 * pins. Rides, trains and flights are drawn by the day route only. `hidden` counts the entries
 * in scope that the filter leaves out.
 */
export function scopePins(scope: Scope, entries: Entry[], days: TripDay[], filters: Filters): { pins: ScopePin[]; hidden: number } {
  const placeId = scopePlaceId(scope, days);
  const day = scope.kind === 'day' ? days.find((d) => d.id === scope.id) : undefined;
  // Everything dated that day, Planned or not: a starred entry with a date is on the day's map
  // too, as a small pin without a number (owner, Dec 15, 2026).
  const onDay = day ? new Set(entries.filter((e) => !e.archived_at && datedOnDay(day, e)).map((e) => e.id)) : null;
  const inScope = (e: Entry) => {
    if (e.transport || e.breakfast_of) return false;
    if (scope.kind === 'trip') return true;
    if (e.place_id !== placeId) return !!onDay?.has(e.id);
    // A day shows what is planned that day and the place's unscheduled entries.
    return onDay ? onDay.has(e.id) || unscheduled(e) : true;
  };
  const hotels = entries.filter((e) => e.stay && isLive(e) && isPlanned(e) && !e.parent_entry_id && inScope(e));
  const hotelIds = new Set(hotels.map((e) => e.id));
  const rest = entries.filter((e) => !hotelIds.has(e.id) && inScope(e));
  const shown = new Set(applyFilters(rest, filters).map((e) => e.id));
  const pins: ScopePin[] = [
    ...hotels.map((entry) => ({ entry, role: 'hotel' as const })),
    ...rest.filter((e) => shown.has(e.id)).map((entry) => ({ entry, role: isPlanned(entry) && !entry.archived_at ? ('planned' as const) : ('idea' as const) })),
  ];
  return { pins, hidden: rest.filter((e) => isLive(e) && !shown.has(e.id)).length };
}

/** Kilometres or metres, for "1.2 km from the hotel". */
export function distanceText(m: number): string {
  if (m < 950) return `${Math.max(50, Math.round(m / 50) * 50)} m`;
  return `${(m / 1000).toFixed(m < 9950 ? 1 : 0)} km`;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const parts = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return { m: m - 1, day, wd: new Date(Date.UTC(y, m - 1, day)).getUTCDay() };
};

/** "Feb 14–19", "Feb 28–Mar 2" (Days panel). */
export function shortRange(first: string, last: string): string {
  const a = parts(first);
  const b = parts(last);
  if (first === last) return `${MON[a.m]} ${a.day}`;
  return a.m === b.m ? `${MON[a.m]} ${a.day}–${b.day}` : `${MON[a.m]} ${a.day}–${MON[b.m]} ${b.day}`;
}

/** "Sun 14" (Days panel). */
export function dayShort(date: string): string {
  const a = parts(date);
  return `${WD[a.wd]} ${a.day}`;
}

/** "Sun 14 Feb" (day header). */
export function dayLong(date: string): string {
  const a = parts(date);
  return `${WD[a.wd]} ${a.day} ${MON[a.m]}`;
}

/** "Sun 14 – Fri 19 Feb" (place header). */
export function placeRange(first: string, last: string): string {
  const a = parts(first);
  const b = parts(last);
  return a.m === b.m ? `${WD[a.wd]} ${a.day} – ${dayLong(last)}` : `${dayLong(first)} – ${dayLong(last)}`;
}

/**
 * Stop numbers for a place, shared by the map and the Itinerary (owner, Dec 13, 2026): its
 * days' timed Planned entries (not stays or journeys) in time order, 1, 2, 3… across the days.
 * An entry over several days keeps its first number.
 */
export function placeNumbers(days: TripDay[], shown: Entry[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of days) {
    const list = plannedOnDay(d, shown)
      .filter((e) => !e.stay && !e.transport)
      .map((e) => ({ e, t: routeTime(e, d.date) }))
      .filter((x): x is { e: Entry; t: number } => x.t !== null)
      .sort((a, b) => a.t - b.t || a.e.title.localeCompare(b.e.title));
    for (const { e } of list) if (!out.has(e.id)) out.set(e.id, String(out.size + 1));
  }
  return out;
}

/** Marks for a day from its route: H for hotels, 1, 2, 3… for stops, ✈ or ▸ for journeys. */
export function routeMarks(stops: Stop[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of stops) if (!out.has(s.entry.id)) out.set(s.entry.id, s.mark);
  return out;
}

/**
 * Deadlines and payments dated before the trip's first day (most of them), for the whole-trip
 * Itinerary (owner, Dec 13, 2026). Follows the shared filter's stages and types; the To book
 * alert shows only "book by" dates. Without trip dates, every one is listed.
 */
export function beforeTrip(entries: Entry[], days: TripDay[], filters: Filters, today: string, zone: string): DeadlineItem[] {
  const first = days[0]?.date ?? null;
  const ok = new Set(applyFilters(entries, { ...filters, alert: 'all' }).map((e) => e.id));
  return deadlines(entries, today, zone).filter(
    (d) => ok.has(d.entry.id) && (!first || d.date < first) && (filters.alert !== 'to_book' || d.kind === 'book_by') && filters.alert !== 'to_check',
  );
}

const pinned = (e: Entry | null | undefined): e is Entry => !!e && !e.archived_at && e.latitude != null && e.longitude != null;

/**
 * The hotels Not scheduled measures distances from (owner, Dec 13, 2026): on a day, that
 * night's hotel (on a check-out day, the night before's); else every Planned hotel at the place.
 */
export function distanceHotels(scope: Scope, days: TripDay[], entries: Entry[], placeId: string | null): Entry[] {
  if (scope.kind === 'day') {
    const day = days.find((d) => d.id === scope.id);
    const h = day ? stayForNight(entries, day.date) ?? stayForNight(entries, addDays(day.date, -1)) : null;
    if (pinned(h)) return [h];
  }
  return placeId ? entries.filter((e) => e.stay && isPlanned(e) && pinned(e) && e.place_id === placeId) : [];
}

/** The nearest of those hotels to an entry with a pin, and how far. */
export function nearestHotel(e: Entry, hotels: Entry[]): { hotel: Entry; metres: number } | null {
  if (e.latitude == null || e.longitude == null) return null;
  let best: { hotel: Entry; metres: number } | null = null;
  for (const h of hotels) {
    if (h.id === e.id) continue;
    const metres = metresBetween({ lat: h.latitude!, lng: h.longitude! }, { lat: e.latitude, lng: e.longitude });
    if (!best || metres < best.metres) best = { hotel: h, metres };
  }
  return best;
}
