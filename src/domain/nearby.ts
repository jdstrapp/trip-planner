// Nearby alerts (V3.3 part 3c, doc 14 §9). Plain rules, no AI: which entries the phone watches,
// which of them it tells iOS about (iOS watches at most 20 areas at once), and whether arriving
// near one sends an alert: open now, at most once per entry per day, not while paused.
// Location stays on the phone; nothing here is sent anywhere.
import { metresBetween } from './briefing';
import { visitNote, type OpeningHours } from './hours';

/** How close counts as nearby, in metres. */
export const NEARBY_RADIUS_M = 150;
/** iOS watches 20 areas; one is kept for "you have moved", so the list is refreshed. */
export const MAX_PLACES = 19;
/** The "you have moved" area is never smaller than this. */
const MIN_MOVE_M = 1000;

/** Types that are not places to visit: you are there anyway, or it is a journey. */
const NOT_VISITS: readonly string[] = ['Stay', 'Getting around'];

export type NearbyPlace = { id: string; title: string; lat: number; lng: number; hours: OpeningHours | null };

type EntryLike = {
  id: string;
  title: string;
  type: string;
  stage: string;
  archived_at: string | null;
  latitude: number | null;
  longitude: number | null;
  pin_status: string;
  custom_metadata: Record<string, unknown> | null;
};

type TripLike = { exact_start_date: string | null; exact_end_date: string | null; archived_at: string | null };

/** Watching runs from the first to the last day of the trip (phone's local date). */
export function tripRunning(trip: TripLike, today: string): boolean {
  if (trip.archived_at || !trip.exact_start_date || !trip.exact_end_date) return false;
  return trip.exact_start_date <= today && today <= trip.exact_end_date;
}

/** Entries on the list (not Done, not archived) with a pin you can measure to. */
export function nearbyPlaces(entries: EntryLike[]): NearbyPlace[] {
  return entries
    .filter((e) => !e.archived_at && e.stage !== 'done' && !NOT_VISITS.includes(e.type))
    .filter((e) => e.latitude != null && e.longitude != null && e.pin_status !== 'missing')
    .map((e) => ({
      id: e.id,
      title: e.title,
      lat: e.latitude as number,
      lng: e.longitude as number,
      hours: (e.custom_metadata?.opening_hours as OpeningHours | undefined) ?? null,
    }));
}

export type Region = { identifier: string; latitude: number; longitude: number; radius: number; notifyOnEnter: boolean; notifyOnExit: boolean };
export const MOVE_ID = 'moved';

/**
 * The areas for iOS: the nearest places, plus one around you that reaches the farthest of them;
 * leaving it means the nearest places have changed, so the list is worked out again.
 */
export function pickRegions(places: NearbyPlace[], here: { lat: number; lng: number }): Region[] {
  const near = places
    .map((p) => ({ p, d: metresBetween(here, p) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, MAX_PLACES);
  if (!near.length) return [];
  const regions: Region[] = near.map(({ p }) => ({ identifier: p.id, latitude: p.lat, longitude: p.lng, radius: NEARBY_RADIUS_M, notifyOnEnter: true, notifyOnExit: false }));
  const reach = Math.max(MIN_MOVE_M, near[near.length - 1].d);
  regions.push({ identifier: MOVE_ID, latitude: here.lat, longitude: here.lng, radius: reach, notifyOnEnter: false, notifyOnExit: true });
  return regions;
}

/** Open now, or hours unknown (then the alert says to check). */
export function openNow(hours: OpeningHours | null, date: string, time: string): 'open' | 'unknown' | 'closed' {
  if (!hours?.periods) return 'unknown';
  return visitNote(hours, date, time, null) === null ? 'open' : 'closed';
}

/** What the phone remembers between alerts: one day at a time. */
export type NearbyMemory = { date: string; sent: string[]; paused: boolean };

export const freshMemory = (date: string): NearbyMemory => ({ date, sent: [], paused: false });
export const memoryFor = (m: NearbyMemory | null, date: string): NearbyMemory => (m && m.date === date ? m : freshMemory(date));

/** Whether arriving near this place sends an alert now, and its text. */
export function nearbyAlert(place: NearbyPlace, memory: NearbyMemory, date: string, time: string): { title: string; body: string } | null {
  const m = memoryFor(memory, date);
  if (m.paused || m.sent.includes(place.id)) return null;
  const open = openNow(place.hours, date, time);
  if (open === 'closed') return null;
  return {
    title: `${place.title} is nearby`,
    body: open === 'open' ? 'On your list and open now.' : 'On your list. Opening hours unknown: check before you go.',
  };
}

export const markSent = (m: NearbyMemory, id: string): NearbyMemory => ({ ...m, sent: [...m.sent.filter((x) => x !== id), id] });
/** Remind me next time: the next arrival alerts again, even today. */
export const forget = (m: NearbyMemory, id: string): NearbyMemory => ({ ...m, sent: m.sent.filter((x) => x !== id) });
export const pauseToday = (m: NearbyMemory): NearbyMemory => ({ ...m, paused: true });
