// Two addresses (change G, 16-change-set-dec-12.md): the original as entered, and Google's
// address from the lookup, with a "Check" flag when the lookup may be wrong. Plain rules, no AI.
// No imports: the Claude connector (Deno) runs this file as it is.

/** Metres between two points (good enough for "is it the same spot?"). */
export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Places this close together count as one answer (a hotel and its street address, say). */
export const SAME_SPOT_M = 150;

/**
 * The one place a typed address means: the only answer, or the first when every answer is at the
 * same spot. Null when there is no answer or several different places (then the owner chooses).
 */
export function onePlace<T extends { lat: number; lng: number }>(found: T[]): T | null {
  if (!found.length) return null;
  return found.every((f) => metresBetween(f, found[0]) <= SAME_SPOT_M) ? found[0] : null;
}

/** Why Google's address needs checking. Null means it looks right. */
export type AddressFlag = 'not_found' | 'several' | 'imprecise' | 'partial' | 'mismatch' | 'far' | 'failed';

/** Stored on the entry (entries.address_lookup). */
export type AddressLookup = {
  /** Google's address, or null when nothing was found. */
  google: string | null;
  flag: AddressFlag | null;
  /** When the lookup ran (ISO). */
  at: string;
  /** Google's place ID, for opening hours (change N). */
  place_id?: string | null;
};

export const FLAG_TEXT: Record<AddressFlag, string> = {
  not_found: 'Google found nothing for this address',
  several: 'Several different places match: choose one',
  imprecise: 'Google found only the street or area, not the building',
  partial: 'Google matched only part of the address',
  mismatch: 'The number, postcode or town differs from yours',
  far: 'More than 50 km from this place',
  failed: 'The lookup did not run (no connection?)',
};

/** Flags the owner can wave through with "Looks right": there is a Google address to accept. */
export const CAN_CONFIRM: readonly AddressFlag[] = ['imprecise', 'partial', 'mismatch', 'far'];

/** Further than this from the entry's place, the address is flagged. */
export const FAR_M = 50_000;

/** A lookup answer: Google's address and pin, how exact it is, and the address's parts. */
export type LookupResult = {
  address: string;
  lat: number;
  lng: number;
  /** verified: the building or a named place; approximate: a street, area or town. */
  pin_status: 'verified' | 'approximate' | 'missing';
  partial?: boolean;
  /** Google's address parts (long and short names), for comparing with the original. */
  parts?: string[];
  placeId?: string;
};

/** Lower case, accents and punctuation removed, so "Bến Thành" matches "Ben Thanh". */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Numbers in the original that start with a digit: house numbers (46A, 180-188) and postcodes (75001). */
export function numbersIn(original: string): string[] {
  return (original.match(/(^|[\s,])(\d[\dA-Za-z/-]*)/g) ?? []).map((m) => normalize(m)).filter(Boolean);
}

/**
 * The town or area in the original: its last comma-separated part with no digits and at least
 * three letters, when the original has more than one part. "D1" or a postcode is not a town.
 */
export function townIn(original: string): string | null {
  const segs = original.split(',').map((s) => s.trim()).filter(Boolean);
  if (segs.length < 2) return null;
  for (let i = segs.length - 1; i >= 1; i--) {
    const s = segs[i];
    if (!/\d/.test(s) && normalize(s).replace(/ /g, '').length >= 3) return normalize(s);
  }
  return null;
}

/** True when a number, postcode or town in the original is missing from Google's answer. */
export function disagrees(original: string, r: Pick<LookupResult, 'address' | 'parts'>): boolean {
  const google = ` ${normalize([r.address, ...(r.parts ?? [])].join(' '))} `;
  for (const n of numbersIn(original)) {
    // "180 188" (a range) matches when each number appears.
    if (!n.split(' ').every((x) => google.includes(` ${x} `) || google.includes(` ${x}`))) return true;
  }
  const town = townIn(original);
  return !!town && !google.includes(` ${town} `) && !google.includes(` ${town}`);
}

