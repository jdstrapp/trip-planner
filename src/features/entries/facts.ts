// Pure helpers for the details panel's row actions (tested in tests/facts.test.ts).
// The panel never books, pays or cancels: links only open the provider's own page.
import type { Entry } from '@/data/models';
import { isPlanned, stayCoversNight } from '@/domain/alerts';
import { stayTime } from '@/domain/calendar';
import { addDays } from '@/domain/dates';

/** Where a directions link points: the text to search for, and Google's place ID when trusted. */
export type MapTarget = {
  /** Google's address, the original address, the local address or the name (see placeQuery). */
  query: string;
  /** Google's place ID, only from a lookup that looks right (no Check flag). */
  placeId?: string | null;
};

/**
 * Google Maps directions link; without an origin the map starts from where you are.
 * Google Maps gets the place ID beside the text, so it opens exactly that place (owner decision
 * Dec 13, 2026). The app uses Google Maps only (owner decision Dec 14, 2026).
 */
export function directionsUrl(destination: MapTarget, origin?: MapTarget | null): string {
  const q = encodeURIComponent;
  const id = (name: string, t: MapTarget) => (t.placeId ? `&${name}_place_id=${q(t.placeId)}` : '');
  return (
    `https://www.google.com/maps/dir/?api=1&destination=${q(destination.query)}${id('destination', destination)}` +
    (origin ? `&origin=${q(origin.query)}${id('origin', origin)}` : '')
  );
}

type Targetable = Pick<Entry, 'title' | 'address' | 'local_address'> & {
  address_lookup?: Entry['address_lookup'];
};

/** An entry (or the panel's draft) as a map target. A flagged lookup's place ID is not trusted. */
export function mapTarget(e: Targetable, town?: { name: string; country: string | null } | null): MapTarget {
  const lookup = e.address_lookup;
  const query = placeQuery(e);
  // Only a name: the town goes with it, or a map app looks for it around you (change request 86).
  const bare = !!town && query === e.title.trim();
  return {
    query: bare ? [query, town.name, town.country].filter(Boolean).join(', ') : query,
    placeId: lookup && !lookup.flag && lookup.place_id ? lookup.place_id : null,
  };
}

/** A phone number as a tel: link (spaces, dots and brackets dropped). */
export function telUrl(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

/**
 * Where to send the map: Google's address from the lookup (change G), else the original
 * address, else the local address, else the name.
 */
export function placeQuery(e: Pick<Entry, 'title' | 'address' | 'local_address'> & { address_lookup?: Entry['address_lookup'] }): string {
  return (e.address_lookup?.google || e.address || e.local_address || e.title).trim();
}

/** The Planned stay you sleep at on a night (latest check-in wins, as in the calendar). */
export function stayForNight(entries: Entry[], date: string): Entry | null {
  return (
    entries
      .filter((e) => isPlanned(e) && e.stay && stayCoversNight(e, date))
      .sort((a, b) => b.stay!.check_in_day.localeCompare(a.stay!.check_in_day) || a.id.localeCompare(b.id))[0] ?? null
  );
}

/** When and where an entry happens, for choosing where its directions start. */
export type OriginAt = {
  /** Local date of the entry (check-in day for a stay, departure day for a ride). */
  date: string | null;
  /** Local start time in minutes after midnight, when timed. */
  startMin?: number | null;
  /** The entry's place, for an entry not on a day. */
  placeId?: string | null;
};

/**
 * Where directions start (owner decision, Dec 10, 2026, "smart by time"):
 *  - a stay: the hotel of the night before check-in (the previous stop);
 *  - a dated entry: the hotel slept in the night before (where you woke up). On a day you
 *    change hotels, from the planned arrival at the new hotel onwards, the new hotel;
 *    an untimed entry on that day uses the new hotel. With only one of the two, that one;
 *  - an entry not on a day: a Planned hotel at the entry's place;
 *  - otherwise null, and the map app starts from where you are.
 */
export function directionsOrigin(entries: Entry[], at: OriginAt, self: { id?: string; isStay: boolean }): Entry | null {
  const other = (s: Entry | null) => (s && s.id !== self.id ? s : null);
  if (!at.date) {
    if (!at.placeId) return null;
    const here = entries
      .filter((e) => e.id !== self.id && isPlanned(e) && e.stay && !e.archived_at && e.place_id === at.placeId)
      .sort((a, b) => a.stay!.check_in_day.localeCompare(b.stay!.check_in_day));
    return here[0] ?? null;
  }
  const lastNight = other(stayForNight(entries, addDays(at.date, -1)));
  if (self.isStay) return lastNight;
  const tonight = other(stayForNight(entries, at.date));
  if (!lastNight || !tonight || lastNight.id === tonight.id) return lastNight ?? tonight;
  // Moving day: the new hotel only once you have arrived there.
  if (at.startMin == null) return tonight;
  return at.startMin >= stayTime(tonight, 'arrive')!.min ? tonight : lastNight;
}

/** Money as the owner reads it, e.g. "₫2,400,000" or "US$38.50". */
export function money(amount: number | string | null | undefined, currency: string | null | undefined): string {
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (n == null || Number.isNaN(n)) return '';
  if (!currency) return n.toLocaleString('en-US');
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
  } catch {
    return `${n.toLocaleString('en-US')} ${currency}`;
  }
}
