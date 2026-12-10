// Day map and route (Phase 5, FR-10): numbered stops on the map, the legs between them with
// travel times, and which stops are not on the map yet. Times come from the maps function.
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { TripMap, type MapLine, type MapPoint } from '@/components/TripMap';
import { MenuChip } from '@/components/ui';
import type { Entry, PlaceGuide, TripDay } from '@/data/models';
import { addDays } from '@/domain/dates';
import { DEFAULT_PLACE_MODE, LEG_MODES, legText, PLACE_MODES, pinState, routeStops, type LegMode, type PlaceMode } from '@/domain/route';
import { stayForNight } from '@/features/entries/facts';
import { colors, font, space } from '@/theme/tokens';
import { useRouteLegs, type RouteLeg } from './useRoute';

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
  const stops = useMemo(
    () => routeStops({ entries: dayEntries, startHotel: lastNight ?? tonight, endHotel: tonight, timeOf }),
    [dayEntries, lastNight, tonight, timeOf],
  );
  const placeMode = guide?.travel_mode ?? null;
  const legs = useRouteLegs(open ? stops : [], placeMode);

  // Redraw the map only when what it shows changes (the lists are rebuilt on every render).
  const pointSig = stops.map((s) => `${s.entry.id}:${s.mark}:${s.entry.latitude}:${s.entry.longitude}:${s.entry.pin_status}`).join('|');
  const lineSig = legs.map((l) => `${l.from.entry.id}>${l.to.entry.id}:${l.leg?.polyline ?? ''}`).join('|');
  const points: MapPoint[] = useMemo(() => {
    const seen = new Set<string>();
    const out: MapPoint[] = [];
    for (const s of stops) {
      const e = s.entry;
      if (seen.has(e.id) || pinState(e) === 'missing') continue;
      seen.add(e.id);
      out.push({ id: e.id, lat: e.latitude!, lng: e.longitude!, mark: s.mark, title: e.title, kind: e.stay ? 'hotel' : 'stop', approximate: pinState(e) === 'approximate', selected: e.id === selectedId });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointSig, selectedId]);
  const lines: MapLine[] = useMemo(
    () =>
      legs.flatMap((l): MapLine[] => {
        if (l.leg?.polyline) return [{ encoded: l.leg.polyline }];
        const a = l.from.entry;
        const b = l.to.entry;
        // No road path known: a dashed straight line, only when both points are on the map.
        return pinState(a) !== 'missing' && pinState(b) !== 'missing' ? [{ path: [{ lat: a.latitude!, lng: a.longitude! }, { lat: b.latitude!, lng: b.longitude! }] }] : [];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lineSig],
  );
  const offMap = stops.filter((s) => pinState(s.entry) === 'missing').map((s) => s.entry);
  const unique = (list: Entry[]) => list.filter((e, i) => list.findIndex((x) => x.id === e.id) === i);
  const untimed = dayEntries.filter((e) => !e.transport && !e.stay && timeOf(e) === null);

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
          <TripMap points={points} lines={lines} onSelect={onSelect} height={300} label={`Map of ${day.date}`} />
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
              {legs.map((l, i) => (
                <LegRow key={`${l.from.entry.id}-${l.to.entry.id}-${i}`} leg={l} onSelect={onSelect} onLegMode={onLegMode} />
              ))}
            </View>
          ) : (
            <Text style={styles.mute}>Add times to the day&apos;s entries to see the route.</Text>
          )}
          {offMap.length ? (
            <Text style={styles.mute}>
              Not on the map yet: {unique(offMap).map((e) => e.title).join(', ')}. Add an address in the entry to place it.
            </Text>
          ) : null}
          {untimed.length ? <Text style={styles.mute}>Not in the route (no time): {untimed.map((e) => e.title).join(', ')}.</Text> : null}
        </>
      ) : null}
    </View>
  );
}

function LegRow({ leg, onSelect, onLegMode }: { leg: RouteLeg; onSelect: (id: string) => void; onLegMode: (e: Entry, m: LegMode | null) => void }) {
  const text = leg.skip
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
          <Text style={styles.mark}>{leg.from.mark}</Text> → <Text style={styles.mark}>{leg.to.mark}</Text> {leg.to.entry.title}
        </Text>
        <Text style={[styles.mute, !!(leg.error || leg.skip) && styles.note]} numberOfLines={2}>
          {text}
        </Text>
      </Pressable>
      {!leg.skip ? (
        <MenuChip
          label={`How to get to ${leg.to.entry.title}`}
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
