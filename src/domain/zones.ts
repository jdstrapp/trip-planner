// Time zones the app works out itself, and the short pick-list shown when editing.
// Deterministic: a place's zone comes from its guide (owner's choice), else its country when the
// country has one zone, else its town name matching a zone's city. Nothing here is guessed by AI.
import { getAllCountries, getAllTimezones, getCountry, getTimezone } from 'countries-and-timezones';

import type { Place, PlaceGuide, TripDay } from '@/data/models';
import { isValidTimeZone, zoneLabel, zoneOffsetMinutes } from './time';

/** Country names people type that differ from the list's names. */
const ALIASES: Record<string, string> = {
  'viet nam': 'VN',
  usa: 'US',
  'u.s.': 'US',
  'u.s.a.': 'US',
  'united states of america': 'US',
  uk: 'GB',
  'u.k.': 'GB',
  'great britain': 'GB',
  britain: 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  'northern ireland': 'GB',
  korea: 'KR',
  'south korea': 'KR',
  'north korea': 'KP',
  russia: 'RU',
  'czech republic': 'CZ',
  czechia: 'CZ',
  laos: 'LA',
  taiwan: 'TW',
  iran: 'IR',
  syria: 'SY',
  bolivia: 'BO',
  venezuela: 'VE',
  tanzania: 'TZ',
  moldova: 'MD',
  'ivory coast': 'CI',
  holland: 'NL',
  'the netherlands': 'NL',
  burma: 'MM',
  'hong kong': 'HK',
  macau: 'MO',
  macao: 'MO',
  brunei: 'BN',
  'cape verde': 'CV',
  uae: 'AE',
  turkey: 'TR',
  türkiye: 'TR',
  vatican: 'VA',
  'east timor': 'TL',
};

const norm = (s: string) => s.trim().toLowerCase();

/** Two-letter country code for a country name or code, or null when unknown. */
export function countryCode(country: string | null | undefined): string | null {
  if (!country?.trim()) return null;
  const n = norm(country);
  if (ALIASES[n]) return ALIASES[n];
  if (/^[a-z]{2}$/.test(n) && getCountry(n.toUpperCase())) return n.toUpperCase();
  const all = Object.values(getAllCountries());
  return all.find((c) => norm(c.name) === n)?.id ?? null;
}

/** The zones that belong to a country (zones it only shares with a neighbour are left out). */
export function countryZones(country: string | null | undefined): string[] {
  const code = countryCode(country);
  if (!code) return [];
  const c = getCountry(code);
  if (!c) return [];
  const own = c.timezones.filter((z) => {
    const tz = getTimezone(z);
    return tz && !tz.aliasOf && tz.countries[0] === code;
  });
  return (own.length ? own : c.timezones).filter(isValidTimeZone);
}

const cityKey = (s: string) =>
  norm(s)
    .replace(/\s+city$/, '')
    .replace(/[^a-z]+/g, '');

/** Zone whose city part matches a town name, e.g. "New York" → America/New_York. */
function zoneByCity(name: string, among: string[]): string | null {
  const k = cityKey(name);
  if (!k) return null;
  return among.find((z) => cityKey(z.split('/').pop()!.replace(/_/g, ' ')) === k) ?? null;
}

export type PlaceZone = { zone: string; how: 'guide' | 'country' | 'city' };

/** A place's time zone, or null when it cannot be worked out (the owner picks it once in the guide). */
export function placeZone(place: Pick<Place, 'name' | 'country'>, guide?: Pick<PlaceGuide, 'time_zone'> | null): PlaceZone | null {
  if (guide?.time_zone && isValidTimeZone(guide.time_zone)) return { zone: guide.time_zone, how: 'guide' };
  const zones = countryZones(place.country);
  if (zones.length === 1) return { zone: zones[0], how: 'country' };
  const byCity = zoneByCity(place.name, zones.length ? zones : allZones());
  return byCity ? { zone: byCity, how: 'city' } : null;
}

