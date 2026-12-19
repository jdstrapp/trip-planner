// Pure parts of the maps function (tested in tests/maps.test.ts): request checks, the Google
// requests it is allowed to make, and how answers become pins, suggestions and travel times.
// The function only ever calls these fixed Google endpoints (the allowlist).

export const GOOGLE = {
  autocomplete: 'https://places.googleapis.com/v1/places:autocomplete',
  details: 'https://places.googleapis.com/v1/places/',
  search: 'https://places.googleapis.com/v1/places:searchText',
  geocode: 'https://maps.googleapis.com/maps/api/geocode/json',
  routes: 'https://routes.googleapis.com/directions/v2:computeRoutes',
} as const;

export type LatLng = { lat: number; lng: number };
export type PinStatus = 'verified' | 'approximate' | 'missing';
/**
 * A pin. partial: Google matched only part of the text. parts: the address's parts (long and
 * short names), so the app can check them against the owner's original address (change G).
 */
export type Pin = { address: string; lat: number; lng: number; pin_status: PinStatus; partial?: boolean; parts?: string[]; placeId?: string };
export type Suggestion = { placeId: string; text: string; main: string; secondary: string };
/** A place found by a text search: a pin plus the place's own name. */
export type Found = Pin & { placeId: string; name: string };
/** Narrow a search to airports or stations (the ends of flights and trains). */
export type FindKind = 'airport' | 'train_station';
/** How a leg is travelled. Ride uses driving time (a taxi or ride app). */
/** bike: the iPhone's Bike button (change request 54). Google has cycling times only in some countries. */
export type LegMode = 'walk' | 'transit' | 'ride' | 'drive' | 'bike';
export type Leg = { mode: LegMode; minutes: number; meters: number; polyline: string | null };

export type MapsRequest =
  | { action: 'autocomplete'; input: string; sessionToken: string; near?: LatLng | null }
  | { action: 'details'; placeId: string; sessionToken: string }
  | { action: 'hours'; placeId: string }
  /** Up to four of Google's photos of a place, for the iPhone's entry details (change request 55). */
  | { action: 'photos'; placeId: string }
  /** A place's name and address in a local language (owner, Dec 13, 2026). */
  | { action: 'local'; placeId: string; language: string }
  /** A stored place ID checked again after 12 months (Google's advice; IDs-only lookup is free). */
  | { action: 'refreshId'; placeId: string }
  | { action: 'geocode'; address: string; near?: LatLng | null }
  | { action: 'find'; query: string; near?: LatLng | null; kind?: FindKind | null }
  | { action: 'route'; origin: LatLng; destination: LatLng; mode: LegMode; departAt?: string | null };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const latLng = (v: unknown): LatLng | null =>
  isObj(v) && typeof v.lat === 'number' && typeof v.lng === 'number' && Math.abs(v.lat) <= 90 && Math.abs(v.lng) <= 180
    ? { lat: v.lat, lng: v.lng }
    : null;
const MODES: LegMode[] = ['walk', 'transit', 'ride', 'drive', 'bike'];

