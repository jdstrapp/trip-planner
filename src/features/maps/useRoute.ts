// Travel times for a day's legs (Phase 5). Each leg walks when that takes an hour or less,
// otherwise uses the place's mode, unless the owner chose a mode for it (domain/route.ts).
// A booked ride, train or flight is a leg of its own: its time comes from its booking.
import { useQueries } from '@tanstack/react-query';

import { pinForText, travelLeg, type Leg } from '@/data/maps';
import type { Entry } from '@/data/models';
import { usePublicMode } from '@/lib/publicMode';
import { chooseMode, legPlan, transportQuery, type LegMode, type PlaceMode, type Stop, type StopPin } from '@/domain/route';

export type RouteLeg = {
  from: Stop;
  to: Stop;
  /** Why there is no time (pins), or null. */
  skip: string | null;
  /** The booked ride, train or flight between its own two ends. */
  booked: { minutes: number | null } | null;
  /** No travel: a ride, train or flight ends where the next stop is (no line, no time). */
  same: boolean;
  /** A pin is only approximate: the time is an estimate and is shown as one. */
  approx: boolean;
  leg: Leg | null;
  /** The walking time when a longer leg uses another mode, for context. */
  walkMinutes: number | null;
  mode: LegMode | null;
  override: LegMode | null;
  loading: boolean;
  error: string | null;
};

const bookedMinutes = (e: Entry): number | null => {
  const t = e.transport;
  if (!t?.departure_at || !t.arrival_at) return null;
  const m = Math.round((Date.parse(t.arrival_at) - Date.parse(t.departure_at)) / 60000);
  return m > 0 ? m : null;
};

export function useRouteLegs(stops: Stop[], placeMode: PlaceMode | null): RouteLeg[] {
  const isPublic = usePublicMode();
  const pairs = stops.slice(1).map((to, i) => ({ from: stops[i], to, plan: legPlan(stops[i], to, bookedMinutes(to.via ?? to.entry)) }));
  const results = useQueries({
    queries: pairs.map(({ from, to, plan }) => ({
      queryKey: plan.kind === 'fetch' ? ['leg', from.at, to.at, plan.override, placeMode] : ['leg', 'none'],
      enabled: plan.kind === 'fetch' && !isPublic,
      staleTime: Infinity,
      retry: false,
      queryFn: async (): Promise<{ leg: Leg | null; walkMinutes: number | null; mode: LegMode | null }> => {
        if (plan.kind !== 'fetch' || !from.at || !to.at) return { leg: null, walkMinutes: null, mode: null };
        const a = { lat: from.at.lat, lng: from.at.lng };
        const b = { lat: to.at.lat, lng: to.at.lng };
        if (plan.override) return { leg: await travelLeg(a, b, plan.override), walkMinutes: null, mode: plan.override };
        const walk = await travelLeg(a, b, 'walk');
        const mode = chooseMode(null, walk?.minutes ?? null, placeMode) ?? placeMode ?? 'transit';
        if (mode === 'walk') return { leg: walk, walkMinutes: walk?.minutes ?? null, mode };
        return { leg: await travelLeg(a, b, mode), walkMinutes: walk?.minutes ?? null, mode };
      },
    })),
  });
  return pairs.map(({ from, to, plan }, i) => {
    const r = results[i];
    return {
      from,
      to,
      skip: plan.kind === 'skip' ? plan.reason : null,
      booked: plan.kind === 'booked' ? { minutes: plan.minutes } : null,
      same: plan.kind === 'same',
      approx: plan.kind === 'fetch' && !!plan.approx,
      leg: r.data?.leg ?? null,
      walkMinutes: r.data?.walkMinutes ?? null,
      mode: r.data?.mode ?? (plan.kind === 'fetch' ? plan.override : null),
      override: plan.kind === 'fetch' ? plan.override : null,
      loading: plan.kind === 'fetch' && r.isPending,
      error: r.error ? (r.error as Error).message : null,
    };
  });
}

/**
 * Pins for the two ends of each ride, train or flight ("TPE" is looked up as "TPE airport").
 * Looked-up places are kept in the browser, so an airport is found once.
 */
export function useTransportEnds(transports: Entry[], near: { lat: number; lng: number } | null): (e: Entry, end: 'from' | 'to') => StopPin {
  const isPublic = usePublicMode();
  const asks = transports.flatMap((e) =>
    (['from', 'to'] as const).map((end) => ({
      key: `${e.id}:${end}`,
      // Airports can be far from the trip; only rides and trains look near the trip first.
      kind: e.transport?.transport_mode === 'flight' ? ('airport' as const) : e.transport?.transport_mode === 'train' ? ('train_station' as const) : null,
      query: transportQuery(end === 'from' ? e.transport?.origin : e.transport?.destination, e.transport?.transport_mode ?? ''),
    })),
  );
  const results = useQueries({
    queries: asks.map((a) => ({
      queryKey: ['place-pin', a.query, a.kind],
      enabled: !!a.query && !isPublic,
      staleTime: Infinity,
      retry: false,
      queryFn: () => pinForText(a.query!, a.kind === 'airport' ? null : near, a.kind),
    })),
  });
  const found = new Map<string, StopPin>();
  asks.forEach((a, i) => {
    const pin = results[i].data;
    if (pin) found.set(a.key, { lat: pin.lat, lng: pin.lng, pin: pin.pin_status === 'verified' ? 'exact' : 'approximate' });
  });
  return (e, end) => found.get(`${e.id}:${end}`) ?? null;
}
