// The one map, on top of the main area (change P and M, Dec 12, 2026). It follows the Days
// panel's scope and the shared filter: hotels always, Planned entries as stops (numbered and
// joined by the route on a day), Ideas and Shortlisted as small pins. The key says what the
// filter hides. Pins come from saved entry pins; nothing here is looked up again.
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { TripMap, type MapLine, type MapPoint } from '@/components/TripMap';
import type { Entry, Place, TripDay } from '@/data/models';
import { MAP_GROUP_LABEL, mapGroup, shortName, type MapGroup } from '@/domain/entryTypes';
import { pinState } from '@/domain/route';
import type { ScopePin } from '@/features/plan/itineraryRules';
import type { Scope } from '@/features/trip/Sidebar';
import { colors, font, grey, mapColors, space, teal } from '@/theme/tokens';
import { useTripRegion } from './AreaMaps';
import type { DayRoute } from './useDayRoute';

export const MAP_HEIGHT = 220;

const onMap = (e: Entry) => pinState(e) !== 'missing';

function point(e: Entry, kind: MapPoint['kind'], mark: string, selectedId: string | null, named: boolean): MapPoint {
  return {
    id: e.id,
    lat: e.latitude!,
    lng: e.longitude!,
    mark,
    title: e.title,
    kind,
    label: named || kind === 'hotel' ? shortName(e.title) : undefined,
    color: mapColors[e.breakfast_of ? 'eat' : mapGroup(e.type)],
    approximate: pinState(e) === 'approximate',
    selected: e.id === selectedId,
  };
}

export function ScopeMap({
  scope,
  places,
  days,
  entries,
  pins,
  fitKey,
  hidden,
  route,
  numbers,
  selectedId,
  onSelect,
  onHide,
  onPopOut,
  height = MAP_HEIGHT,
  needPins,
  onFindPins,
  findingPins,
  focus,
}: {
  focus?: string;
  scope: Scope;
  places: Place[];
  days: TripDay[];
  entries: Entry[];
  pins: ScopePin[];
  /** When this changes the map fits its pins again (see TripMap). */
  fitKey: string;
  /** Entries in scope that the filter leaves out. */
  hidden: number;
  /** The day's route, in day scope. */
  route: DayRoute | null;
  /** A place's stop numbers (the Itinerary shows the same ones). */
  numbers: Map<string, string> | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Hide the map (left out in the map's own window). */
  onHide?: () => void;
  /** Open the map in its own window (computer only, change H). */
  onPopOut?: () => void;
  height?: number;
  /** Entries in scope without an exact pin, for "Find all on the map". */
  needPins: number;
  onFindPins: () => void;
  findingPins: string | null;
}) {
  const placeId = scope.kind === 'place' ? scope.id : scope.kind === 'day' ? days.find((d) => d.id === scope.id)?.place_id ?? null : null;
  const region = useTripRegion(entries, placeId);
  const onRoute = useMemo(() => new Set(route?.stops.map((s) => s.entry.id) ?? []), [route]);
  const sig = pins.map((p) => `${p.entry.id}:${p.role}:${p.entry.latitude}:${p.entry.longitude}:${p.entry.pin_status}`).join('|');

  const points: MapPoint[] = useMemo(() => {
    const out: MapPoint[] = route ? [...route.points] : [];
    for (const p of pins) {
      if (!onMap(p.entry) || onRoute.has(p.entry.id)) continue;
      // On a day, only the route is numbered; anything else Planned shows as a plain stop.
      out.push(point(p.entry, p.role === 'hotel' ? 'hotel' : p.role === 'planned' ? 'stop' : 'small', p.role === 'hotel' ? 'H' : numbers?.get(p.entry.id) ?? '•', selectedId, scope.kind !== 'trip'));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, route?.points, onRoute, selectedId, numbers, scope.kind]);

  // The whole trip: a dashed line through the places in order (each at its first hotel), not a road.
  const tripLine: MapLine[] = useMemo(() => {
    if (scope.kind !== 'trip') return [];
    const ordered = [...places].sort((a, b) => a.first_day.localeCompare(b.first_day) || a.sort_order - b.sort_order);
    const path = ordered
      .map((pl) => pins.filter((p) => p.role === 'hotel' && p.entry.place_id === pl.id && onMap(p.entry)).sort((a, b) => a.entry.stay!.check_in_day.localeCompare(b.entry.stay!.check_in_day))[0])
      .filter(Boolean)
      .map((p) => ({ lat: p!.entry.latitude!, lng: p!.entry.longitude! }));
    return path.length > 1 ? [{ path }] : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.kind, sig, places]);
  const lines = route ? route.lines : tripLine;

  const day = scope.kind === 'day' ? days.find((d) => d.id === scope.id) : undefined;
  const hasSmall = points.some((p) => p.kind === 'small');
  // Colours in use, named in the key (colour is never the only cue: names show beside pins).
  const inUse = new Set(points.filter((p) => p.kind !== 'hotel').map((p) => p.color));
  const groupsShown = (['eat', 'see', 'shop', 'travel'] as MapGroup[]).filter((g) => inUse.has(mapColors[g]));
  const label = scope.kind === 'trip' ? 'Map of the whole trip' : scope.kind === 'place' ? `Map of ${places.find((p) => p.id === scope.id)?.name ?? 'the place'}` : `Map of ${day?.date ?? 'the day'}`;

  return (
    <View style={styles.wrap}>
      <TripMap points={points} lines={lines} onSelect={onSelect} height={height} label={label} region={region} fitKey={fitKey} focus={focus} />
      <View style={styles.corner}>
        {onPopOut ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open the map in its own window"
            {...({ title: 'Open the map in its own window' } as object)}
            onPress={onPopOut}
            style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.hide, hovered && { backgroundColor: colors.hover }]}
          >
            <Icon name="open" size={14} color={colors.ink} />
          </Pressable>
        ) : null}
        {onHide ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hide the map"
            {...({ title: 'Hide the map' } as object)}
            onPress={onHide}
            style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.hide, hovered && { backgroundColor: colors.hover }]}
          >
            <Icon name="close" size={14} color={colors.ink} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.keyRow} accessibilityLabel="Map key">
        <Key dot={<View style={[styles.dot, styles.dotHotel]}><Text style={styles.dotTextHotel}>H</Text></View>} text="hotel" />
        {groupsShown.map((g) => (
          <Key key={g} dot={<View style={[styles.swatch, { borderColor: mapColors[g] }]} />} text={MAP_GROUP_LABEL[g]} />
        ))}
        <Key dot={<View style={styles.dot}><Text style={styles.dotText}>{route || numbers ? '1' : '•'}</Text></View>} text={route || numbers ? 'planned, in time order (as in the list)' : 'planned'} />
        {hasSmall || scope.kind !== 'trip' ? <Key dot={<View style={styles.small} />} text="not scheduled" /> : null}
        {route && lines.length ? <Key dot={<View style={styles.dash} />} text="route" /> : scope.kind === 'trip' && lines.length ? <Key dot={<View style={styles.dash} />} text="order of places" /> : null}
        <Text style={[styles.keyText, hidden ? styles.keyStrong : null]}>{hidden ? `${hidden} hidden by filter` : 'nothing hidden by filter'}</Text>
        <View style={{ flex: 1 }} />
        {needPins || findingPins ? (
          <Pressable accessibilityRole="button" disabled={!!findingPins} onPress={onFindPins} style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.find, hovered && { backgroundColor: colors.hover }]}>
            <Icon name="search" size={12} color={colors.accent} />
            <Text style={styles.findText}>{findingPins ? `Finding places… ${findingPins}` : `Find all on the map (${needPins})`}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** The bar left when the map is hidden. */
