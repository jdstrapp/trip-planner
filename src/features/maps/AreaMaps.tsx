// Whole-trip map (Overview) and place map (Place page), Phase 5. Pins come from saved entry
// pins; nothing here is looked up again. Places without a pinned hotel are listed, not guessed.
import { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { TripMap, type MapLine, type MapPoint } from '@/components/TripMap';
import type { Entry, Place } from '@/data/models';
import { isLive, isPlanned } from '@/domain/alerts';
import { pinState } from '@/domain/route';
import { colors, font, space } from '@/theme/tokens';

function Collapsible({ title, open, onToggle, extra, children }: { title: string; open: boolean; onToggle: () => void; extra?: string; children: ReactNode }) {
  return (
    <View style={styles.wrap}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onToggle} style={styles.head}>
        <Icon name={open ? 'caret' : 'chevronRight'} size={14} color={colors.mute} />
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        {extra ? <Text style={styles.count}>{extra}</Text> : null}
      </Pressable>
      {open ? children : null}
    </View>
  );
}

const onMap = (e: Entry) => pinState(e) !== 'missing';
const point = (e: Entry, mark: string, selectedId: string | null): MapPoint => ({
  id: e.id,
  lat: e.latitude!,
  lng: e.longitude!,
  mark,
  title: e.title,
  kind: e.stay ? 'hotel' : 'stop',
  approximate: pinState(e) === 'approximate',
  selected: e.id === selectedId,
});

/** The trip's places in order, each at its first pinned Planned hotel, joined by dashed lines. */
export function TripOverviewMap({
  places,
  entries,
  selectedId,
  onSelect,
  open,
  onToggle,
}: {
  places: Place[];
  entries: Entry[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  open: boolean;
  onToggle: () => void;
}) {
  const ordered = [...places].sort((a, b) => a.first_day.localeCompare(b.first_day) || a.sort_order - b.sort_order);
  const hotelOf = (pl: Place) =>
    entries
      .filter((e) => e.stay && isPlanned(e) && !e.archived_at && e.place_id === pl.id && onMap(e))
      .sort((a, b) => a.stay!.check_in_day.localeCompare(b.stay!.check_in_day))[0];
  const rows = ordered.map((pl, i) => ({ pl, mark: String(i + 1), hotel: hotelOf(pl) }));
  const sig = rows.map((r) => `${r.pl.id}:${r.hotel?.id}:${r.hotel?.latitude}:${r.hotel?.longitude}`).join('|');
  const points = useMemo(
    () => rows.filter((r) => r.hotel).map((r) => ({ ...point(r.hotel!, r.mark, selectedId), title: `${r.mark}. ${r.pl.name}: ${r.hotel!.title}`, kind: 'stop' as const })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sig, selectedId],
  );
  // Straight dashed lines show the order of the trip, not a road.
  const lines: MapLine[] = useMemo(() => (points.length > 1 ? [{ path: points.map((p) => ({ lat: p.lat, lng: p.lng })) }] : []), [points]);
  const missing = rows.filter((r) => !r.hotel).map((r) => r.pl.name);
  return (
    <Collapsible title="Trip map" open={open} onToggle={onToggle} extra={places.length ? `${places.length} places` : undefined}>
      <TripMap points={points} lines={lines} onSelect={onSelect} height={320} label="Map of the whole trip" />
      {missing.length ? <Text style={styles.mute}>Not on the map yet: {missing.join(', ')}. Add the hotel&apos;s address to place it.</Text> : null}
    </Collapsible>
  );
}

/** Everything at one place that has a pin: hotels as H, the rest as dots. */
export function PlaceMap({
  place,
  here,
  selectedId,
  onSelect,
  open,
  onToggle,
}: {
  place: Place;
  here: Entry[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  open: boolean;
  onToggle: () => void;
}) {
  const live = here.filter((e) => isLive(e) && !e.transport);
  const sig = live.map((e) => `${e.id}:${e.latitude}:${e.longitude}:${e.pin_status}`).join('|');
  const points = useMemo(
    () => live.filter(onMap).map((e) => point(e, e.stay ? 'H' : '•', selectedId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sig, selectedId],
  );
  const missing = live.filter((e) => !onMap(e) && !e.breakfast_of);
  return (
    <Collapsible title={`Map of ${place.name}`} open={open} onToggle={onToggle} extra={`${points.length} on the map`}>
      <TripMap points={points} onSelect={onSelect} height={300} label={`Map of ${place.name}`} />
      {missing.length ? (
        <Text style={styles.mute}>
          Not on the map yet: {missing.slice(0, 8).map((e) => e.title).join(', ')}
          {missing.length > 8 ? ` and ${missing.length - 8} more` : ''}.
        </Text>
      ) : null}
    </Collapsible>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  title: { fontFamily: font.family, fontSize: 13, fontWeight: '700', color: colors.mute, textTransform: 'uppercase', letterSpacing: 0.4 },
  count: { fontFamily: font.family, fontSize: 12, color: colors.faint },
  mute: { fontFamily: font.family, fontSize: 12, color: colors.mute },
});
