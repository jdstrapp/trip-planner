// Calls to the maps server function (supabase/functions/maps). The private Google key stays on
// the server; the browser only sends the owner's session. Types mirror the function's logic.ts.
import { FunctionsHttpError } from '@supabase/supabase-js';

import { fromGoogle } from '@/domain/hours';
import { supabase } from './supabase/client';

export type LatLng = { lat: number; lng: number };
export type PinStatus = 'verified' | 'approximate' | 'missing';
export type Pin = { address: string; lat: number; lng: number; pin_status: PinStatus; partial?: boolean; parts?: string[]; placeId?: string };
export type Suggestion = { placeId: string; text: string; main: string; secondary: string };
/** A place found by a text search: a pin plus the place's own name. */
export type Found = Pin & { placeId: string; name: string };
export type FindKind = 'airport' | 'train_station';
/** bike: the iPhone's Bike button only (change request 54). */
export type LegMode = 'walk' | 'transit' | 'ride' | 'drive' | 'bike';
export type Leg = { mode: LegMode; minutes: number; meters: number; polyline: string | null };

async function callMaps<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('maps', { body });
  if (error) {
    let message = 'The map service did not answer. Try again.';
    if (error instanceof FunctionsHttpError) {
      const b = (await error.context.json().catch(() => null)) as { error?: string } | null;
      if (b?.error) message = b.error;
    }
    throw new Error(message);
  }
  return data as T;
}

/** One id per typing session, so Google bills the suggestions and the chosen place together. */
export function newSessionToken(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export const suggestPlaces = (input: string, sessionToken: string, near?: LatLng | null) =>
  callMaps<{ suggestions: Suggestion[] }>({ action: 'autocomplete', input, sessionToken, near: near ?? null }).then((r) => r.suggestions);

export const pinForPlace = (placeId: string, sessionToken: string) =>
  callMaps<{ pin: Pin | null }>({ action: 'details', placeId, sessionToken }).then((r) => r.pin);

/** Up to four of Google's photos of a place, with the photographer to credit (change request 55). */
export type PlacePhoto = { uri: string; credit: string | null; creditUrl: string | null };
export const placePhotos = (placeId: string) => callMaps<{ photos: PlacePhoto[] }>({ action: 'photos', placeId }).then((r) => r.photos);

export const pinForAddress = (address: string, near?: LatLng | null) =>
  callMaps<{ pin: Pin | null }>({ action: 'geocode', address, near: near ?? null }).then((r) => r.pin);

/** A place's weekly opening hours from Google (change N); null when Google has none. */
export const hoursForPlace = (placeId: string) =>
  callMaps<{ hours: unknown }>({ action: 'hours', placeId }).then((r) => fromGoogle(r.hours));

/** A place's name and address in a local language, e.g. 'vi' or 'zh-TW'; null when Google has none. */
export const localForPlace = (placeId: string, language: string) =>
  callMaps<{ local: { name: string | null; address: string | null } | null }>({ action: 'local', placeId, language }).then((r) => r.local);

/** A place ID checked again (Phase 7): its current ID, or null when Google no longer knows it. */
export const refreshPlaceId = (placeId: string) => callMaps<{ id: string | null }>({ action: 'refreshId', placeId }).then((r) => r.id);

/** Up to five places for a text (an address, a name, "TPE airport"), best first. */
export const findPlaces = (query: string, near?: LatLng | null, kind?: FindKind | null) =>
  callMaps<{ places: Found[] }>({ action: 'find', query, near: near ?? null, kind: kind ?? null }).then((r) => r.places);

// Travel times are kept in this browser for 30 days, so opening a day again costs nothing.
const LEG_CACHE_DAYS = 30;
const legKey = (o: LatLng, d: LatLng, mode: LegMode) => `trip-leg:${mode}:${o.lat.toFixed(5)},${o.lng.toFixed(5)}>${d.lat.toFixed(5)},${d.lng.toFixed(5)}`;

function cachedLeg(key: string): { leg: Leg | null } | undefined {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (!raw) return undefined;
    const v = JSON.parse(raw) as { at: number; leg: Leg | null };
    if (Date.now() - v.at > LEG_CACHE_DAYS * 86_400_000) return undefined;
    return { leg: v.leg };
  } catch {
    return undefined;
  }
}

export async function travelLeg(origin: LatLng, destination: LatLng, mode: LegMode): Promise<Leg | null> {
  const key = legKey(origin, destination, mode);
  const hit = cachedLeg(key);
  if (hit) return hit.leg;
  const { leg } = await callMaps<{ leg: Leg | null }>({ action: 'route', origin, destination, mode });
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), leg }));
  } catch {
    // Storage full or blocked: the time is simply asked again next time.
  }
  return leg;
}

/**
 * A place found by name (an airport, a station, a town), kept in this browser for 30 days so a
 * day page does not look up the same airport again.
 */
export async function pinForText(query: string, near?: LatLng | null, kind?: FindKind | null): Promise<Pin | null> {
  const key = `trip-pin:v2:${kind ?? ''}:${query.toLowerCase()}`;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (raw) {
      const v = JSON.parse(raw) as { at: number; pin: Pin | null };
      if (Date.now() - v.at < LEG_CACHE_DAYS * 86_400_000) return v.pin;
    }
  } catch {
    // Unreadable entry: look it up again.
  }
  const pin: Pin | null = (await findPlaces(query, near, kind))[0] ?? null;
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), pin }));
  } catch {
    // Storage full or blocked.
  }
  return pin;
}

/** Forget saved travel times and looked-up places (on sign-out, with the rest of the private data). */
export function clearSavedLegs(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith('trip-leg:') || k?.startsWith('trip-pin:')) localStorage.removeItem(k);
    }
  } catch {
    // Storage blocked: nothing was saved.
  }
}
