// The star responds at once (change request 65). The tap changes the star and the list order straight
// away (the cached entry's stage), and the save waits until taps stop for half a second, so several
// quick taps send one save, the last tap wins and nothing is blocked while saving. A failed save puts
// the star back and says so.
import { useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { Alert } from 'react-native';

import { keys, useSaveEntry } from '@/data/hooks';
import type { Entry } from '@/data/models';
import type { DraftContext } from '@/features/entries/draft';

import { starPayload } from './edits';

type Stage = Entry['stage'];

const WAIT_MS = 500;

export function useQuickStar(tripId: string, context: () => DraftContext, offline: boolean) {
  const qc = useQueryClient();
  const save = useSaveEntry();
  const pending = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; original: Stage }>());
  const setStage = (id: string, stage: Stage) => qc.setQueryData<Entry[]>(keys.entries(tripId), (list) => list?.map((x) => (x.id === id ? { ...x, stage } : x)));

  return (e: Entry) => {
    if (offline) return Alert.alert('No connection', 'Changes need a connection. Try again when you are online.');
    const r = starPayload(e, context());
    if (!r.ok) return Alert.alert('Could not save', Object.values(r.errors).join('\n'));
    const stage = r.payload.stage as Stage;
    const was = pending.current.get(e.id);
    if (was) clearTimeout(was.timer);
    const original = was?.original ?? e.stage;
    setStage(e.id, stage);
    const timer = setTimeout(() => {
      pending.current.delete(e.id);
      if (stage === original) return;
      save.mutate(r.payload, {
        onError: (err) => {
          setStage(e.id, original);
          Alert.alert('Star not saved', err.message);
        },
      });
    }, WAIT_MS);
    pending.current.set(e.id, { timer, original });
  };
}
