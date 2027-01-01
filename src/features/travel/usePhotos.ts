// Photos for the entry details (change request 55). Wikimedia Commons photos are kept in the offline
// copy (their list) and on the phone's disk (the images), and on Wi-Fi the whole trip's are fetched
// in the background (owner, Dec 19, 2026). Google's photos are online only, when Settings allows
// them (on Wi-Fi unless changed); Google's terms do not allow keeping them. A failed lookup just
// shows no photos.
import * as Network from 'expo-network';
import { Image } from 'expo-image';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import type { Entry } from '@/data/models';
import { mapTarget } from '@/features/entries/facts';
import { googlePlacePhotos, photosNear, photosOfPlace, pinOf, wikimediaPhotos, type PlaceAsked } from './photoLookup';
import type { EntryPhoto } from './photos';
import type { TravelSettings } from './settings';

async function wikimedia(e: Entry): Promise<EntryPhoto[]> {
  const photos = await wikimediaPhotos(e);
  // The images go on the phone's disk, so they show offline.
  if (photos.length)
    await Image.prefetch(
      photos.map((p) => p.uri),
      'disk',
    ).catch(() => false);
  return photos;
}

const onWifi = async () => (await Network.getNetworkStateAsync().catch(() => null))?.type === Network.NetworkStateType.WIFI;

async function google(placeId: string | null, setting: TravelSettings['googlePhotos']): Promise<EntryPhoto[]> {
  if (!placeId || setting === 'off') return [];
  if (setting === 'wifi' && !(await onWifi())) return [];
  return googlePlacePhotos(placeId);
}

/** Kept in the offline copy (offline.ts): the list of an entry's Wikimedia photos. */
const wikiKey = (id: string) => ['wikiphotos', id] as const;
const WIKI_STALE = 30 * 24 * 60 * 60_000;
const wikiQuery = (e: Entry) => ({ queryKey: wikiKey(e.id), queryFn: () => wikimedia(e), staleTime: WIKI_STALE, retry: false });

export function usePhotos(e: Entry, setting: TravelSettings['googlePhotos']): EntryPhoto[] {
  const placeId = mapTarget(e).placeId ?? null;
  const wiki = useQuery({ ...wikiQuery(e), enabled: !!pinOf(e) });
  const goo = useQuery({
    queryKey: ['gphotos', e.id, setting],
    enabled: !!placeId && setting !== 'off',
    staleTime: 24 * 60 * 60_000,
    retry: false,
    queryFn: () => google(placeId, setting).catch(() => []),
  });
  return [...(wiki.data ?? []), ...(goo.data ?? [])].slice(0, 8);
}

/** Only the free photos of an entry (the journal lists many entries; Google's are billed one by one). */
export function useWikiPhotos(e: Entry | null): EntryPhoto[] {
  const q = useQuery({ queryKey: wikiKey(e?.id ?? ''), queryFn: () => wikimedia(e!), staleTime: WIKI_STALE, retry: false, enabled: !!e && !!pinOf(e) });
  return e ? (q.data ?? []) : [];
}

/** Photos of a place that is not an entry: one Claude named, or null for none. */
export function usePlacePhotos(q: PlaceAsked | null): EntryPhoto[] {
  const r = useQuery({
    queryKey: ['placephotos', q?.name ?? '', q?.at ? `${q.at.lat.toFixed(3)},${q.at.lng.toFixed(3)}` : ''],
    queryFn: () => photosOfPlace(q!),
    enabled: !!q,
    staleTime: WIKI_STALE,
    retry: false,
  });
  return q ? (r.data ?? []) : [];
}

/** At a dropped pin: photos of its landmark, else ones taken around it (near: true). */
export function usePinPhotos(at: { lat: number; lng: number }, name: string | null, ready: boolean): { photos: EntryPhoto[]; near: boolean } {
  const r = useQuery({
    queryKey: ['pinphotos', at.lat, at.lng, name ?? ''],
    enabled: ready,
    staleTime: WIKI_STALE,
    retry: false,
    queryFn: async () => {
      const own = name ? await photosOfPlace({ name, at }).catch(() => []) : [];
      return own.length ? { photos: own, near: false } : { photos: await photosNear(at), near: true };
    },
  });
  return r.data ?? { photos: [], near: false };
}

/** On Wi-Fi, fetch the Wikimedia photos of every entry of the trip in the background, two at a time. */
async function fetchAll(client: QueryClient, entries: Entry[], stop: () => boolean) {
  if (!(await onWifi())) return;
  const todo = entries.filter((e) => !e.archived_at && !e.parent_entry_id && pinOf(e) && client.getQueryData(wikiKey(e.id)) === undefined);
  const next = async (): Promise<void> => {
    const e = todo.shift();
    if (!e || stop()) return;
    await client.prefetchQuery(wikiQuery(e));
    return next();
  };
  await Promise.all([next(), next()]);
}

export function useTripPhotosOffline(entries: Entry[] | undefined) {
  const client = useQueryClient();
  const ids = (entries ?? []).map((e) => e.id).join(',');
  useEffect(() => {
    if (!entries?.length) return;
    let gone = false;
    void fetchAll(client, entries, () => gone);
    return () => {
      gone = true;
    };
    // Once per set of entries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, ids]);
}