/** Checks a request body; returns the request or an error message. */
export function parseRequest(body: unknown): MapsRequest | string {
  if (!isObj(body)) return 'Send a JSON object.';
  const token = str(body.sessionToken, 100);
  switch (body.action) {
    case 'autocomplete': {
      const input = str(body.input, 200);
      if (!input || !token) return 'autocomplete needs input and sessionToken.';
      return { action: 'autocomplete', input, sessionToken: token, near: latLng(body.near) };
    }
    case 'details': {
      const placeId = str(body.placeId, 300);
      if (!placeId || !/^[A-Za-z0-9_-]+$/.test(placeId) || !token) return 'details needs placeId and sessionToken.';
      return { action: 'details', placeId, sessionToken: token };
    }
    case 'hours':
    case 'photos': {
      const placeId = str(body.placeId, 300);
      if (!placeId || !/^[A-Za-z0-9_-]+$/.test(placeId)) return `${body.action} needs placeId.`;
      return { action: body.action, placeId };
    }
    case 'local': {
      const placeId = str(body.placeId, 300);
      const language = str(body.language, 10);
      if (!placeId || !/^[A-Za-z0-9_-]+$/.test(placeId) || !language || !/^[a-z]{2,3}(-[A-Z]{2})?$/.test(language)) return 'local needs placeId and language.';
      return { action: 'local', placeId, language };
    }
    case 'refreshId': {
      const placeId = str(body.placeId, 300);
      if (!placeId || !/^[A-Za-z0-9_-]+$/.test(placeId)) return 'refreshId needs placeId.';
      return { action: 'refreshId', placeId };
    }
    case 'geocode': {
      const address = str(body.address, 300);
      if (!address) return 'geocode needs an address.';
      return { action: 'geocode', address, near: latLng(body.near) };
    }
    case 'find': {
      const query = str(body.query, 300);
      if (!query) return 'find needs a query.';
      const kind = body.kind === 'airport' || body.kind === 'train_station' ? body.kind : null;
      return { action: 'find', query, near: latLng(body.near), kind };
    }
    case 'route': {
      const origin = latLng(body.origin);
      const destination = latLng(body.destination);
      const mode = MODES.includes(body.mode as LegMode) ? (body.mode as LegMode) : null;
      if (!origin || !destination || !mode) return 'route needs origin, destination and mode.';
      const departAt = typeof body.departAt === 'string' && !Number.isNaN(Date.parse(body.departAt)) ? body.departAt : null;
      return { action: 'route', origin, destination, mode, departAt };
    }
    default:
      return 'Unknown action.';
  }
}

/** A circle around a point, so suggestions and lookups prefer the trip's area. */
const bias = (near: LatLng | null | undefined) =>
  near ? { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 50000 } } : undefined;

export function autocompleteBody(r: Extract<MapsRequest, { action: 'autocomplete' }>) {
  return { input: r.input, sessionToken: r.sessionToken, ...(r.near ? { locationBias: bias(r.near) } : {}) };
}

/** Place Details: only the Essentials fields (address and location), to stay in the cheapest tier. */
export const DETAILS_FIELDS = 'id,formattedAddress,location';

/** The name and address only, in the language asked for. */
export const LOCAL_FIELDS = 'displayName,formattedAddress';

export function localUrl(r: Extract<MapsRequest, { action: 'local' }>): string {
  return `${GOOGLE.details}${encodeURIComponent(r.placeId)}?languageCode=${encodeURIComponent(r.language)}`;
}

/** Google's name and address in that language; null when it has neither. */
export function localFrom(json: unknown): { name: string | null; address: string | null } | null {
  if (!isObj(json)) return null;
  const name = isObj(json.displayName) && typeof json.displayName.text === 'string' ? json.displayName.text.trim() || null : null;
  const address = typeof json.formattedAddress === 'string' ? json.formattedAddress.trim() || null : null;
  return name || address ? { name, address } : null;
}

/** Opening hours (change N): one field, asked only for types that keep hours. */
export const HOURS_FIELDS = 'regularOpeningHours';
export const PHOTO_FIELDS = 'photos';

export type PhotoRef = { name: string; credit: string | null; creditUrl: string | null };
export type Photo = { uri: string; credit: string | null; creditUrl: string | null };

/** The first photos of a place (at most four), with the photographer Google asks apps to show. */
export function photoRefsFrom(json: unknown, max = 4): PhotoRef[] {
  const list = isObj(json) && Array.isArray(json.photos) ? json.photos : [];
  const out: PhotoRef[] = [];
  for (const p of list) {
    if (!isObj(p) || typeof p.name !== 'string' || !/^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(p.name)) continue;
    const a = Array.isArray(p.authorAttributions) && isObj(p.authorAttributions[0]) ? p.authorAttributions[0] : null;
    const credit = a && typeof a.displayName === 'string' ? a.displayName : null;
    const creditUrl = a && typeof a.uri === 'string' && a.uri.startsWith('https://') ? a.uri : null;
    out.push({ name: p.name, credit, creditUrl });
    if (out.length >= max) break;
  }
  return out;
}

/** The photo's media address: Google answers with a short-lived image link that carries no key. */
export const photoMediaUrl = (name: string) => `https://places.googleapis.com/v1/${name}/media?maxWidthPx=800&skipHttpRedirect=true`;

