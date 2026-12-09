// Week view: seven days in All day, Daytime and Night rows (05-feature-specification §8).
// Drag a timed entry to another day; stays and multi-day entries do not drag.
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Entry } from '@/data/models';
import { allDayItems, calEvents, mondayOf, nightOf } from '@/domain/calendar';
import { addDays, formatDate } from '@/domain/dates';
import { canDrag } from '@/features/calendar/moves';
import { calColors, colors, font } from '@/theme/tokens';
import { AllDayChip, EventChip, NightChip, type CalendarProps } from './parts';

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function WeekGrid(p: CalendarProps) {
  const start = mondayOf(p.date);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const tripDates = new Set(p.days.map((d) => d.date));
  const placeDates = p.scopePlace ? new Set(p.days.filter((d) => d.place_id === p.scopePlace!.id).map((d) => d.date)) : null;
  const [dragging, setDragging] = useState<{ id: string; over: string | null } | null>(null);
  const web = Platform.OS === 'web';

  const dropDateAt = (x: number, y: number): string | null => {
    const el = document.elementFromPoint(x, y)?.closest('[id^="wkdrop-"]');
    return el ? el.id.slice('wkdrop-'.length) : null;
  };

  const startDrag = (e: { nativeEvent: { clientX: number; clientY: number }; preventDefault?: () => void }, entry: Entry, from: string) => {
    e.preventDefault?.();
    const x0 = e.nativeEvent.clientX;
    const y0 = e.nativeEvent.clientY;
    let moved = false;
    let over: string | null = null;
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 6) moved = true;
      if (!moved) return;
      over = dropDateAt(ev.clientX, ev.clientY);
      setDragging({ id: entry.id, over });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDragging(null);
      if (moved && over && over !== from && tripDates.has(over)) p.onMove(entry, { kind: 'day', date: over });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <ScrollView horizontal contentContainerStyle={{ minWidth: '100%' }}>
      <View style={styles.grid}>
        <View style={styles.labels}>
          <View style={styles.headCell} />
          <Text style={[styles.rowLabel, styles.allRow]}>All day</Text>
          <Text style={[styles.rowLabel, styles.dayRow]}>Day</Text>
          <Text style={[styles.rowLabel, styles.nightRow, { color: calColors.moonInk }]}>Night</Text>
        </View>
        {dates.map((d, i) => {
          const inTrip = tripDates.has(d);
          const faded = !inTrip || (placeDates !== null && !placeDates.has(d));
          const place = p.places.find((pl) => p.days.find((x) => x.date === d)?.place_id === pl.id);
          const allDay = allDayItems(d, { days: p.days, places: p.places, entries: p.entries, today: p.today, defaultZone: p.trip.home_time_zone }, p.filters);
          const events = calEvents(d, p.entries, p.filters);
          const night = nightOf(d, p.days, p.entries);
          const isOver = dragging?.over === d && inTrip;
          return (
            <View key={d} style={[styles.col, i > 0 && styles.sep, faded && styles.faded]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${formatDate(d, { weekday: true })} hour by hour`}
                onPress={() => p.onOpenDay(d)}
                style={[styles.headCell, d === p.today && styles.today, p.scopeDay?.date === d && styles.current]}
              >
                <Text style={styles.wd}>{WD[i]}</Text>
                <Text style={styles.dateText}>{formatDate(d)}</Text>
                {place ? (
                  <Text style={styles.place} numberOfLines={1}>
                    {place.name}
                  </Text>
                ) : null}
              </Pressable>
              <View style={[styles.cell, styles.allRow]}>
                {allDay.map((x, k) => (
                  <AllDayChip key={k} item={x} format={p.format} selectedId={p.selectedId} onSelect={p.onSelect} onOpenDay={p.onOpenDay} dense />
                ))}
              </View>
              <View nativeID={`wkdrop-${d}`} style={[styles.cell, styles.dayRow, { backgroundColor: inTrip ? calColors.sun : 'transparent' }, isOver && styles.over]}>
                {events.map((ev) => {
                  const movable = web && ev.movable && canDrag(ev.entry);
                  return (
                    <View
                      key={`${ev.entry.id}-${ev.label}`}
                      onPointerDown={movable ? (e) => startDrag(e, ev.entry, d) : undefined}
                      style={[movable ? styles.grab : null, dragging?.id === ev.entry.id && { opacity: 0.5 }]}
                    >
                      <EventChip ev={ev} format={p.format} selectedId={p.selectedId} onSelect={p.onSelect} dense />
                    </View>
                  );
                })}
                {!events.length && inTrip ? <Text style={styles.free}>Free</Text> : null}
              </View>
              <View style={[styles.cell, styles.nightRow, { backgroundColor: night.kind === 'missing' ? calColors.missing.bg : inTrip ? calColors.moon : 'transparent' }]}>
                <NightChip night={night} date={d} selectedId={p.selectedId} onSelect={p.onSelect} onOpenDay={p.onOpenDay} dense />
              </View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', minWidth: 840, flex: 1, borderWidth: 1, borderColor: colors.line, borderRadius: 10, overflow: 'hidden' },
  labels: { width: 56, backgroundColor: colors.hover },
  rowLabel: { fontFamily: font.family, fontSize: 11, fontWeight: '700', color: colors.mute, padding: 6 },
  col: { flex: 1, minWidth: 110 },
  sep: { borderLeftWidth: 1, borderLeftColor: colors.line },
  faded: { opacity: 0.45 },
  headCell: { height: 64, padding: 6, borderBottomWidth: 1, borderBottomColor: colors.line, gap: 1 },
  today: { backgroundColor: calColors.today },
  current: { backgroundColor: '#e3eff0' },
  wd: { fontFamily: font.family, fontSize: 11, color: colors.mute, fontWeight: '700' },
  dateText: { fontFamily: font.family, fontSize: 14, color: colors.ink, fontWeight: '600' },
  place: { fontFamily: font.family, fontSize: 11, color: colors.mute },
  cell: { padding: 4, gap: 4, borderBottomWidth: 1, borderBottomColor: colors.line },
  allRow: { minHeight: 72 },
  dayRow: { minHeight: 240 },
  nightRow: { minHeight: 56 },
  over: { backgroundColor: '#e3eff0', borderWidth: 2, borderColor: colors.accent },
  free: { fontFamily: font.family, fontSize: 11, color: colors.mute, padding: 2 },
  // @ts-expect-error web-only cursor and touch handling
  grab: { cursor: 'grab', touchAction: 'none', userSelect: 'none' },
});
