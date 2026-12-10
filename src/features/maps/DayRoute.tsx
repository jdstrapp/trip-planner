// Day map and route (Phase 5, FR-10): numbered stops on the map, the legs between them with
// travel times, and which stops are not on the map yet. Times come from the maps function.
// A booked ride, train or flight shows both its ends (airports, stations) and its booked time.
import { useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { TripMap, type MapLine, type MapPoint } from '@/components/TripMap';
import { MenuChip } from '@/components/ui';
import type { Entry, PlaceGuide, TripDay } from '@/data/models';
import { localSpan } from '@/domain/alerts';
import { addDays } from '@/domain/dates';
import { bookedText, DEFAULT_PLACE_MODE, LEG_MODES, legText, PLACE_MODES, routeStops, type LegMode, type PlaceMode } from '@/domain/route';
import { stayForNight } from '@/features/entries/facts';
import { colors, font, space } from '@/theme/tokens';
import { MapKey, useTripRegion } from './AreaMaps';
import { useRouteLegs, useTransportEnds, type RouteLeg } from './useRoute';

const AUTO = 'auto';

export function DayRoute({
  day,
  entries,
  dayEntries,
  timeOf,
  guide,
  placeName,
  selectedId,
  onSelect,
  onLegMode,
  onPlaceMode,
  open,
  onToggle,
}: {
  day: TripDay;
  /** All entries of the trip (for the hotels). */
  entries: Entry[];
  /** The day's planned entries. */
  dayEntries: Entry[];
  timeOf: (e: Entry) => number | null;
  guide: PlaceGuide | undefined;
  placeName: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onLegMode: (entry: Entry, mode: LegMode | null) => void;
  onPlaceMode: ((mode: PlaceMode) => void) | null;
  open: boolean;
  onToggle: () => void;
}) {
  const lastNight = stayForNight(entries, addDays(day.date, -1));
  const tonight = stayForNight(entries, day.date);
  const region = useTripRegion(entries);
  const transports = useMemo(() => dayEntries.filter((e) => e.transport && !e.archived_at), [dayEntries]);
  const hotel = tonight ?? lastNight;
  const near = hotel?.latitude != null && hotel.longitude != null ? { lat: hotel.latitude, lng: hotel.longitude } : null;
  const endpoint = useTransportEnds(open ? transports : [], near);
  // Departure and arrival minutes on this day, in each end's own time zone.
  const transportTimes = useCallback(
    (e: Entry) => {
      const s = localSpan(e);
      return {
        dep: s && s.startDate === day.date ? s.startMin : null,
        arr: s && s.endDate === day.date ? s.endMin : null,
      };
    },
    [day.date],
  );
  const stops = routeStops({ entries: dayEntries, startHotel: lastNight ?? tonight, endHotel: tonight, timeOf, transportTimes, endpoint });
  const placeMode = guide?.travel_mode ?? null;
  const legs = useRouteLegs(open ? stops : [], placeMode);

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
        label: s.kind === 'hotel' || end ? s.title : undefined,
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
        if (l.leg?.polyline) return [{ encoded: l.leg.polyline }];
        // A flight, or no road path known: a dashed straight line, only when both ends are on the map.
        return l.from.at && l.to.at ? [{ path: [{ lat: l.from.at.lat, lng: l.from.at.lng }, { lat: l.to.at.lat, lng: l.to.at.lng }] }] : [];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lineSig],
  );
  const offMap = [...new Set(stops.filter((s) => !s.at).map((s) => s.title))];
  const untimed = dayEntries.filter((e) => !e.transport && !e.stay && !e.archived_at && timeOf(e) === null);
  const flies = stops.some((s) => s.mark === '✈');

  return (
    <View style={styles.wrap}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onToggle} style={styles.head}>
        <Icon name={open ? 'caret' : 'chevronRight'} size={14} color={colors.mute} />
        <Text accessibilityRole="header" style={styles.title}>
          Map and route
        </Text>
        <Text style={styles.count}>{stops.length > 1 ? `${stops.length} stops` : ''}</Text>
      </Pressable>
      {open ? (
        <>
          <TripMap points={points} lines={lines} onSelect={onSelect} height={300} label={`Map of ${day.date}`} region={region} />
          <MapKey numbered airports={flies} />
          {onPlaceMode ? (
            <View style={styles.modeRow}>
              <Text style={styles.mute}>Walk up to an hour; longer legs{placeName ? ` in ${placeName}` : ''} go by</Text>
              <MenuChip
                label="Longer legs"
                value={placeMode ?? DEFAULT_PLACE_MODE}
                options={PLACE_MODES}
                onChange={(v) => onPlaceMode(v as PlaceMode)}
              />
            </View>
          ) : null}
          {legs.length ? (
            <View style={styles.legs}>
              {legs.map((l) => (
                <LegRow key={`${l.from.key}>${l.to.key}`} leg={l} onSelect={onSelect} onLegMode={onLegMode} />
              ))}
            </View>
          ) : (
            <Text style={styles.mute}>Add times to the day&apos;s entries to see the route.</Text>
          )}
          {offMap.length ? (
            <Text style={styles.mute}>Not on the map yet: {offMap.join(', ')}. Add an address in the entry to place it.</Text>
          ) : null}
          {untimed.length ? <Text style={styles.mute}>Not in the route (no time): {untimed.map((e) => e.title).join(', ')}.</Text> : null}
        </>
      ) : null}
    </View>
  );
}

