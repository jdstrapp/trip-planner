// Agenda: chronological, including deadlines and payments with overdue and due-soon states.
// Times are shown in each entry's own (provider) time zone.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { agendaDates, allDayItems, calEvents, nightOf, type AllDayItem } from '@/domain/calendar';
import { formatDate } from '@/domain/dates';
import { formatTime, zoneLabel } from '@/domain/time';
import { calColors, colors, font, space } from '@/theme/tokens';
import { eventLabel, toneStyle, type CalendarProps } from './parts';

export function AgendaList(p: CalendarProps) {
  const dates = agendaDates(p.days, p.entries, p.filters, p.today, p.trip.home_time_zone);
  const tripDates = new Set(p.days.map((d) => d.date));
  if (!dates.length) return <Text style={styles.quiet}>Nothing to show. Set exact trip dates, or change the filters.</Text>;

  return (
    <View style={{ gap: space.lg }}>
      {dates.map((d) => {
        const inTrip = tripDates.has(d);
        const place = p.places.find((pl) => p.days.find((x) => x.date === d)?.place_id === pl.id);
        const allDay = allDayItems(d, { days: p.days, places: p.places, entries: p.entries, today: p.today, defaultZone: p.trip.home_time_zone }, p.filters);
        const events = calEvents(d, p.entries, p.filters);
        const night = inTrip ? nightOf(d, p.days, p.entries) : null;
        const rows: React.ReactNode[] = [];
        allDay.forEach((x, k) => rows.push(<AllDayRow key={`a${k}`} item={x} p={p} />));
        events.forEach((ev) =>
          rows.push(
            <Row
              key={`e${ev.entry.id}${ev.label}`}
              time={`${eventLabel(ev, p.format)} ${zoneLabel(ev.entry.transport?.departure_time_zone ?? ev.entry.start_time_zone ?? p.trip.home_time_zone)}`}
              title={ev.entry.title}
              sub={[ev.entry.type, ev.entry.booking_status === 'to_book' && !ev.entry.parent_entry_id ? 'To book' : ev.entry.booking_status === 'booked' ? 'Booked' : ''].filter(Boolean).join(' · ')}
              tone={toneStyle(ev.entry)}
              selected={ev.entry.id === p.selectedId}
              onPress={() => p.onSelect(ev.entry.id)}
            />,
          ),
        );
        if (night?.kind === 'missing') rows.push(<Row key="n" time="Night" title="No accommodation" sub="Nothing booked for this night" tone={calColors.missing} onPress={() => p.onOpenDay(d)} />);
        else if (night?.kind === 'stay' && p.filters.alert === 'all')
          rows.push(
            <Row
              key="n"
              time="Night"
              title={night.entry.title}
              sub={night.inTour ? `Included in ${night.inTour.title}` : night.entry.booking_status === 'to_book' ? 'To book' : ''}
              tone={night.entry.booking_status === 'to_book' && !night.inTour ? calColors.to_book : calColors.stay}
              selected={night.entry.id === p.selectedId}
              onPress={() => p.onSelect(night.entry.id)}
            />,
          );
        if (!rows.length) return null;
        return (
          <View key={d} style={{ gap: space.xs }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${formatDate(d, { weekday: true })} hour by hour`} onPress={() => p.onOpenDay(d)} style={styles.dateHead}>
              <Text style={[styles.date, d === p.today && { color: colors.accent }]}>
                {formatDate(d, { weekday: true, year: true })}
                {d === p.today ? ' · Today' : ''}
              </Text>
              {place ? <Text style={styles.place}>{place.name}</Text> : !inTrip ? <Text style={styles.place}>Before or after the trip</Text> : null}
            </Pressable>
            <View style={styles.list}>{rows}</View>
          </View>
        );
      })}
    </View>
  );
}

function AllDayRow({ item, p }: { item: AllDayItem; p: CalendarProps }) {
  if (item.kind === 'missing') return <Row time="All day" title={item.text} sub="Missing" tone={calColors.missing} onPress={() => p.onOpenDay(item.date)} />;
  if (item.kind === 'deadline') {
    const d = item.item;
    const state = d.kind === 'pay' ? (d.status === 'paid' ? 'Paid' : d.status === 'overdue' ? 'Overdue' : d.status === 'due' ? 'Due soon' : 'Upcoming') : d.status === 'passed' ? 'Passed' : d.status === 'soon' ? 'Soon' : 'Upcoming';
    const kind = d.kind === 'pay' ? 'Payment' : d.kind === 'book_by' ? 'Book by' : 'Deadline';
    return (
      <Row
        time={d.time ? `${formatTime(d.time, p.format)}${d.zone ? ` ${zoneLabel(d.zone)}` : ''}` : 'All day'}
        title={`${kind}: ${d.what}${d.amount != null ? ` · ${d.amount} ${d.currency ?? ''}` : ''}`}
        sub={`${d.entry.title} · ${state}`}
        tone={d.status === 'overdue' || d.status === 'passed' ? calColors.missing : d.status === 'paid' ? calColors.booked : calColors.deadline}
        selected={d.entry.id === p.selectedId}
        onPress={() => p.onSelect(d.entry.id)}
      />
    );
  }
  return <Row time="All day" title={item.entry.title} sub={item.text} tone={toneStyle(item.entry)} selected={item.entry.id === p.selectedId} onPress={() => p.onSelect(item.entry.id)} />;
}

function Row({ time, title, sub, tone, selected, onPress }: { time: string; title: string; sub?: string; tone: { bg: string; border: string; ink: string }; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.row, hovered && { backgroundColor: colors.hover }, selected && styles.selected]}
    >
      <View style={[styles.bar, { backgroundColor: tone.border }]} />
      <Text style={styles.time}>{time}</Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        {sub ? <Text style={styles.sub}>{sub}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  quiet: { fontFamily: font.family, fontSize: 14, color: colors.mute },
  dateHead: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm, minHeight: 32 },
  date: { fontFamily: font.family, fontSize: 15, fontWeight: '700', color: colors.ink },
  place: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  list: { borderWidth: 1, borderColor: colors.line, borderRadius: 8, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48, paddingRight: space.md, borderTopWidth: 1, borderTopColor: colors.line, marginTop: -1 },
  selected: { backgroundColor: colors.accentTint },
  bar: { width: 4, alignSelf: 'stretch' },
  time: { width: 150, fontFamily: font.family, fontSize: 13, color: colors.mute },
  title: { fontFamily: font.family, fontSize: 14, fontWeight: '600', color: colors.ink },
  sub: { fontFamily: font.family, fontSize: 12, color: colors.mute },
});