export function MapHidden({ onShow }: { onShow: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onShow}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.shown, hovered && { backgroundColor: colors.hover }]}
    >
      <Icon name="pin" size={13} color={colors.accent} />
      <Text style={styles.findText}>Show the map</Text>
    </Pressable>
  );
}

function Key({ dot, text }: { dot: React.ReactNode; text: string }) {
  return (
    <View style={styles.keyItem}>
      {dot}
      <Text style={styles.keyText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: 1, borderBottomColor: colors.line },
  corner: { position: 'absolute', top: 8, right: 8, flexDirection: 'row', gap: 6 },
  hide: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: grey[300],
  },
  keyRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, rowGap: 2, paddingHorizontal: space.md, paddingVertical: 4 },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  keyText: { fontFamily: font.family, fontSize: 11.5, color: colors.mute },
  keyStrong: { color: colors.amber, fontWeight: '600' },
  dot: { width: 15, height: 15, borderRadius: 8, borderWidth: 2, borderColor: teal[700], backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  dotHotel: { backgroundColor: teal[700] },
  dotText: { fontFamily: font.family, fontSize: 8.5, fontWeight: '700', color: teal[800] },
  dotTextHotel: { fontFamily: font.family, fontSize: 8.5, fontWeight: '700', color: '#ffffff' },
  small: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: teal[600], backgroundColor: '#ffffff' },
  swatch: { width: 12, height: 12, borderRadius: 6, borderWidth: 3, backgroundColor: '#ffffff' },
  dash: { width: 16, borderTopWidth: 3, borderStyle: 'dashed', borderColor: teal[500] },
  find: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  findText: { fontFamily: font.family, fontSize: 12, color: colors.accent, fontWeight: '600' },
  shown: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.line },
});