function LegRow({ leg, onSelect, onLegMode }: { leg: RouteLeg; onSelect: (id: string) => void; onLegMode: (e: Entry, m: LegMode | null) => void }) {
  const text = leg.booked
    ? bookedText(leg.to.entry.transport?.transport_mode, leg.booked.minutes)
    : leg.skip
      ? leg.skip
      : leg.loading
        ? 'Working out the travel time…'
        : leg.error
          ? leg.error
          : leg.leg && leg.mode
            ? `${legText(leg.leg.minutes, leg.mode)}${leg.walkMinutes && leg.mode !== 'walk' ? ` (walk ${legText(leg.walkMinutes, 'walk').replace(' walk', '')})` : ''}`
            : leg.mode === 'transit'
              ? 'No transit route found: try Ride'
              : 'No route found';
  return (
    <View style={styles.leg}>
      <Pressable accessibilityRole="link" onPress={() => onSelect(leg.to.entry.id)} style={styles.legStops}>
        <Text style={styles.legTitle} numberOfLines={1}>
          <Text style={styles.mark}>{leg.from.mark}</Text> → <Text style={styles.mark}>{leg.to.mark}</Text> {leg.to.title}
        </Text>
        <Text style={[styles.mute, !!(leg.error || leg.skip) && styles.note]} numberOfLines={2}>
          {text}
        </Text>
      </Pressable>
      {!leg.skip && !leg.booked ? (
        <MenuChip
          label={`How to get to ${leg.to.title}`}
          value={leg.override ?? AUTO}
          options={[{ value: AUTO, label: 'Auto' }, ...LEG_MODES]}
          onChange={(v) => onLegMode(leg.to.entry, v === AUTO ? null : (v as LegMode))}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  title: { fontFamily: font.family, fontSize: 13, fontWeight: '700', color: colors.mute, textTransform: 'uppercase', letterSpacing: 0.4 },
  count: { fontFamily: font.family, fontSize: 12, color: colors.faint },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  legs: { borderWidth: 1, borderColor: colors.line, borderRadius: 8 },
  leg: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.sm, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.line },
  legStops: { flex: 1, minWidth: 0 },
  legTitle: { fontFamily: font.family, fontSize: 13, color: colors.ink },
  mark: { fontWeight: '700', color: colors.accent },
  mute: { fontFamily: font.family, fontSize: 12, color: colors.mute },
  note: { color: colors.amber },
});
