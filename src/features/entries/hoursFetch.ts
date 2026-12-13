// Opening hours from Google after an address lookup (change N). The owner's own hours are never
// replaced; a failure leaves the entry as it was.
import { hoursForPlace } from '@/data/maps';
import type { Entry } from '@/data/models';
import type { AddressLookup } from '@/domain/addressCheck';
import { hasHours, hoursStale, HOURS_KEY, mergeGoogle, type OpeningHours } from '@/domain/hours';

export const hoursOf = (meta: Record<string, unknown> | null | undefined): OpeningHours | null => (meta?.[HOURS_KEY] as OpeningHours | undefined) ?? null;

/** The Google place to take hours from: only one we trust (no Check flag), so hours never come from the wrong place. */
export const hoursPlace = (lookup: AddressLookup | null | undefined): string | null => (lookup && !lookup.flag ? lookup.place_id ?? null : null);

/** The draft (or payload) with Google's hours merged in, when its type keeps hours. */
export async function withGoogleHours<T extends { type: string; custom_metadata: Record<string, unknown> }>(d: T, placeId: string | null | undefined): Promise<T> {
  if (!placeId || !hasHours(d.type)) return d;
  try {
    const google = await hoursForPlace(placeId);
    return { ...d, custom_metadata: { ...d.custom_metadata, [HOURS_KEY]: mergeGoogle(hoursOf(d.custom_metadata), google) } };
  } catch {
    return d;
  }
}

/** Hours to fetch while the trip is open: never fetched yet, or stale before the trip. */
export function needsHours(e: Entry, tripStart: string | null, today: string): boolean {
  const placeId = hoursPlace(e.address_lookup);
  if (e.archived_at || !placeId || !hasHours(e.type)) return false;
  const h = hoursOf(e.custom_metadata);
  return !h || hoursStale(h, tripStart, today);
}
