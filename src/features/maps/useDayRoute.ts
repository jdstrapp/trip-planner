// One day's route (Phase 5, FR-10), shared by the map on top and the Itinerary: the stops in
// time order (hotel you woke up in, the day's timed Planned entries, tonight's hotel), the legs
// between them, and the pins and lines to draw. The leg times are cached by place pair, so the
// map and the Itinerary never ask twice.
import { useCallback, useMemo } from 'react';

import type { MapLine, MapPoint } from '@/components/TripMap';
import type { Entry, TripDay } from '@/data/models';
import { localSpan, plannedOnDay } from '@/domain/alerts';
import { addDays } from '@/domain/dates';
import { mapGroup, shortName } from '@/domain/entryTypes';
import { mapColors } from '@/theme/tokens';
import { dayStartHotel, routeStops, type PlaceMode, type Stop } from '@/domain/route';
import { stayForNight } from '@/features/entries/facts';
import { routeTime } from '@/features/plan/dayLabel';
import { useRouteLegs, useTransportEnds, type RouteLeg } from './useRoute';

export type DayRoute = { stops: Stop[]; legs: RouteLeg[]; points: MapPoint[]; lines: MapLine[] };

const NONE: Entry[] = [];

/**
 * `shown` is the entries the shared filter lets through (hotels are always taken from `all`).
 * With `enabled` false (or no day) nothing is looked up.
 */
export function useDayRoute(day: TripDay | null, all: Entry[], shown: Entry[], placeMode: PlaceMode | null, enabled: boolean, selectedId: string | null): DayRoute {
  const date = day?.date ?? '';
  const dayEntries = useMemo(() => (day && enabled ? plannedOnDay(day, shown) : NONE), [day, shown, enabled]);
  const lastNight = day && enabled ? stayForNight(all, addDays(date, -1)) : null;
  const tonight = day && enabled ? stayForNight(all, date) : null;
  const transports = useMemo(() => dayEntries.filter((e) => e.transport && !e.archived_at), [dayEntries]);
  const hotel = tonight ?? lastNight;
  const near = hotel?.latitude != null && hotel.longitude != null ? { lat: hotel.latitude, lng: hotel.longitude } : null;
  const endpoint = useTransportEnds(transports, near);
  const timeOf = useCallback((e: Entry) => routeTime(e, date), [date]);
  // Departure and arrival minutes on this day, in each end's own time zone.
  const transportTimes = useCallback(
    (e: Entry) => {
      const s = localSpan(e);
      return { dep: s && s.startDate === date ? s.startMin : null, arr: s && s.endDate === date ? s.endMin : null };
    },
    [date],
  );
  const startHotel = dayStartHotel(lastNight, tonight, transports.length > 0);
  const stops = day && enabled ? routeStops({ entries: dayEntries, startHotel, endHotel: tonight, timeOf, transportTimes, endpoint }) : [];
  const legs = useRouteLegs(stops, placeMode);

  // Redraw the map only when what it shows changes (the lists are rebuilt on every render).
  const pointSig = stops.map((s) => `${s.key}:${s.mark}:${s.at?.lat}:${s.at?.lng}:${s.at?.pin}`).join('|');
  const lineSig = legs.map((l) => `${l.from.key}>${l.to.key}:${l.from.at?.lat},${l.from.at?.lng}:${l.to.at?.lat},${l.to.at?.lng}:${l.leg?.polyline ?? ''}`).join('|');
  const points: MapPoint[] = useMemo(() => {
    const seen = new Set<string>();
    const out: MapPoint[] = [];
    for (const s of stops) {
      if (seen.has(s.key) || !s.at) continue;
      seen.add(s.key);
      const end = s.kind === 'from' || s.kind === 'to';
      const flight = end && s.entry.transport?.transport_mode === 'flight';
      out.push({
        id: s.entry.id,
        lat: s.at.lat,
        lng: s.at.lng,
        mark: s.mark,
        title: s.title,
        kind: s.kind === 'hotel' ? 'hotel' : flight ? 'airport' : 'stop',
        label: shortName(s.title),
        color: mapColors[end ? 'travel' : s.entry.breakfast_of ? 'eat' : mapGroup(s.entry.type)],
        approximate: s.at.pin === 'approximate',
        selected: s.entry.id === selectedId,
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointSig, selectedId]);
  const lines: MapLine[] = useMemo(
    () =>
      legs.flatMap((l): MapLine[] => {
        if (l.same) return [];
        if (l.leg?.polyline) return [{ encoded: l.leg.polyline }];
        // A flight, or no road path known: a dashed straight line, only when both ends are on the map.
        return l.from.at && l.to.at ? [{ path: [{ lat: l.from.at.lat, lng: l.from.at.lng }, { lat: l.to.at.lat, lng: l.to.at.lng }] }] : [];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lineSig],
  );
  return { stops, legs, points, lines };
}
