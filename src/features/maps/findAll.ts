// "Find all on the map" (Phase 5): pins for every entry that has none yet, in one go. Plain
// rules, no AI: an entry is searched by its address, or by its name in its place when it has no
// address. A clear single answer is pinned; several different places are left for the owner.
import type { Entry } from '@/data/models';
import { metresBetween, onePlace } from '@/domain/route';

/** Further than this from the entry's place, a name-only match is not trusted. */
export const NEAR_LIMIT_M = 100_000;

/** Entries that can still get a pin: live, not a ride or flight, not an automatic breakfast. */
export function needsPin(e: Entry): boolean {
  return !e.archived_at && !e.transport && !e.breakfast_of && e.pin_status !== 'verified';
}

/** What to search for: the address, else "name, place". Null when there is nothing to go on. */
export function pinQuery(e: Entry, placeName: string | null): { query: string; byName: boolean } | null {
  const address = (e.address ?? '').trim() || (e.local_address ?? '').trim();
  if (address) return { query: address, byName: false };
  if (!placeName) return null;
  return { query: `${e.title.trim()}, ${placeName}`, byName: true };
}

/**
 * An address added without a Google lookup (by the Claude connector, or before change G) that
 * is not on the map yet: the app looks it up once, automatically, when the trip is open.
 */
export function needsAutoLookup(e: Entry): boolean {
  return !e.archived_at && !e.transport && !e.breakfast_of && !!(e.address ?? '').trim() && !e.address_lookup && e.pin_status === 'missing';
}

/**
 * Where an entry should be, for the "more than 50 km away" check: another hotel in its place,
 * else any hotel of the trip. Null when the trip has no hotel on the map yet.
 */
export function hotelRef(e: Entry, all: Entry[]): { lat: number; lng: number } | null {
  const hotels = all.filter((x) => x.stay && x.id !== e.id && !x.archived_at && x.latitude != null && x.longitude != null);
  const h = hotels.find((x) => e.place_id && x.place_id === e.place_id) ?? hotels[0];
  return h ? { lat: h.latitude!, lng: h.longitude! } : null;
}

export type Judged<T> = { kind: 'one'; found: T } | { kind: 'choose' } | { kind: 'none' };

/**
 * What a search gave: one place (or several at the same spot) is pinned; several different
 * places need the owner. A name-only search must find a real place (not a whole town) near the
 * entry's place, so "Lunch, Hanoi" never pins somewhere far away or vague.
 */
export function judge<T extends { lat: number; lng: number; pin_status: string }>(found: T[], byName: boolean, near: { lat: number; lng: number } | null): Judged<T> {
  let list = found;
  if (byName) list = list.filter((f) => f.pin_status === 'verified' && (!near || metresBetween(f, near) <= NEAR_LIMIT_M));
  const one = onePlace(list);
  if (one) return { kind: 'one', found: one };
  return list.length > 1 ? { kind: 'choose' } : { kind: 'none' };
}
