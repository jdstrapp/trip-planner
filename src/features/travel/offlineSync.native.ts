// Keeps the iPhone's offline copy (V3.2): each time a trip loads, its data is saved on the phone;
// when the app opens, the copy is put on screen at once and replaced by live data when the phone
// is online. Owner data only, and Google's data for under 30 days (offline.ts).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import type { QueryClient } from '@tanstack/react-query';

import { keptOffline, makeCopy, restoreCopy, type OfflineCopy } from './offline';

const STORE = 'trip-planner.offline.v1';
let saved: string | null = null;

export function startOfflineCopy(client: QueryClient): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let gone = false;

  void AsyncStorage.getItem(STORE)
    .then((raw) => {
      if (!raw || gone) return;
      const copy = JSON.parse(raw) as OfflineCopy;
      saved = copy.savedAt;
      const { queries } = restoreCopy(copy, new Date());
      for (const q of queries) {
        // Live data already on screen wins; the copy counts as old so it reloads when online.
        if (client.getQueryData(q.key) === undefined)
          client.setQueryData(q.key, q.data, {
            updatedAt: new Date(copy.savedAt).getTime(),
          });
      }
    })
    .catch(() => undefined);

  const save = () => {
    const queries = client
      .getQueryCache()
      .findAll()
      .filter((q) => keptOffline(q.queryKey) && q.state.status === 'success')
      .map((q) => ({ key: q.queryKey, data: q.state.data }));
    const copy = makeCopy(queries, new Date());
    if (!copy.queries.length) return;
    saved = copy.savedAt;
    void AsyncStorage.setItem(STORE, JSON.stringify(copy)).catch(() => undefined);
  };

  const unsubscribe = client.getQueryCache().subscribe((event) => {
    // Only a fresh load from Supabase refreshes the copy (not the copy being put back).
    if (event.type !== 'updated' || event.action.type !== 'success' || event.action.manual || !keptOffline(event.query.queryKey)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, 1500);
  });

  return () => {
    gone = true;
    if (timer) clearTimeout(timer);
    unsubscribe();
  };
}

/** Signing out removes the copy from the phone. */
export async function clearOfflineCopy(): Promise<void> {
  saved = null;
  await AsyncStorage.removeItem(STORE).catch(() => undefined);
  await Image.clearDiskCache().catch(() => false);
}

export async function offlineSavedAt(): Promise<string | null> {
  if (saved) return saved;
  const raw = await AsyncStorage.getItem(STORE).catch(() => null);
  return raw ? (JSON.parse(raw) as OfflineCopy).savedAt : null;
}
