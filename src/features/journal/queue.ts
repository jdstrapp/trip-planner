// Moments saved on the phone and waiting to be sent (V3.4): saving never needs a connection.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { keys } from '@/data/hooks';
import { deleteMoment, journalApi, journalKey } from '@/data/journal';
import { supabase } from '@/data/supabase/client';
import { sendMoment, type Queued } from '@/domain/journal';
import { logError } from '@/lib/errorLog';

const STORE = 'trip-planner.journal.v1';
const KEY = ['journal-waiting'] as const;

const read = async (): Promise<Queued[]> => {
  const raw = await AsyncStorage.getItem(STORE);
  return raw ? (JSON.parse(raw) as Queued[]) : [];
};

// One change at a time, so a save during sending is never lost.
let turn: Promise<unknown> = Promise.resolve();
function change(qc: QueryClient, f: (list: Queued[]) => Queued[]): Promise<void> {
  const next = turn.then(async () => {
    const list = f(await read());
    await AsyncStorage.setItem(STORE, JSON.stringify(list));
    qc.setQueryData(KEY, list);
  });
  turn = next.catch(() => undefined);
  return next;
}

export function useWaiting(): Queued[] {
  return useQuery({ queryKey: KEY, queryFn: read, staleTime: Infinity }).data ?? [];
}

const put = (qc: QueryClient, q: Queued) => change(qc, (list) => [...list.filter((x) => x.moment.id !== q.moment.id), q]);
const drop = (qc: QueryClient, id: string) => change(qc, (list) => list.filter((x) => x.moment.id !== id));

let sending = false;
let again = false;
/** Sends what is waiting; what fails stays for the next time. Returns how many were sent. */
export async function sendWaiting(qc: QueryClient): Promise<number> {
  if (sending) {
    again = true;
    return 0;
  }
  sending = true;
  let sent = 0;
  try {
    const { data } = await supabase.auth.getSession();
    const owner = data.session?.user.id;
    if (!owner) return 0;
    do {
      again = false;
      for (const q of (await read()).filter((x) => x.owner_id === owner)) {
        try {
          let last = q;
          await sendMoment(q, journalApi, (step) => put(qc, (last = step)));
          // Edited while it was being sent: the newer version stays and goes next.
          const done = JSON.stringify(last.moment);
          await change(qc, (list) => list.filter((x) => x.moment.id !== q.moment.id || JSON.stringify(x.moment) !== done));
          sent++;
          for (const key of [journalKey(q.moment.trip_id), keys.entries(q.moment.trip_id), keys.trip(q.moment.trip_id)]) void qc.invalidateQueries({ queryKey: key });
        } catch (e) {
          logError(e);
        }
      }
    } while (again);
  } finally {
    sending = false;
  }
  return sent;
}

/** Keeps a moment on the phone, then sends it if there is a connection. */
export async function addMoment(qc: QueryClient, q: Omit<Queued, 'owner_id'>): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const owner = data.session?.user.id;
  if (!owner) throw new Error('Sign in first.');
  await put(qc, { ...q, owner_id: owner });
  void sendWaiting(qc);
}

/** Removes a moment: one still waiting just goes; one already sent is deleted (needs a connection). */
export async function removeMoment(qc: QueryClient, id: string, tripId: string): Promise<void> {
  // Deleted on the server as well when it is waiting: it may have been sent once before an edit.
  const waiting = (await read()).some((q) => q.moment.id === id);
  await deleteMoment(id).catch((e) => {
    if (!waiting) throw e;
  });
  await drop(qc, id);
  void qc.invalidateQueries({ queryKey: journalKey(tripId) });
}

/** Sends when the trip opens and each time the app comes back to the front. */
export function useSendWaiting(): void {
  const qc = useQueryClient();
  useEffect(() => {
    void sendWaiting(qc);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void sendWaiting(qc);
    });
    return () => sub.remove();
  }, [qc]);
}
