// Photos for the entry details (change request 55): Wikimedia Commons first, then Google's photos
// when Settings allows them (on Wi-Fi only, unless changed). Fetched while online and kept for a day
// in memory; not in the offline copy, so it stays small. A failed lookup just shows no photos.
import * as Network from 'expo-network';
import { useQuery } from '@tanstack/react-query';

import { placePhotos } from '@/data/maps';
import type { Entry } from '@/data/models';
import { mapTarget } from '@/features/entries/facts';
import { articlePhotosUrl, commonsNearbyUrl, googlePhotos, matchingArticle, nearbyPhotosFit, WIKI_HEADERS, wikiNearbyUrl, wikiPhotosFrom, type EntryPhoto } from './photos';
import type { TravelSettings } from './settings';

const getJson = async (url: string): Promise<unknown> => {
  const res = await fetch(url, { headers: WIKI_HEADERS });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};

async function wikimedia(e: Entry, lat: number, lng: number): Promise<EntryPhoto[]> {
  const title = matchingArticle(await getJson(wikiNearbyUrl(lat, lng)), e);
  if (title) {
    const photos = wikiPhotosFrom(await getJson(articlePhotosUrl(title)));
    if (photos.length) return photos;
  }
  return nearbyPhotosFit(e) ? wikiPhotosFrom(await getJson(commonsNearbyUrl(lat, lng))) : [];
}

async function google(placeId: string | null, setting: TravelSettings['googlePhotos']): Promise<EntryPhoto[]> {
  if (!placeId || setting === 'off') return [];
  if (setting === 'wifi') {
    const net = await Network.getNetworkStateAsync().catch(() => null);
    if (net?.type !== Network.NetworkStateType.WIFI) return [];
  }
  return googlePhotos(await placePhotos(placeId));
}

export function usePhotos(e: Entry, setting: TravelSettings['googlePhotos']) {
  const pin = e.latitude != null && e.longitude != null && e.pin_status !== 'missing' ? { lat: e.latitude, lng: e.longitude } : null;
  const placeId = mapTarget(e).placeId ?? null;
  return useQuery({
    queryKey: ['photos', e.id, setting],
    enabled: !!pin || !!placeId,
    staleTime: 24 * 60 * 60_000,
    retry: false,
    queryFn: async (): Promise<EntryPhoto[]> => {
      const [wiki, goo] = await Promise.all([pin ? wikimedia(e, pin.lat, pin.lng).catch(() => []) : [], google(placeId, setting).catch(() => [])]);
      return [...wiki, ...goo].slice(0, 8);
    },
  });
}
