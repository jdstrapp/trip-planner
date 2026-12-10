// Calendar tab: Agenda, Day, Week and Month (02-information-architecture §4, 05-feature-specification §8).
// Filters are shared by all four views and kept while the app is open.
import { Platform, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { IconButton, Notice, Segmented } from '@/components/ui';
import { mondayOf } from '@/domain/calendar';
import { addDays, formatDate, formatDateRange, monthName } from '@/domain/dates';
import { typeOptions } from '@/domain/filters';
import { FilterBar } from '@/features/plan/FilterBar';
import { LinkButton, ScopeChip } from '@/features/plan/shared';
import { colors, font, space } from '@/theme/tokens';
import { AgendaList } from './AgendaList';
import { DayGrid } from './DayGrid';
import { MonthGrid } from './MonthGrid';
import { Legend, type CalendarProps, type CalView } from './parts';
import { WeekGrid } from './WeekGrid';

const VIEWS: { value: CalView; label: string }[] = [
  { value: 'agenda', label: 'Agenda' },
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];

function shiftMonth(date: string, by: number): string {
  const [y, m] = date.split('-').map(Number);
  const t = y * 12 + (m - 1) + by;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`;
}

export function CalendarView(p: CalendarProps & { onEditTrip: () => void }) {
  const { view, date, days } = p;
  if (!days.length) {
    return (
      <View style={{ gap: space.md }}>
        <Text accessibilityRole="header" style={styles.title}>
          Calendar
        </Text>
        <Notice tone="info">Set exact trip dates to see the calendar.</Notice>
        <LinkButton label="Set dates" onPress={p.onEditTrip} />
      </View>
    );
  }

  const title =
    view === 'agenda'
      ? 'Agenda'
      : view === 'day'
        ? formatDate(date, { weekday: true, year: true })
        : view === 'week'
          ? `Week of ${formatDateRange(mondayOf(date), addDays(mondayOf(date), 6))}`
          : `${monthName(Number(date.slice(5, 7)))} ${date.slice(0, 4)}`;
  const dayPlace = view === 'day' ? p.places.find((pl) => days.find((d) => d.date === date)?.place_id === pl.id) : undefined;
  // Calendar Day names the place in plain text; Agenda, Week and Month show a scope chip.
  const chip = view !== 'day' ? (p.scopeDay ? formatDate(p.scopeDay.date, { weekday: true }) : p.scopePlace?.name) : undefined;
  const step = (dir: -1 | 1) => p.onDate(view === 'day' ? addDays(date, dir) : view === 'week' ? addDays(date, 7 * dir) : shiftMonth(date, dir));
  const unit = view === 'day' ? 'day' : view === 'week' ? 'week' : 'month';

  return (
    <View style={{ gap: space.md }}>
      {/* Stays at the top while the calendar scrolls, so ‹ › and the views are always in reach. */}
      <View style={[styles.head, Platform.OS === 'web' ? stickyTop : null]}>
        <View style={styles.titleLine}>
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          {dayPlace ? <Text style={styles.place}>{dayPlace.name}</Text> : null}
          {chip ? <ScopeChip label={chip} onClear={p.onClearScope} /> : null}
        </View>
        <View style={styles.controls}>
          <Segmented label="Calendar view" value={view} options={VIEWS} onChange={p.onView} />
          {view !== 'agenda' ? (
            <View style={styles.nav}>
              <IconButton label={`Previous ${unit}`} glyph="‹" onPress={() => step(-1)} />
              <LinkButton label="Trip start" onPress={() => p.onDate(days[0].date)} />
              <IconButton label={`Next ${unit}`} glyph="›" onPress={() => step(1)} />
            </View>
          ) : null}
        </View>
      </View>
      <FilterBar view="calendar" value={p.filters} onChange={p.onFilters} types={typeOptions(p.entries)} />
      <Text style={styles.hint}>Missing nights and travel always show. Click a date to see it hour by hour.</Text>

      {view === 'agenda' ? <AgendaList {...p} /> : view === 'day' ? <DayGrid {...p} /> : view === 'week' ? <WeekGrid {...p} /> : <MonthGrid {...p} />}

      <Legend view={view} />
    </View>
  );
}

// React Native's types do not list CSS sticky positioning; React Native Web passes it through.
const stickyTop = { position: 'sticky', top: 0, zIndex: 20 } as unknown as ViewStyle;

const styles = StyleSheet.create({
  head: { gap: space.sm, backgroundColor: colors.bg, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.line },
  titleLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.md },
  title: { fontFamily: font.family, fontSize: 24, fontWeight: '700', color: colors.ink },
  place: { fontFamily: font.family, fontSize: 15, color: colors.mute },
  controls: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.md, justifyContent: 'space-between' },
  nav: { flexDirection: 'row', alignItems: 'center' },
  hint: { fontFamily: font.family, fontSize: 12, color: colors.mute },
});
