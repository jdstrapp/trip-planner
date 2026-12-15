// Week view: seven days in All day, Daytime and Night rows (05-feature-specification §8).
// Drag a timed entry to another day, onto All day (its times go) or onto Not scheduled (V1.2);
// stays and multi-day entries do not drag. On a touch screen only the ⠿ handle picks a chip up.
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import type { Entry } from '@/data/models';
import { allDayItems, calEvents, mondayOf, nightOf } from '@/domain/calendar';
import { addDays, formatDate } from '@/domain/dates';
import { DragHandle, dragAllowed } from '@/components/DragHandle';
import { Floating } from '@/components/Floating';
import { canDrag } from '@/features/calendar/moves';
import { NS_DROP } from '@/features/plan/ItineraryDrag';
import { calColors, colors, dense, font } from '@/theme/tokens';
import { AllDayChip, EventChip, NightChip, type CalendarProps } from './parts';

const MIN_WEEK = 840;
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function WeekGrid(p: CalendarProps) {
  const start = mondayOf(p.date);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const tripDates = new Set(p.days.map((d) => d.date));
  const placeDates = p.scopePlace ? new Set(p.days.filter((d) => d.place_id === p.scopePlace!.id).map((d) => d.date)) : null;
  // `over` is a date in the Day row, `all:<date>` in the All day row, or `ns` on Not scheduled.
  const [dragging, setDragging] = useState<{ id: string; title: string; from: string; over: string | null; x: number; y: number } | null>(null);
  const web = Platform.OS === 'web';
  // The week fills the space it is given (at least MIN_WEEK wide, then it scrolls sideways).
  // Without a set width, long titles would stretch each day to the length of its longest line.
  const [boxWidth, setBoxWidth] = useState<number | null>(null);
  const gridWidth = Math.max(MIN_WEEK, boxWidth ?? MIN_WEEK);
  const allDate = (over: string | null) => (over?.startsWith('all:') ? over.slice(4) : null);
  const canDropOn = (d: { from: string; over: string | null }) =>
    d.over === 'ns' || (allDate(d.over) !== null ? tripDates.has(allDate(d.over)!) : !!d.over && d.over !== d.from && tripDates.has(d.over));
  const dropText = (d: { from: string; over: string | null }) => {
    if (d.over === 'ns') return 'To Not scheduled';
    const all = allDate(d.over);
    if (all) return tripDates.has(all) ? `All day ${formatDate(all, { weekday: true })}: times removed` : 'Not a trip day';
    return !d.over || d.over === d.from ? 'Drop on another day, All day or Not scheduled' : tripDates.has(d.over) ? `Move to ${formatDate(d.over, { weekday: true })}` : 'Not a trip day';
  };

  // The Day row (move to that day), the All day row (times removed) or Not scheduled (V1.2).
  const dropAt = (x: number, y: number): string | null => {
    const el = document.elementFromPoint(x, y)?.closest(`[id^="wkdrop-"],[id^="wkall-"],[id^="${NS_DROP}"]`);
    if (!el) return null;
    if (el.id.startsWith(NS_DROP)) return 'ns';
    if (el.id.startsWith('wkall-')) return `all:${el.id.slice('wkall-'.length)}`;
    return el.id.slice('wkdrop-'.length);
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
      over = dropAt(ev.clientX, ev.clientY);
      setDragging({ id: entry.id, title: entry.title, from, over, x: ev.clientX, y: ev.clientY });
    };
    const finish = (drop: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      setDragging(null);
      if (!drop || !moved || !over || !canDropOn({ from, over })) return;
      const all = allDate(over);
      if (over === 'ns') p.onMove(entry, { kind: 'unschedule' });
      else if (all) p.onMove(entry, { kind: 'allDay', date: all, placeId: p.days.find((x) => x.date === all)?.place_id ?? null });
      else p.onMove(entry, { kind: 'day', date: over });
    };
    const up = () => finish(true);
    // The browser took the gesture (for example to scroll): drop nothing.
    const cancel = () => finish(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  return (
    <View style={{ gap: 6 }}>
    {dragging ? (
      <Floating>
      <View pointerEvents="none" style={[ghost, { left: dragging.x + 12, top: dragging.y + 8 }]}>
        <Text style={styles.ghostTitle} numberOfLines={1}>
          {dragging.title}
        </Text>
        <Text style={[styles.ghostWhere, dragging.over && dragging.over !== dragging.from && !canDropOn(dragging) ? { color: colors.red } : null]}>{dropText(dragging)}</Text>
      </View>
      </Floating>
    ) : null}
    <ScrollView horizontal onLayout={(e) => setBoxWidth(Math.floor(e.nativeEvent.layout.width))}>
      <View style={[styles.grid, { width: gridWidth }]}>
        <View style={styles.labels}>
          <View style={styles.headCell} />
          <Text style={[styles.rowLabel, styles.allRow]}>All day</Text>
          <Text style={[styles.rowLabel, styles.dayRow]}>Day</Text>
          <Text style={[styles.rowLabel, styles.nightRow, { color: calColors.moonInk }]}>Night</Text>
        </View>
        {dates.map((d, i) => {
          const inTrip = tripDates.has(d);
          const place = p.places.find((pl) => p.days.find((x) => x.date === d)?.place_id === pl.id);
          const allDay = allDayItems(d, { days: p.days, places: p.places, entries: p.entries, today: p.today, defaultZone: p.trip.home_time_zone }, p.filters);
          // A date outside the trip is greyed, unless a deadline or payment falls on it.
          const faded = (!inTrip && !allDay.some((x) => x.kind === 'deadline')) || (placeDates !== null && !placeDates.has(d));
          const events = calEvents(d, p.entries, p.filters);
          const night = nightOf(d, p.days, p.entries);
          const isOver = dragging?.over === d && inTrip;
          const isOverAll = dragging?.over === `all:${d}` && inTrip;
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
              <View nativeID={web ? `wkall-${d}` : undefined} style={[styles.cell, styles.allRow, isOverAll && styles.over]}>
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
                      onPointerDown={movable ? (e) => dragAllowed(e) && startDrag(e, ev.entry, d) : undefined}
                      style={[movable ? styles.grab : null, dragging?.id === ev.entry.id && { opacity: 0.5 }]}
                    >
                      {movable ? <DragHandle label={`Drag ${ev.entry.title} to another day`} style={styles.handle} /> : null}
                      <View style={movable ? styles.chipBox : null}>
                        <EventChip ev={ev} format={p.format} selectedId={p.selectedId} onSelect={p.onSelect} dense />
                      </View>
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
    </View>
  );
}

// Follows the pointer during a drag; React Native's types do not list fixed positioning.
const ghost = {
  position: 'fixed',
  zIndex: 1000,
  maxWidth: 240,
  paddingHorizontal: 10,
  paddingVertical: 6,
  borderRadius: 8,
  backgroundColor: colors.card,
  borderWidth: 2,
  borderColor: colors.accent,
  shadowColor: '#000',
  shadowOpacity: 0.2,
  shadowRadius: 10,
} as unknown as ViewStyle;

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', borderWidth: 1, borderColor: colors.line, borderRadius: 10, overflow: 'hidden' },
  labels: { width: 56, backgroundColor: colors.hover },
  rowLabel: { fontFamily: font.family, fontSize: 11, fontWeight: '700', color: colors.mute, padding: 6 },
  col: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, overflow: 'hidden' },
  sep: { borderLeftWidth: 1, borderLeftColor: colors.line },
  faded: { opacity: 0.45 },
  headCell: { height: 64, padding: 6, borderBottomWidth: 1, borderBottomColor: colors.line, gap: 1 },
  today: { backgroundColor: calColors.today },
  current: { backgroundColor: colors.accentTint },
  wd: { fontFamily: font.family, fontSize: 11, color: colors.mute, fontWeight: '700' },
  dateText: { fontFamily: font.family, fontSize: 14, color: colors.ink, fontWeight: '600' },
  place: { fontFamily: font.family, fontSize: 11, color: colors.mute },
  cell: { padding: 4, gap: 4, borderBottomWidth: 1, borderBottomColor: colors.line },
  allRow: { minHeight: 72 },
  dayRow: { minHeight: 240 },
  nightRow: { minHeight: 56 },
  over: { backgroundColor: colors.accentTint, borderWidth: 2, borderColor: colors.accent },
  free: { fontFamily: font.family, fontSize: 11, color: colors.mute, padding: 2 },
  ghostTitle: { fontFamily: font.family, fontSize: 13, fontWeight: '700', color: colors.ink },
  ghostWhere: { fontFamily: font.family, fontSize: 12, color: colors.accent, fontWeight: '600' },
  // With a mouse the whole chip drags; a finger drags only the handle, so the week still scrolls.
  // @ts-expect-error web-only cursor and selection
  grab: { flexDirection: 'row', alignItems: 'stretch', cursor: 'grab', userSelect: 'none' },
  // A week day is narrow, so the finger-size handle is 30 px wide and at least 44 px tall.
  handle: dense ? { width: 14 } : { width: 30, minHeight: 44 },
  chipBox: { flex: 1, minWidth: 0 },
});
