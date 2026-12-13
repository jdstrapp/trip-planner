// Where a map looks when it has no pins of its own (Phase 5). Pins come from saved entry pins;
// nothing here is looked up again.
import { useMemo } from 'react';

import type { Entry } from '@/data/models';
import { isPlanned } from '@/domain/alerts';
import { pinState } from '@/domain/route';

/**
 * The trip's pinned Planned hotels (so the flight from home never pulls the view out to the
 * whole globe). `placeId` narrows it to one place.
 */
export function useTripRegion(entries: Entry[], placeId?: string | null): { lat: number; lng: number }[] {
  const hotels = entries.filter((e) => e.stay && isPlanned(e) && !e.archived_at && pinState(e) !== 'missing');
  const here = placeId ? hotels.filter((e) => e.place_id === placeId) : [];
  const use = here.length ? here : hotels;
  const sig = use.map((e) => `${e.latitude},${e.longitude}`).join('|');
  return useMemo(
    () => use.map((e) => ({ lat: e.latitude!, lng: e.longitude! })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sig],
  );
}
