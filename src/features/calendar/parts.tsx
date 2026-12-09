// Small calendar pieces: event chips, the night chip, the legend and the shared props.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Entry, Place, Trip, TripDay } from '@/data/models';
import { eventTone, type AllDayItem, type CalEvent, type Night } from '@/domain/calendar';
import type { Filters } from '@/domain/filters';
import { formatTime, type TimeFormat } from '@/domain/time';
import type { Move } from '@/features/calendar/moves';
import { calColors, colors, font, space } from '@/theme/tokens';

export type CalView = 'agenda' | 'day' | 'week' | 'month';

export type CalendarProps = {
  trip: Trip;
  days: TripDay[];
  places: Place[];
  entries: Entry[];
  format: TimeFormat;
  today: string;
  filters: Filters;
  onFilters: (f: Filters) => void;
  view: CalView;
  onView: (v: CalView) => void;
  date: string;
  onDate: (d: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Open a date hour by hour. */
  onOpenDay: (date: string) => void;
  onMove: (entry: Entry, move: Move) => void;
  onAddAt: (date: string, time: string) => void;
  scopePlace?: Place;
  scopeDay?: TripDay;
  onClearScope: () => void;
};

export const minutesText = (m: number, format: TimeFormat) =>
  formatTime(`${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, format);

export function toneStyle(e: Entry) {
  return calColors[eventTone(e)];
}

/** A compact event button (week, month, agenda, all-day band). */
export function Chip({
  title,
  label,
  tone,
  selected,
  onPress,
  dense,
}: {
  title: string;
  label?: string;
  tone: { bg: string; border: string; ink: string };
  selected?: boolean;
  onPress: () => void;
  dense?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[label, title].filter(Boolean).join(' ')}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={[styles.chip, dense && styles.dense, { backgroundColor: tone.bg, borderColor: tone.border }, selected && styles.selected]}
    >
      {label ? (
        <Text style={[styles.chipLabel, { color: tone.ink }]} numberOfLines={1}>
          {label}
        </Text>
      ) : null}
      <Text style={[styles.chipTitle, { color: tone.ink }]} numberOfLines={dense ? 1 : 2}>
        {title}
      </Text>
    </Pressable>
  );
}

export function eventLabel(ev: CalEvent, format: TimeFormat): string {
  const t = minutesText(ev.label === 'Ends' || ev.label === 'Arrives' ? ev.e : ev.s, format);
  return ev.label ? `${ev.label} ${t}` : t;
}

export function EventChip({ ev, format, selectedId, onSelect, dense }: { ev: CalEvent; format: TimeFormat; selectedId: string | null; onSelect: (id: string) => void; dense?: boolean }) {
  return <Chip title={ev.entry.title} label={eventLabel(ev, format)} tone={toneStyle(ev.entry)} selected={ev.entry.id === selectedId} onPress={() => onSelect(ev.entry.id)} dense={dense} />;
}

export function AllDayChip({ item, format, selectedId, onSelect, onOpenDay, dense }: { item: AllDayItem; format: TimeFormat; selectedId: string | null; onSelect: (id: string) => void; onOpenDay: (d: string) => void; dense?: boolean }) {
  switch (item.kind) {
    case 'missing':
      return <Chip title={item.text} label="Missing" tone={calColors.missing} onPress={() => onOpenDay(item.date)} dense={dense} />;
    case 'untimed':
    case 'span':
      return <Chip title={item.entry.title} label={item.text} tone={toneStyle(item.entry)} selected={item.entry.id === selectedId} onPress={() => onSelect(item.entry.id)} dense={dense} />;
    case 'deadline': {
      const d = item.item;
      const label = d.kind === 'pay' ? (d.status === 'paid' ? 'Paid' : d.status === 'overdue' ? 'Overdue' : d.status === 'due' ? 'Due soon' : 'Payment') : d.kind === 'book_by' ? 'Book by' : d.status === 'passed' ? 'Passed' : d.status === 'soon' ? 'Soon' : 'Deadline';
      const tone = d.status === 'overdue' || d.status === 'passed' ? calColors.missing : d.status === 'paid' ? calColors.booked : calColors.deadline;
      const time = d.time ? ` ${formatTime(d.time, format)}` : '';
      return (
        <Chip
          title={`${d.what}${d.amount != null ? ` ${d.amount} ${d.currency ?? ''}` : ''}: ${d.entry.title}`}
          label={`${label}${time}`}
          tone={tone}
          selected={d.entry.id === selectedId}
          onPress={() => onSelect(d.entry.id)}
          dense={dense}
        />
      );
    }
  }
}

export function NightChip({ night, selectedId, onSelect, onOpenDay, date, dense }: { night: Night; selectedId: string | null; onSelect: (id: string) => void; onOpenDay: (d: string) => void; date: string; dense?: boolean }) {
  if (night.kind === 'stay') {
    const e = night.entry;
    const label = night.inTour ? 'In tour' : e.booking_status === 'to_book' ? 'To book' : 'Night';
    return <Chip title={night.inTour ? `${e.title} · ${night.inTour.title}` : e.title} label={label} tone={e.booking_status === 'to_book' && !night.inTour ? calColors.to_book : calColors.stay} selected={e.id === selectedId} onPress={() => onSelect(e.id)} dense={dense} />;
  }
  if (night.kind === 'missing') return <Chip title="No accommodation" label="Missing" tone={calColors.missing} onPress={() => onOpenDay(date)} dense={dense} />;
  if (night.kind === 'trip_ends') return <Text style={styles.quiet}>Trip ends</Text>;
  return null;
}

/** Quiet legend for colours and bands (02-information-architecture §4). */
export function Legend({ view }: { view: CalView }) {
  const items: { label: string; bg: string; border: string }[] = [
    { label: 'Planned', ...calColors.plain },
    { label: 'Booked or in a tour', ...calColors.booked },
    { label: 'Stay', ...calColors.stay },
    { label: 'To book or a deadline', ...calColors.to_book },
    { label: 'Missing', ...calColors.missing },
  ];
  if (view === 'week' || view === 'day') {
    items.push({ label: 'Daytime', bg: calColors.sun, border: colors.line }, { label: 'Night', bg: calColors.moon, border: colors.line });
  }
  return (
    <View style={styles.legend} accessibilityLabel="Calendar key">
      {items.map((i) => (
        <View key={i.label} style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: i.bg, borderColor: i.border }]} />
          <Text style={styles.legendText}>{i.label}</Text>
        </View>
      ))}
      {view !== 'agenda' ? (
        <View style={styles.legendItem}>
          <View style={[styles.swatch, styles.selected]} />
          <Text style={styles.legendText}>Open in details</Text>
        </View>
      ) : null}
      {view === 'week' || view === 'month' ? <Text style={styles.legendText}>Grey date: today. Faded: outside the place or the trip.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3, minHeight: 32, justifyContent: 'center', alignSelf: 'stretch' },
  dense: { minHeight: 24, paddingVertical: 1 },
  selected: { borderColor: colors.ink, borderWidth: 2 },
  chipLabel: { fontFamily: font.family, fontSize: 11, fontWeight: '700' },
  chipTitle: { fontFamily: font.family, fontSize: 12 },
  quiet: { fontFamily: font.family, fontSize: 12, color: colors.mute },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'center', paddingTop: space.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swatch: { width: 14, height: 14, borderRadius: 3, borderWidth: 1 },
  legendText: { fontFamily: font.family, fontSize: 12, color: colors.mute },
});
