// Month view: the whole trip as one continuous run of weeks, scrolled up and down, with the
// month named where it starts (owner, Dec 13, 2026). All-day items before timed items
// (05-feature-specification §8). A Not scheduled item can be dropped on a trip day (change P).
import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { allDayItems, calEvents, calendarSpan, mondayOf, nightOf, tripWeeks } from '@/domain/calendar';
import { calColors, colors, font, space } from '@/theme/tokens';
import { AllDayChip, EventChip, NightChip, type CalendarProps } from './parts';

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_TIMED = 3;
const monthName = (d: string) => new Date(`${d.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function MonthGrid(p: CalendarProps) {
  const tripDates = new Set(p.days.map((d) => d.date));
  const placeDates = p.scopePlace ? new Set(p.days.filter((d) => d.place_id === p.scopePlace!.id).map((d) => d.date)) : null;
  // The trip, plus the weeks of deadlines and payments still ahead (owner, Dec 14, 2026).
  const span = calendarSpan(p.days, p.entries, p.today, p.trip.home_time_zone)!;
  const weeks = tripWeeks(span.first, span.last);

  // Choosing a place or a day scrolls its week into view.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.getElementById(`mweek-${mondayOf(p.date)}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [p.date]);

  return (
    <View style={styles.grid}>
      <View style={styles.row}>
        {WD.map((w) => (
          <Text key={w} style={styles.wd}>
            {w}
          </Text>
        ))}
      </View>
      {weeks.map((week, wi) => {
        const firstOfMonth = week.find((d) => d.endsWith('-01'));
        const heading = wi === 0 ? week[0] : firstOfMonth;
        return (
          <View key={week[0]} nativeID={`mweek-${week[0]}`}>
            {heading ? <Text style={styles.month}>{monthName(heading)}</Text> : null}
            <View style={styles.row}>
              {week.map((d) => {
                const inTrip = tripDates.has(d);
                const allDay = allDayItems(d, { days: p.days, places: p.places, entries: p.entries, today: p.today, defaultZone: p.trip.home_time_zone }, p.filters);
                // A date outside the trip is greyed, unless a deadline or payment falls on it.
                const faded = (!inTrip && !allDay.some((x) => x.kind === 'deadline')) || (placeDates !== null && !placeDates.has(d));
                const events = calEvents(d, p.entries, p.filters);
                const night = inTrip ? nightOf(d, p.days, p.entries) : null;
                const dayNum = Number(d.slice(8));
                return (
                  <View key={d} nativeID={inTrip ? `caldrop-${d}` : undefined} style={[styles.cell, faded && styles.faded]}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${d} in the Itinerary`}
                      onPress={() => p.onOpenDay(d)}
                      style={[styles.dn, d === p.today && styles.today, p.scopeDay?.date === d && styles.current]}
                    >
                      <Text style={styles.dnText}>{dayNum === 1 ? `${monthName(d).slice(0, 3)} 1` : dayNum}</Text>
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
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, overflow: 'hidden' },
  row: { flexDirection: 'row' },
  wd: { flex: 1, textAlign: 'center', fontFamily: font.family, fontSize: 11, fontWeight: '700', color: colors.mute, paddingVertical: 6, backgroundColor: colors.hover },
  month: { fontFamily: font.family, fontSize: 14, fontWeight: '700', color: colors.ink, paddingHorizontal: space.sm, paddingVertical: 6, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  cell: { flex: 1, minWidth: 0, minHeight: 110, padding: 3, gap: 3, borderTopWidth: 1, borderLeftWidth: 1, borderColor: colors.line },
  faded: { opacity: 0.45 },
  dn: { alignSelf: 'flex-start', minWidth: 28, minHeight: 28, paddingHorizontal: 4, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dnText: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.ink },
  today: { backgroundColor: calColors.today },
  current: { backgroundColor: colors.accentTint },
  more: { paddingHorizontal: space.xs, minHeight: 22, justifyContent: 'center' },
  moreText: { fontFamily: font.family, fontSize: 11, color: colors.accent, fontWeight: '600' },
});
