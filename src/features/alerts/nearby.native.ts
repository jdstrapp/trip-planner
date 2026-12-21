// Nearby alerts on the iPhone (V3.3 part 3c, doc 14 §9). iOS region monitoring (geofences)
// works with the app closed: the phone watches the nearest entries on the running trip's list,
// plus one wider area around you; leaving that area works the list out again. Arriving near an
// entry that is open now sends a local notification, at most once per entry per day.
// Location never leaves the phone: the places, the day's memory and the setting are kept on it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

import type { Entry, Trip } from '@/data/models';
import { supabase } from '@/data/supabase/client';
import { addDays, wallClock } from '@/domain/briefing';
import { forget, markSent, memoryFor, MOVE_ID, nearbyAlert, nearbyPlaces, pauseToday, pickRegions, tripRunning, type NearbyMemory, type NearbyPlace } from '@/domain/nearby';
import { markAiFilled } from '@/domain/review';

export type NearbyState = 'on' | 'off' | 'denied' | 'unavailable';

const TASK = 'trip-planner.nearby';
const PLACES = 'trip-planner.nearby.places.v1';
const MEMORY = 'trip-planner.nearby.memory.v1';
const SETTING = 'trip-planner.nearby.on';
const CATEGORY = 'nearby';

type Saved = { tripId: string; endDate: string; places: NearbyPlace[] };

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const localNow = () => wallClock(new Date(), zone());

async function read<T>(key: string): Promise<T | null> {
  const raw = await AsyncStorage.getItem(key);
  return raw ? (JSON.parse(raw) as T) : null;
}
const write = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value));

async function stopWatching(): Promise<void> {
  if (await Location.hasStartedGeofencingAsync(TASK).catch(() => false)) await Location.stopGeofencingAsync(TASK);
}

/** Works out the areas from where you are and hands them to iOS. */
async function watchFrom(saved: Saved, here: { lat: number; lng: number }): Promise<void> {
  const { date } = localNow();
  if (date > saved.endDate) {
    await stopWatching();
    return;
  }
  const regions = pickRegions(saved.places, here);
  if (!regions.length) await stopWatching();
  else await Location.startGeofencingAsync(TASK, regions);
}

async function here(): Promise<{ lat: number; lng: number } | null> {
  const p = (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 })) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null));
  return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : null;
}

type GeofenceData = { eventType: Location.GeofencingEventType; region: Location.LocationRegion };

// Runs in the background, even with the app closed. Defined when the app's code loads.
TaskManager.defineTask<GeofenceData>(TASK, async ({ data, error }) => {
  if (error || !data) return;
  const saved = await read<Saved>(PLACES);
  if (!saved) return;
  const { eventType, region } = data;
  if (region.identifier === MOVE_ID) {
    if (eventType !== Location.GeofencingEventType.Exit) return;
    const pos = await here();
    if (pos) await watchFrom(saved, pos);
    return;
  }
  if (eventType !== Location.GeofencingEventType.Enter) return;
  const place = saved.places.find((p) => p.id === region.identifier);
  if (!place) return;
  const { date, time } = localNow();
  const memory = memoryFor(await read<NearbyMemory>(MEMORY), date);
  const alert = nearbyAlert(place, memory, date, time);
  if (!alert) return;
  await write(MEMORY, markSent(memory, place.id));
  await Notifications.scheduleNotificationAsync({
    content: { ...alert, categoryIdentifier: CATEGORY, data: { type: 'nearby', trip_id: saved.tripId, entry_id: place.id } },
    trigger: null,
  });
});

// The four buttons on a nearby alert (long-press the notification). Each opens the app, which
// carries the button out (iOS does not run the app's code for a button tap otherwise).
void Notifications.setNotificationCategoryAsync(CATEGORY, [
  { identifier: 'directions', buttonTitle: 'Directions', options: { opensAppToForeground: true } },
  { identifier: 'remind', buttonTitle: 'Remind me next time', options: { opensAppToForeground: true } },
  { identifier: 'been', buttonTitle: 'Been there', options: { opensAppToForeground: true } },
  { identifier: 'pause', buttonTitle: 'Pause alerts today', options: { opensAppToForeground: true } },
]).catch(() => undefined);

export async function nearbyState(): Promise<NearbyState> {
  if (!(await Location.isBackgroundLocationAvailableAsync().catch(() => false))) return 'unavailable';
  const bg = await Location.getBackgroundPermissionsAsync();
  if (!bg.granted) return bg.canAskAgain ? 'off' : 'denied';
  return (await AsyncStorage.getItem(SETTING)) === 'on' ? 'on' : 'off';
}

/** Asks for location "Always" (iOS asks While using first, then Always) and turns alerts on. */
export async function enableNearby(): Promise<NearbyState> {
  if (!(await Location.isBackgroundLocationAvailableAsync().catch(() => false))) return 'unavailable';
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) return fg.canAskAgain ? 'off' : 'denied';
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (!bg.granted) return bg.canAskAgain ? 'off' : 'denied';
  await AsyncStorage.setItem(SETTING, 'on');
  const saved = await read<Saved>(PLACES);
  const pos = saved ? await here() : null;
  if (saved && pos) await watchFrom(saved, pos);
  return 'on';
}

export async function disableNearby(): Promise<void> {
  await AsyncStorage.setItem(SETTING, 'off');
  await stopWatching();
}

/**
 * Called when a trip's data loads on the phone: a running trip's places are saved on the phone
 * and watched; when no trip is running, watching stops.
 */
export async function syncNearby(trip: Trip, entries: Entry[]): Promise<void> {
  if ((await AsyncStorage.getItem(SETTING)) !== 'on') return;
  const { date } = localNow();
  const saved = await read<Saved>(PLACES);
  if (!tripRunning(trip, date)) {
    // Only the trip being watched stops it; looking at another trip changes nothing.
    if (saved?.tripId === trip.id || (saved && date > saved.endDate)) {
      await AsyncStorage.removeItem(PLACES);
      await stopWatching();
    }
    return;
  }
  const next: Saved = { tripId: trip.id, endDate: trip.exact_end_date ?? addDays(date, 1), places: nearbyPlaces(entries) };
  const same = saved && JSON.stringify(saved) === JSON.stringify(next) && (await Location.hasStartedGeofencingAsync(TASK).catch(() => false));
  await write(PLACES, next);
  if (same) return;
  const pos = await here();
  if (pos) await watchFrom(next, pos);
}

/** Been there: marks the entry Done, flagged To check so the owner confirms it. */
async function markDone(entryId: string): Promise<void> {
  const { data } = await supabase.from('entries').select('ai_fields').eq('id', entryId).maybeSingle();
  const ai = markAiFilled((data?.ai_fields as Record<string, string> | undefined) ?? {}, ['stage']);
  await supabase.from('entries').update({ stage: 'done', ai_fields: ai }).eq('id', entryId);
}

export async function handleNearbyAction(action: string, data: { trip_id?: string; entry_id?: string }, open: (tripId: string, entryId: string, go?: boolean) => void): Promise<void> {
  const { trip_id: tripId, entry_id: entryId } = data;
  if (!tripId || !entryId) return;
  const { date } = localNow();
  const memory = memoryFor(await read<NearbyMemory>(MEMORY), date);
  if (action === 'remind') await write(MEMORY, forget(memory, entryId));
  else if (action === 'pause') await write(MEMORY, pauseToday(memory));
  else if (action === 'been') await markDone(entryId).catch(() => undefined);
  // Directions opens the entry's Get me there; a plain tap, Been there and Remind open the entry.
  if (action !== 'pause') open(tripId, entryId, action === 'directions');
}
