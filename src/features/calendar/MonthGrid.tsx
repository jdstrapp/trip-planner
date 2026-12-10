// Month view: compact, all-day items before timed items (05-feature-specification §8).
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { allDayItems, calEvents, monthCells, nightOf } from '@/domain/calendar';
import { calColors, colors, font, space } from '@/theme/tokens';
import { AllDayChip, EventChip, NightChip, type CalendarProps } from './parts';

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_TIMED = 3;

export function MonthGrid(p: CalendarProps) {
  const cells = monthCells(p.date);
  const month = p.date.slice(0, 7);
  const tripDates = new Set(p.days.map((d) => d.date));
  const placeDates = p.scopePlace ? new Set(p.days.filter((d) => d.place_id === p.scopePlace!.id).map((d) => d.date)) : null;
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));

  return (
    <View style={styles.grid}>
      <View style={styles.row}>
        {WD.map((w) => (
          <Text key={w} style={styles.wd}>
            {w}
          </Text>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0]} style={styles.row}>
          {week.map((d) => {
            const inTrip = tripDates.has(d);
            const faded = !inTrip || (placeDates !== null && !placeDates.has(d));
            const allDay = allDayItems(d, { days: p.days, places: p.places, entries: p.entries, today: p.today, defaultZone: p.trip.home_time_zone }, p.filters);
            const events = calEvents(d, p.entries, p.filters);
            const night = inTrip ? nightOf(d, p.days, p.entries) : null;
            return (
              <View key={d} style={[styles.cell, d.slice(0, 7) !== month && styles.other, faded && styles.faded]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${d} hour by hour`}
                  onPress={() => p.onOpenDay(d)}
                  style={[styles.dn, d === p.today && styles.today, p.scopeDay?.date === d && styles.current]}
                >
                  <Text style={styles.dnText}>{Number(d.slice(8))}</Text>
                </Pressable>
                {allDay.map((x, k) => (
                  <AllDayChip key={k} item={x} format={p.format} selectedId={p.selectedId} onSelect={p.onSelect} onOpenDay={p.onOpenDay} dense />
                ))}
                {events.slice(0, MAX_TIMED).map((ev) => (
                  <EventChip key={`${ev.entry.id}-${ev.label}`} ev={ev} format={p.format} selectedId={p.selectedId} onSelect={p.onSelect} dense />
                ))}
                {events.length > MAX_TIMED ? (
                  <Pressable accessibilityRole="button" onPress={() => p.onOpenDay(d)} style={styles.more}>
                    <Text style={styles.moreText}>+{events.length - MAX_TIMED} more</Text>
                  </Pressable>
                ) : null}
                {night && (night.kind === 'stay' || night.kind === 'missing') ? (
                  <View style={{ marginTop: 'auto' }}>
                    <NightChip night={night} date={d} selectedId={p.selectedId} onSelect={p.onSelect} onOpenDay={p.onOpenDay} dense />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, overflow: 'hidden' },
  row: { flexDirection: 'row' },
  wd: { flex: 1, textAlign: 'center', fontFamily: font.family, fontSize: 11, fontWeight: '700', color: colors.mute, paddingVertical: 6, backgroundColor: colors.hover },
  cell: { flex: 1, minWidth: 0, minHeight: 110, padding: 3, gap: 3, borderTopWidth: 1, borderLeftWidth: 1, borderColor: colors.line },
  other: { backgroundColor: colors.hover },
  faded: { opacity: 0.45 },
  dn: { alignSelf: 'flex-start', minWidth: 28, minHeight: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dnText: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.ink },
  today: { backgroundColor: calColors.today },
  current: { backgroundColor: colors.accentTint },
  more: { paddingHorizontal: space.xs, minHeight: 22, justifyContent: 'center' },
  moreText: { fontFamily: font.family, fontSize: 11, color: colors.accent, fontWeight: '600' },
});
