// Travel times from where you are (or tonight's hotel) to one place, by walk, transit and car
// (Google Routes, through the app's own maps service; no key in the app). A ride takes the car time.
// Bike (change request 54) is null where Google has no cycling times.
import { useQuery } from '@tanstack/react-query';

import { travelLeg, type Leg } from '@/data/maps';
import type { LatLng } from './travel';

export type TravelTimes = {
  walk: Leg | null;
  transit: Leg | null;
  drive: Leg | null;
  bike: Leg | null;
};

const round = (p: LatLng) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;

export function useTravelTimes(from: LatLng | null, to: LatLng | null) {
  return useQuery({
    // Rounded to about 10 m so walking around does not ask Google again for every step.
    queryKey: ['travel', from && round(from), to && round(to)],
    enabled: !!from && !!to,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<TravelTimes> => {
      const [walk, transit, drive, bike] = await Promise.all([
        travelLeg(from!, to!, 'walk').catch(() => null),
        travelLeg(from!, to!, 'transit').catch(() => null),
        travelLeg(from!, to!, 'drive').catch(() => null),
        travelLeg(from!, to!, 'bike').catch(() => null),
      ]);
      return { walk, transit, drive, bike };
    },
  });
}

/** The way you would go: walk up to an hour, else transit, else car (as the website's day route). */
export function usualMode(times: TravelTimes | undefined): { mode: 'walk' | 'transit' | 'drive'; minutes: number } | null {
  if (!times) return null;
  if (times.walk && times.walk.minutes <= 60) return { mode: 'walk', minutes: times.walk.minutes };
  if (times.transit) return { mode: 'transit', minutes: times.transit.minutes };
  if (times.drive) return { mode: 'drive', minutes: times.drive.minutes };
  return times.walk ? { mode: 'walk', minutes: times.walk.minutes } : null;
}