export function photoFrom(ref: PhotoRef, json: unknown): Photo | null {
  const uri = isObj(json) && typeof json.photoUri === 'string' && json.photoUri.startsWith('https://') ? json.photoUri : null;
  return uri ? { uri, credit: ref.credit, creditUrl: ref.creditUrl } : null;
}

/** Google's weekly hours, passed on as Google gives them (the app converts them). */
export function hoursFrom(json: unknown): unknown {
  return isObj(json) && isObj(json.regularOpeningHours) ? { periods: json.regularOpeningHours.periods ?? [] } : null;
}

/** Text Search: up to five places, so the app can ask "which one?" only when it is unclear. */
export const SEARCH_FIELDS = 'places.id,places.displayName,places.formattedAddress,places.location,places.types,places.addressComponents';

/** Long and short names of an address's parts, from either Google answer shape. */
function partsOf(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const c of list) {
    if (!isObj(c)) continue;
    for (const k of ['longText', 'shortText', 'long_name', 'short_name']) {
      const v = c[k];
      if (typeof v === 'string' && v.trim()) out.add(v.trim());
    }
  }
  return [...out].slice(0, 30);
}

export function searchBody(r: Extract<MapsRequest, { action: 'find' }>) {
  return {
    textQuery: r.query,
    pageSize: 5,
    ...(r.kind ? { includedType: r.kind, strictTypeFiltering: true } : {}),
    ...(r.near ? { locationBias: bias(r.near) } : {}),
  };
}

export function geocodeUrl(r: Extract<MapsRequest, { action: 'geocode' }>, key: string): string {
  const p = new URLSearchParams({ address: r.address, key });
  if (r.near) p.set('bounds', `${r.near.lat - 0.5},${r.near.lng - 0.5}|${r.near.lat + 0.5},${r.near.lng + 0.5}`);
  return `${GOOGLE.geocode}?${p}`;
}

const TRAVEL_MODE: Record<LegMode, string> = { walk: 'WALK', transit: 'TRANSIT', ride: 'DRIVE', drive: 'DRIVE', bike: 'BICYCLE' };
export const ROUTE_FIELDS = 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline';

export function routeBody(r: Extract<MapsRequest, { action: 'route' }>, now = new Date()) {
  const point = (p: LatLng) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
  // Google refuses departure times in the past; trips are planned ahead, so a past time is dropped.
  const depart = r.departAt && Date.parse(r.departAt) > now.getTime() + 60_000 ? r.departAt : null;
  return {
    origin: point(r.origin),
    destination: point(r.destination),
    travelMode: TRAVEL_MODE[r.mode],
    ...(depart && (r.mode === 'transit' || r.mode === 'ride' || r.mode === 'drive') ? { departureTime: depart } : {}),
  };
}

// ---- Answers -----------------------------------------------------------------------------------

export function suggestionsFrom(json: unknown): Suggestion[] {
  const list = isObj(json) && Array.isArray(json.suggestions) ? json.suggestions : [];
  const out: Suggestion[] = [];
  for (const s of list) {
    const p = isObj(s) && isObj(s.placePrediction) ? s.placePrediction : null;
    if (!p || typeof p.placeId !== 'string') continue;
    const text = isObj(p.text) && typeof p.text.text === 'string' ? p.text.text : '';
    const f = isObj(p.structuredFormat) ? p.structuredFormat : {};
    const main = isObj(f.mainText) && typeof f.mainText.text === 'string' ? f.mainText.text : text;
    const secondary = isObj(f.secondaryText) && typeof f.secondaryText.text === 'string' ? f.secondaryText.text : '';
    out.push({ placeId: p.placeId, text, main, secondary });
  }
  return out.slice(0, 5);
}

/** A chosen place is an exact pin. */
export function pinFromDetails(json: unknown): Pin | null {
  if (!isObj(json) || !isObj(json.location)) return null;
  const { latitude, longitude } = json.location as Record<string, unknown>;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  return {
    address: typeof json.formattedAddress === 'string' ? json.formattedAddress : '',
    lat: latitude,
    lng: longitude,
    pin_status: 'verified',
    ...(typeof json.id === 'string' ? { placeId: json.id } : {}),
  };
}

