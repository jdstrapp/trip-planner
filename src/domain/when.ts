// When an entry starts, at the place: a journey's departure, else the entry's own time.
import type { Entry } from '@/data/models';
import { getTimezone } from 'countries-and-timezones';

import { utcToLocal } from './time';

export type WhenEntry = { at: string; date: string; time: string; zone: string };

export const isPlannedStage = (e: Pick<Entry, 'stage'>) => e.stage === 'planned' || e.stage === 'done';

export function localWhen(e: Pick<Entry, 'transport' | 'start_at' | 'start_time_zone'>): WhenEntry | null {
  const at = e.transport?.departure_at ?? e.start_at;
  const zone = e.transport?.departure_at ? e.transport.departure_time_zone : e.start_time_zone;
  // One spelling of an instant, so they compare as text.
  return at && zone ? { at: new Date(at).toISOString(), ...utcToLocal(at, zone), zone } : null;
}

/** Minutes to be at the airport before this flight, when the owner changed it (change request 110). */
export const AIRPORT_KEY = 'airport_minutes';

/** The country a time zone belongs to; null for an offset such as +07:00. */
const zoneCountry = (zone: string | null | undefined) => (zone ? (getTimezone(zone)?.countries[0] ?? null) : null);

/** Minutes kept in hand before a start time: airports need more, 3 hours for a flight to another country, 2 within one. */
export function bufferMinutes(e: Pick<Entry, 'transport'> & { custom_metadata?: Record<string, unknown> | null }): number {
  const mode = e.transport?.transport_mode;
  if (mode === 'flight') {
    const own = e.custom_metadata?.[AIRPORT_KEY];
    if (typeof own === 'number' && own >= 0) return own;
    // Not known (no arrival, say): more time, not less.
    const from = zoneCountry(e.transport!.departure_time_zone);
    return from && from === zoneCountry(e.transport!.arrival_time_zone) ? 120 : 180;
  }
  if (mode === 'train' || mode === 'ferry' || mode === 'bus') return 20;
  return 5;
}
