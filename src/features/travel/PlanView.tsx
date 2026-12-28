// Plan a time (change request 49): pick a day of the trip and, if wanted, a local time. Saving makes
// the entry Planned, as on the website; it then shows on that day and in the Itinerary, without the
// padlock (a time you chose, not a booked one). Unplan removes the date and keeps the star.
// The screen gives it a new key for each entry, so it starts from that entry's day and time.
import DateTimePicker from '@react-native-community/datetimepicker';
import { useRef, useState, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import type { Place, TripDay } from '@/data/models';
import { formatDate } from '@/domain/dates';
import { MenuPage } from './MenuScreens';
import { t } from './theme';
import { Tap } from './Tap';

const toHHMM = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const fromHHMM = (s: string) => new Date(2000, 0, 1, Number(s.slice(0, 2)), Number(s.slice(3, 5)));

export function PlanView({
  visible,
  title,
  days,
  places,
  date,
  time,
  planned,
  saving,
  onSave,
  onUnplan,
  onClose,
}: {
  visible: boolean;
  title: string;
  days: TripDay[];
  places: Place[];
  /** The day to start on: the entry's own date, else today or the trip's first day, whichever is later. */
  date: string | null;
  time: string | null;
  /** Whether the entry has a date now (offers Unplan). */
  planned: boolean;
  saving: boolean;
  onSave: (date: string, time: string | null) => void;
  onUnplan: () => void;
  onClose: () => void;
}) {
  const [day, setDay] = useState<string | null>(date);
  const [timed, setTimed] = useState(!!time);
  const [at, setAt] = useState(time ?? '19:00');
  // The list opens at the chosen day, not at the trip's first.
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const placeName = (d: TripDay) => places.find((p) => p.id === d.place_id)?.name ?? '';

  return (
    <MenuPage visible={visible} title={`Date · ${title}`} onClose={onClose}>
      <Text style={styles.head}>DAY</Text>
      <ScrollView ref={list} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
        {days.map((d) => {
          const on = d.date === day;
          return (
            <Tap
              key={d.id}
              onLayout={d.date === date ? (e) => list.current?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x - 60), animated: false }) : undefined}
              accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setDay(d.date)} style={[styles.day, on && styles.dayOn]}>
              <Text style={[styles.dayText, on && styles.dayTextOn]}>{formatDate(d.date, { weekday: true })}</Text>
              <Text style={[styles.daySub, on && styles.dayTextOn]} numberOfLines={1}>
                {placeName(d)}
              </Text>
            </Tap>
          );
        })}
      </ScrollView>

      <View style={styles.line}>
        <Text style={styles.label}>Time</Text>
        <Switch value={timed} onValueChange={setTimed} accessibilityLabel="Set a time" />
      </View>
      {timed ? (
        <DateTimePicker value={fromHHMM(at)} mode="time" display="spinner" minuteInterval={5} onChange={(_e, d) => d && setAt(toHHMM(d))} style={{ alignSelf: 'stretch' }} />
      ) : (
        <Text style={styles.note}>No time: it shows on that day without one.</Text>
      )}
      <Text style={styles.note}>Local time at the place. Planning books nothing.</Text>

      <Tap
        accessibilityRole="button"
        disabled={!day || saving}
        onPress={() => day && onSave(day, timed ? at : null)}
        style={[styles.primary, (!day || saving) && { opacity: 0.5 }]}
      >
        <Text style={styles.primaryText}>{saving ? 'Saving…' : 'Save'}</Text>
      </Tap>
      {planned ? (
        <Tap accessibilityRole="button" disabled={saving} onPress={onUnplan} style={styles.secondary}>
          <Text style={styles.secondaryText}>Remove date (keeps the star)</Text>
        </Tap>
      ) : null}
    </MenuPage>
  );
}

const styles = StyleSheet.create({
  head: { color: t.mute, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  days: { gap: 8 },
  day: { minHeight: 56, minWidth: 96, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: t.chip, justifyContent: 'center' },
  dayOn: { backgroundColor: t.blue },
  dayText: { color: t.ink, fontSize: 15, fontWeight: '700' },
  daySub: { color: t.sub, fontSize: 12, marginTop: 2, maxWidth: 120 },
  dayTextOn: { color: t.onBlue },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  label: { color: t.ink, fontSize: 17, fontWeight: '600' },
  note: { color: t.mute, fontSize: 13, lineHeight: 18 },
  primary: { minHeight: 50, borderRadius: 25, backgroundColor: t.blue, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  primaryText: { color: t.onBlue, fontSize: 17, fontWeight: '800' },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: t.red, fontSize: 16, fontWeight: '600' },
});
