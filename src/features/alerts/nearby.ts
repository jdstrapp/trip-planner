// Nearby alerts are iPhone only (V3.3 part 3c); the website has none.
import type { Entry, Trip } from '@/data/models';

export type NearbyState = 'on' | 'off' | 'denied' | 'unavailable';

export async function nearbyState(): Promise<NearbyState> {
  return 'unavailable';
}
export async function enableNearby(): Promise<NearbyState> {
  return 'unavailable';
}
export async function disableNearby(): Promise<void> {}
export async function syncNearby(_trip: Trip, _entries: Entry[]): Promise<void> {}
export async function handleNearbyAction(_action: string, _data: { trip_id?: string; entry_id?: string }, _open: (tripId: string, entryId: string, go?: boolean) => void): Promise<void> {}
