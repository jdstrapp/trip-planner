// Calls to the maps server function (supabase/functions/maps). The private Google key stays on
// the server; the browser only sends the owner's session. Types mirror the function's logic.ts.
import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase/client';

export type LatLng = { lat: number; lng: number };
export type PinStatus = 'verified' | 'approximate' | 'missing';
export type Pin = { address: string; lat: number; lng: number; pin_status: PinStatus };
export type Suggestion = { placeId: string; text: string; main: string; secondary: string };
export type LegMode = 'walk' | 'transit' | 'ride' | 'drive';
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

export const pinForAddress = (address: string, near?: LatLng | null) =>
  callMaps<{ pin: Pin | null }>({ action: 'geocode', address, near: near ?? null }).then((r) => r.pin);

export const travelLeg = (origin: LatLng, destination: LatLng, mode: LegMode, departAt?: string | null) =>
  callMaps<{ leg: Leg | null }>({ action: 'route', origin, destination, mode, departAt: departAt ?? null }).then((r) => r.leg);
