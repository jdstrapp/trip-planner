import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppBar } from '@/components/AppBar';
import { Button, Notice, Segmented, text } from '@/components/ui';
import { useTrips } from '@/data/hooks';
import type { Trip } from '@/data/models';
import { todayIn } from '@/domain/dates';
import { deviceTimeZone } from '@/domain/time';
import { splitTrips } from '@/domain/trips';
import { TripCard } from '@/features/trips/TripCard';
import { TripEditor } from '@/features/trips/TripEditor';
import { getLastTrip, setLastTrip } from '@/lib/lastTrip';
import { colors, font, space } from '@/theme/tokens';

type Tab = 'upcoming' | 'past' | 'archived';

/** Trips home: the app always starts here (FR-02.4). */
export default function Trips() {
  const router = useRouter();
  const trips = useTrips();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [editing, setEditing] = useState<Trip | null | undefined>(undefined); // undefined = closed, null = new
  const today = todayIn(deviceTimeZone());
  const lastId = getLastTrip();

  const lists = useMemo(() => {
    const all = trips.data ?? [];
    const active = all.filter((t) => !t.archived_at);
    const { upcoming, past } = splitTrips(active, today);
    const archived = all.filter((t) => t.archived_at).sort((a, b) => a.name.localeCompare(b.name));
    return { upcoming, past, archived };
  }, [trips.data, today]);

  const shown = lists[tab];
  const open = (id: string) => {
    setLastTrip(id);
    router.push({ pathname: '/trip/[id]', params: { id } });
  };

  return (
    <View style={styles.shell}>
      <AppBar />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.head}>
          <Text accessibilityRole="header" style={styles.title}>
            Trips
          </Text>
          <Button label="+ Add trip" onPress={() => setEditing(null)} />
        </View>

        <Segmented<Tab>
          label="Trip timing"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'upcoming', label: `Upcoming${lists.upcoming.length ? ` (${lists.upcoming.length})` : ''}` },
            { value: 'past', label: `Past${lists.past.length ? ` (${lists.past.length})` : ''}` },
            ...(lists.archived.length ? [{ value: 'archived' as Tab, label: `Archived (${lists.archived.length})` }] : []),
          ]}
        />

        {trips.isPending ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading trips" /> : null}
        {trips.error ? (
          <View style={{ gap: space.sm }}>
            <Notice tone="error">{trips.error.message}</Notice>
            <Button label="Try again" variant="secondary" onPress={() => trips.refetch()} />
          </View>
        ) : null}

        {trips.data && !shown.length ? (
          <View style={styles.empty}>
            <Text style={text.body}>
              {tab === 'upcoming'
                ? trips.data.length
                  ? 'No upcoming trips.'
                  : 'No trips yet. Add your first trip to start planning.'
                : tab === 'past'
                  ? 'No past trips yet.'
                  : 'No archived trips.'}
            </Text>
          </View>
        ) : null}

        <View style={styles.grid}>
          {shown.map((t) => (
            <TripCard
              key={t.id}
              trip={t}
              today={today}
              lastOpened={t.id === lastId}
              onOpen={() => open(t.id)}
              onEdit={() => setEditing(t)}
            />
          ))}
        </View>
      </ScrollView>

      <TripEditor
        visible={editing !== undefined}
        trip={editing ?? null}
        onClose={() => setEditing(undefined)}
        onSaved={(id, created) => {
          if (created) open(id);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.hover },
  content: { padding: space.xl, gap: space.lg, maxWidth: 1100, width: '100%', alignSelf: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  title: { fontFamily: font.family, fontSize: 28, fontWeight: '700', color: colors.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg },
  empty: { padding: space.xl, borderRadius: 10, borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed', backgroundColor: colors.card },
});
