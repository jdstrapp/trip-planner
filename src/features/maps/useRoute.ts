// Travel times for a day's legs (Phase 5). Each leg walks when that takes an hour or less,
// otherwise uses the place's mode, unless the owner chose a mode for it (domain/route.ts).
import { useQueries } from '@tanstack/react-query';

import { travelLeg, type Leg } from '@/data/maps';
import { chooseMode, legPlan, type LegMode, type PlaceMode, type Stop } from '@/domain/route';

export type RouteLeg = {
  from: Stop;
  to: Stop;
  /** Why there is no time (pins), or null. */
  skip: string | null;
  leg: Leg | null;
  /** The walking time when a longer leg uses another mode, for context. */
  walkMinutes: number | null;
  mode: LegMode | null;
  override: LegMode | null;
  loading: boolean;
  error: string | null;
};

const at = (e: Stop['entry']) => ({ lat: e.latitude!, lng: e.longitude! });

export function useRouteLegs(stops: Stop[], placeMode: PlaceMode | null): RouteLeg[] {
  const pairs = stops.slice(1).map((to, i) => ({ from: stops[i], to, plan: legPlan(stops[i].entry, to.entry) }));
  const results = useQueries({
    queries: pairs.map(({ plan }) => ({
      queryKey: plan.kind === 'fetch' ? ['leg', at(plan.from), at(plan.to), plan.override, placeMode] : ['leg', 'skip'],
      enabled: plan.kind === 'fetch',
      staleTime: Infinity,
      retry: false,
      queryFn: async (): Promise<{ leg: Leg | null; walkMinutes: number | null; mode: LegMode | null }> => {
        if (plan.kind !== 'fetch') return { leg: null, walkMinutes: null, mode: null };
        const a = at(plan.from);
        const b = at(plan.to);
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
      leg: r.data?.leg ?? null,
      walkMinutes: r.data?.walkMinutes ?? null,
      mode: r.data?.mode ?? (plan.kind === 'fetch' ? plan.override : null),
      override: plan.kind === 'fetch' ? plan.override : null,
      loading: plan.kind === 'fetch' && r.isPending,
      error: r.error ? (r.error as Error).message : null,
    };
  });
}
