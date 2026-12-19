// iPhone settings (V3.2, Menu > Settings), kept on the phone only.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import type { TravelChoice } from './travel';

export type DirectionsApp = 'google' | 'apple' | 'waze';
export type Units = 'km' | 'mi';
/** view: the last of Map or Itinerary shown (change request 24). */
export type TravelSettings = {
  directionsApp: DirectionsApp;
  units: Units;
  view: 'map' | 'itinerary';
  /** The way of getting there chosen last: the list's Directions button goes straight to it (change request 41). */
  lastMode: TravelChoice | null;
  /** Google's place photos on the entry details (change request 55): only on Wi-Fi (default), always, or never. */
  googlePhotos: 'wifi' | 'always' | 'off';
};

export const DEFAULT_SETTINGS: TravelSettings = {
  directionsApp: 'google',
  units: 'km',
  view: 'map',
  lastMode: null,
  googlePhotos: 'wifi',
};
export const APP_NAMES: Record<DirectionsApp, string> = {
  google: 'Google Maps',
  apple: 'Apple Maps',
  waze: 'Waze',
};

const STORE = 'trip-planner.settings.v1';
const KEY = ['travel-settings'] as const;

export function useTravelSettings(): [TravelSettings, (patch: Partial<TravelSettings>) => void] {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: KEY,
    staleTime: Infinity,
    queryFn: async (): Promise<TravelSettings> => {
      const raw = await AsyncStorage.getItem(STORE).catch(() => null);
      return {
        ...DEFAULT_SETTINGS,
        ...(raw ? (JSON.parse(raw) as Partial<TravelSettings>) : {}),
      };
    },
  });
  const settings = q.data ?? DEFAULT_SETTINGS;
  const update = (patch: Partial<TravelSettings>) => {
    const next = { ...settings, ...patch };
    qc.setQueryData(KEY, next);
    void AsyncStorage.setItem(STORE, JSON.stringify(next)).catch(() => undefined);
  };
  return [settings, update];
}
