// When an entry starts, at the place: a journey's departure, else the entry's own time.
import type { Entry } from '@/data/models';
import { utcToLocal } from './time';

export type WhenEntry = { at: string; date: string; time: string; zone: string };

export const isPlannedStage = (e: Pick<Entry, 'stage'>) => e.stage === 'planned' || e.stage === 'done';

export function localWhen(e: Pick<Entry, 'transport' | 'start_at' | 'start_time_zone'>): WhenEntry | null {
  const at = e.transport?.departure_at ?? e.start_at;
  const zone = e.transport?.departure_at ? e.transport.departure_time_zone : e.start_time_zone;
  // One spelling of an instant, so they compare as text.
  return at && zone ? { at: new Date(at).toISOString(), ...utcToLocal(at, zone), zone } : null;
}

/** Minutes kept in hand before a start time: airports need more. */
export function bufferMinutes(e: Pick<Entry, 'transport'>): number {
  const mode = e.transport?.transport_mode;
  if (mode === 'flight') return 120;
  if (mode === 'train' || mode === 'ferry' || mode === 'bus') return 20;
  return 5;
}