export type ZoneContext = { days: TripDay[]; places: Place[]; guides: PlaceGuide[]; homeZone: string };

const guideOf = (c: ZoneContext, p: Place) => c.guides.find((g) => g.place_key === p.place_key) ?? null;

/** The zone of the place an entry is at (its trip day's place, else its chosen place), or null when unknown. */
export function zoneOfPlaceAt(c: ZoneContext, date: string | null | undefined, placeId?: string | null): string | null {
  const place = placeAt(c, date, placeId);
  return place ? placeZone(place, guideOf(c, place))?.zone ?? null : null;
}

/** The zone a new entry should use: its place's zone, else the trip's home zone. */
export function autoZone(c: ZoneContext, date: string | null | undefined, placeId?: string | null): string {
  return zoneOfPlaceAt(c, date, placeId) ?? c.homeZone;
}

/** The place an entry is at, for the "this place uses … time" hint. */
export function placeAt(c: ZoneContext, date: string | null | undefined, placeId?: string | null): Place | null {
  const dayPlace = date ? c.days.find((d) => d.date === date)?.place_id : null;
  return c.places.find((p) => p.id === (dayPlace ?? placeId)) ?? null;
}

/** "UTC+7", "UTC−5", "UTC+5:30" on a given date (summer time included). */
export function offsetText(zone: string, date?: string | null): string {
  const at = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00Z`) : new Date();
  const m = zoneOffsetMinutes(zone, at);
  if (m === 0) return 'UTC';
  const a = Math.abs(m);
  return `UTC${m < 0 ? '−' : '+'}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
}

export type ZoneOption = { value: string; label: string };

const withOffset = (zone: string, date?: string | null) => `${zoneLabel(zone)} (${offsetText(zone, date)})`;

/** The short list for this trip: its places' zones, home, this device, and the current value. */
export function tripZoneOptions(c: ZoneContext, opts: { current?: string; device?: string; date?: string | null } = {}): ZoneOption[] {
  const out: ZoneOption[] = [];
  const names = new Map<string, string[]>();
  for (const p of c.places) {
    const z = placeZone(p, guideOf(c, p))?.zone;
    if (!z) continue;
    const list = names.get(z) ?? [];
    if (!list.includes(p.name)) list.push(p.name);
    names.set(z, list);
  }
  for (const [z, ps] of names) out.push({ value: z, label: `${ps.join(', ')} · ${withOffset(z, opts.date)}` });
  const add = (z: string | undefined, prefix: string) => {
    if (z && isValidTimeZone(z) && !out.some((o) => o.value === z)) out.push({ value: z, label: `${prefix}${withOffset(z, opts.date)}` });
  };
  add(c.homeZone, 'Home · ');
  add(opts.device, 'This device · ');
  add(opts.current, '');
  return out;
}

/** Every current zone name (old aliases such as Asia/Saigon left out), that this browser can use. */
export function allZones(): string[] {
  return Object.values(getAllTimezones())
    .filter((z) => !z.aliasOf && z.name.includes('/') && z.countries.length > 0)
    .map((z) => z.name)
    .filter(isValidTimeZone);
}

/** Search all zones by city, region or country name: "lisbon", "vietnam", "new york". */
export function searchZones(query: string, date?: string | null, limit = 12): ZoneOption[] {
  const q = norm(query);
  if (!q) return [];
  const code = countryCode(query);
  const hits = allZones().filter((z) => {
    if (norm(z.replace(/_/g, ' ')).includes(q)) return true;
    const countries = getTimezone(z)?.countries ?? [];
    return countries.some((cc) => cc === code || norm(getCountry(cc)?.name ?? '').includes(q));
  });
  return hits.slice(0, limit).map((z) => {
    const cc = getTimezone(z)?.countries[0];
    const country = cc ? getCountry(cc)?.name : undefined;
    return { value: z, label: `${zoneLabel(z)}${country ? `, ${country}` : ''} (${offsetText(z, date)})` };
  });
}