/**
 * Judges one lookup answer against the original. The order matters only for the message shown:
 * partial, then not precise, then disagreeing parts, then too far.
 */
export function flagFor(original: string, r: LookupResult, ref: { lat: number; lng: number } | null): AddressFlag | null {
  if (r.partial) return 'partial';
  if (r.pin_status !== 'verified') return 'imprecise';
  if (disagrees(original, r)) return 'mismatch';
  if (ref && metresBetween(r, ref) > FAR_M) return 'far';
  return null;
}

/** What the entry stores after a lookup. */
export type LookupOutcome = {
  lookup: AddressLookup;
  latitude: number | null;
  longitude: number | null;
  pin_status: 'verified' | 'approximate' | 'missing';
};

/** A Google answer, flagged or not: a flagged address keeps its pin but only as approximate. */
export function outcomeOf(original: string, r: LookupResult, ref: { lat: number; lng: number } | null, now = new Date()): LookupOutcome {
  const flag = flagFor(original, r, ref);
  return {
    lookup: { google: r.address || null, flag, at: now.toISOString(), place_id: r.placeId ?? null },
    latitude: r.lat,
    longitude: r.lng,
    pin_status: flag ? 'approximate' : 'verified',
  };
}

/** No pin: nothing found, several places, or the lookup failed. */
export function noPin(flag: AddressFlag, now = new Date()): LookupOutcome {
  return { lookup: { google: null, flag, at: now.toISOString() }, latitude: null, longitude: null, pin_status: 'missing' };
}

/** The owner chose this place (a suggestion, or one of several): it is right by definition. */
export function chosen(r: Pick<LookupResult, 'address' | 'lat' | 'lng' | 'placeId'>, now = new Date()): LookupOutcome {
  return { lookup: { google: r.address || null, flag: null, at: now.toISOString(), place_id: r.placeId ?? null }, latitude: r.lat, longitude: r.lng, pin_status: 'verified' };
}

/** "Looks right": the flag clears and the pin counts as exact. */
export function confirmed(l: AddressLookup, now = new Date()): AddressLookup {
  return { ...l, flag: null, at: now.toISOString() };
}

/**
 * The whole lookup for a typed original: a text search first; one place (or several at the same
 * spot) is the answer; several different places are flagged for the owner to choose; nothing
 * falls back to the address lookup; still nothing is "not found". A failure is "failed".
 */
export async function lookUp(
  original: string,
  ref: { lat: number; lng: number } | null,
  find: (q: string) => Promise<LookupResult[]>,
  geocode: (q: string) => Promise<LookupResult | null>,
  now = new Date(),
): Promise<{ outcome: LookupOutcome; choices: LookupResult[] }> {
  try {
    const found = await find(original);
    const one = onePlace(found);
    if (one) return { outcome: outcomeOf(original, one, ref, now), choices: [] };
    if (found.length > 1) return { outcome: noPin('several', now), choices: found };
    const g = await geocode(original);
    return { outcome: g ? outcomeOf(original, g, ref, now) : noPin('not_found', now), choices: [] };
  } catch {
    return { outcome: noPin('failed', now), choices: [] };
  }
}

/** Google advises refreshing a stored place ID once it is older than 12 months (Phase 7). */
export const PLACE_ID_MAX_AGE_DAYS = 365;

/** True when the lookup's place ID is more than 12 months old. */
export function placeIdStale(l: AddressLookup | null | undefined, now = new Date()): boolean {
  if (!l?.place_id || !l.at) return false;
  const t = Date.parse(l.at);
  return Number.isFinite(t) && now.getTime() - t > PLACE_ID_MAX_AGE_DAYS * 86_400_000;
}

/** The lookup with the refreshed ID (null: Google no longer knows the place) and a new date. */
export function withPlaceId(l: AddressLookup, id: string | null, now = new Date()): AddressLookup {
  return { ...l, place_id: id, at: now.toISOString() };
}
