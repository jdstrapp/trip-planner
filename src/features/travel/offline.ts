// The iPhone's offline copy of the owner's trips (V3.2, doc 14 §5 and §7). Plain code, tested in
// tests/offline.test.ts. Owner decision Dec 18, 2026: the owner's own data stays while the trip is
// on the phone; Google's data (its address line, opening hours, map pins) is kept for less than
// 30 days from the last sync, then left out until the phone syncs again. Google place IDs may be
// kept (Google's terms exempt them).
import type { Entry } from '@/data/models';
import { HOURS_KEY } from '@/domain/hours';

export const GOOGLE_DAYS = 30;
const DAY_MS = 86_400_000;

/** The queries the offline copy keeps: the owner's profile, trips, each trip, its entries and guides,
 * the journal (V3.4), the lists of Wikimedia photos and the trips' pictures (free to keep; owner, Dec 19, 2026). Google's photos are never kept. */
const KEPT = new Set(['profile', 'trips', 'trip', 'entries', 'guides', 'wikiphotos', 'tripphoto', 'rates', 'journal']);
export function keptOffline(key: readonly unknown[]): boolean {
  return typeof key[0] === 'string' && KEPT.has(key[0]);
}

export type OfflineCopy = {
  version: 1;
  savedAt: string;
  queries: { key: unknown[]; data: unknown }[];
};

export function makeCopy(queries: { key: readonly unknown[]; data: unknown }[], now: Date): OfflineCopy {
  return {
    version: 1,
    savedAt: now.toISOString(),
    queries: queries.filter((q) => keptOffline(q.key) && q.data !== undefined).map((q) => ({ key: [...q.key], data: q.data })),
  };
}

/** The entry without Google's content: its address line, opening hours and the pin Google placed. */
export function withoutGoogle(e: Entry): Entry {
  const meta = { ...(e.custom_metadata ?? {}) };
  delete meta[HOURS_KEY];
  const googlePin = !!e.address_lookup;
  return {
    ...e,
    address_lookup: e.address_lookup ? { ...e.address_lookup, google: null } : null,
    custom_metadata: meta,
    ...(googlePin ? { latitude: null, longitude: null, pin_status: 'missing' as const } : {}),
  };
}

/** The date after which Google's data is left out of a copy saved at savedAt. */
export function googleUntil(savedAt: string): Date {
  return new Date(new Date(savedAt).getTime() + (GOOGLE_DAYS - 1) * DAY_MS);
}

/** The copy to put back on screen: Google's data left out once it is 29 days old or more. */
export function restoreCopy(copy: OfflineCopy, now: Date): { queries: OfflineCopy['queries']; googleDropped: boolean } {
  if (copy.version !== 1) return { queries: [], googleDropped: false };
  const old = now.getTime() >= googleUntil(copy.savedAt).getTime();
  if (!old) return { queries: copy.queries, googleDropped: false };
  return {
    googleDropped: true,
    queries: copy.queries.map((q) => (q.key[0] === 'entries' && Array.isArray(q.data) ? { ...q, data: (q.data as Entry[]).map(withoutGoogle) } : q)),
  };
}