/** Kinds of result that are a specific place (an airport, a station, a business), not an area. */
const SPECIFIC_PLACES = ['airport', 'train_station', 'transit_station', 'bus_station', 'establishment', 'point_of_interest'];

/**
 * A looked-up address. Exact when Google matched the whole address to the building (ROOFTOP),
 * to the house number along the street (RANGE_INTERPOLATED, usually within a few doors), or
 * to a specific place such as an airport. The middle of a street or an area, or a partial
 * match, is approximate: no travel times.
 */
export function pinFromGeocode(json: unknown): Pin | null {
  if (!isObj(json) || json.status !== 'OK' || !Array.isArray(json.results) || !json.results.length) return null;
  const r = json.results[0] as Record<string, unknown>;
  const g = isObj(r.geometry) ? r.geometry : null;
  const loc = g && isObj(g.location) ? g.location : null;
  if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') return null;
  const types = Array.isArray(r.types) ? (r.types as unknown[]) : [];
  const specific = types.some((x) => typeof x === 'string' && SPECIFIC_PLACES.includes(x));
  const partial = r.partial_match === true;
  const exact = (g!.location_type === 'ROOFTOP' || g!.location_type === 'RANGE_INTERPOLATED' || specific) && !partial;
  return {
    address: typeof r.formatted_address === 'string' ? r.formatted_address : '',
    lat: loc.lat,
    lng: loc.lng,
    pin_status: exact ? 'verified' : 'approximate',
    partial,
    parts: partsOf(r.address_components),
    ...(typeof r.place_id === 'string' ? { placeId: r.place_id } : {}),
  };
}

/** Areas, not places: a town, a region or a street gives only an approximate pin. */
const AREAS = ['locality', 'administrative_area_level_1', 'administrative_area_level_2', 'administrative_area_level_3', 'country', 'postal_code', 'route', 'sublocality', 'sublocality_level_1', 'neighborhood', 'colloquial_area', 'political'];

export function foundFrom(json: unknown): Found[] {
  if (!isObj(json) || !Array.isArray(json.places)) return [];
  return json.places.flatMap((p): Found[] => {
    if (!isObj(p) || typeof p.id !== 'string' || !isObj(p.location)) return [];
    const { latitude, longitude } = p.location;
    if (typeof latitude !== 'number' || typeof longitude !== 'number') return [];
    const types = Array.isArray(p.types) ? (p.types as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    const area = types.length > 0 && types.every((x) => AREAS.includes(x));
    const name = isObj(p.displayName) && typeof p.displayName.text === 'string' ? p.displayName.text : '';
    const address = typeof p.formattedAddress === 'string' ? p.formattedAddress : name;
    return [{ placeId: p.id, name, address, lat: latitude, lng: longitude, pin_status: area ? 'approximate' : 'verified', parts: [name, ...partsOf(p.addressComponents)].filter(Boolean) }];
  });
}

export function legFrom(json: unknown, mode: LegMode): Leg | null {
  const route = isObj(json) && Array.isArray(json.routes) && isObj(json.routes[0]) ? json.routes[0] : null;
  if (!route || typeof route.duration !== 'string') return null;
  const seconds = Number(route.duration.replace(/s$/, ''));
  if (!Number.isFinite(seconds)) return null;
  const polyline = isObj(route.polyline) && typeof route.polyline.encodedPolyline === 'string' ? route.polyline.encodedPolyline : null;
  return { mode, minutes: Math.max(1, Math.round(seconds / 60)), meters: typeof route.distanceMeters === 'number' ? route.distanceMeters : 0, polyline };
}

/** Browser origins allowed to call the function. */
export const ALLOWED_ORIGINS = ['https://jdstrapp.github.io', 'http://localhost:8081'];

export function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

/** Place Details with only the ID: Google's free "IDs only" lookup, to refresh an old place ID. */
export const ID_FIELDS = 'id';

/** The place's current ID; null when Google no longer knows it (closed or merged). */
export function refreshedIdFrom(json: unknown): string | null {
  return isObj(json) && typeof json.id === 'string' && /^[A-Za-z0-9_-]+$/.test(json.id) ? json.id : null;
}
