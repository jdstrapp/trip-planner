// Clears "More than 50 km from this place" where it no longer holds (change request 93): the
// address had matched in every other way, so the pin counts as exact again. No Google call, and
// only the warning and the pin's status change. Used on the website and the iPhone.
import { useQueryClient } from '@tanstack/react-query';

import { keys } from '@/data/hooks';
import type { Entry, Place, TripDay } from '@/data/models';
import { clearFarFlag } from '@/data/repository';
import { AutoLookup } from './AutoLookup';
import { falseFar } from './findAll';

export function FarRecheck({ tripId, entries, days, places }: { tripId: string; entries: Entry[]; days: TripDay[]; places: Place[] }) {
  const qc = useQueryClient();
  const clear = async (e: Entry) => {
    await clearFarFlag(e);
    await qc.invalidateQueries({ queryKey: keys.entries(tripId) });
  };
  return <AutoLookup entries={entries} needs={(e) => falseFar(e, entries, days, places)} run={clear} />;
}
