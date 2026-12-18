import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTrips } from '@/data/hooks';
import type { TripWithPlaces } from '@/data/models';
import { formatDateRange, todayIn } from '@/domain/dates';
import { deviceTimeZone } from '@/domain/time';
import { splitTrips } from '@/domain/trips';
import { useAuth } from '@/providers/AuthProvider';
import { colors, font, space } from '@/theme/tokens';
import { Tap } from '@/features/travel/Tap';

/** iPhone Trips (V3.0, read only): upcoming trips first, then past. Planning stays on the web. */
export default function TripsIos() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { signOut } = useAuth();
  const trips = useTrips();
  const today = todayIn(deviceTimeZone());
  const lists = useMemo(
    () =>
      splitTrips(
        (trips.data ?? []).filter((t) => !t.archived_at),
        today,
      ),
    [trips.data, today],
  );

  const row = (t: TripWithPlaces) => (
    <Tap
      key={t.id}
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/trip/[id]', params: { id: t.id } })}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text style={styles.name}>{t.name}</Text>
      <Text style={styles.sub}>
        {[t.exact_start_date && t.exact_end_date ? formatDateRange(t.exact_start_date, t.exact_end_date) : null, t.places.map((p) => p.name).join(', ')]
          .filter(Boolean)
          .join(' · ')}
      </Text>
    </Tap>
  );

  return (
    <ScrollView style={styles.page} contentContainerStyle={{ paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xl }}>
      <Text accessibilityRole="header" style={styles.title}>
        Trips
      </Text>
      {trips.isPending ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading trips" /> : null}
      {trips.error ? (
        <Tap onPress={() => trips.refetch()} style={styles.group}>
          <Text style={styles.error}>
            {trips.data ? 'Offline: showing the copy saved on this phone. Tap to try again.' : `Could not load your trips (${trips.error.message}). Tap to try again.`}
          </Text>
        </Tap>
      ) : null}
      {lists.upcoming.length ? (
        <>
          <Text style={styles.heading}>UPCOMING</Text>
          <View style={styles.group}>{lists.upcoming.map(row)}</View>
        </>
      ) : null}
      {lists.past.length ? (
        <>
          <Text style={styles.heading}>PAST</Text>
          <View style={styles.group}>{lists.past.map(row)}</View>
        </>
      ) : null}
      {trips.data && !trips.data.length ? <Text style={styles.note}>No trips yet. Plan one on the web.</Text> : null}
      <Text style={styles.note}>Read only for now: plan and edit in Trip Planner on the web.</Text>
      <Tap accessibilityRole="button" onPress={() => void signOut()} style={styles.signOut}>
        <Text style={styles.signOutText}>Sign out</Text>
      </Tap>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.hover },
  title: { fontFamily: font.family, fontSize: 32, fontWeight: '700', color: colors.ink, paddingHorizontal: space.lg, marginBottom: space.md },
  heading: { fontFamily: font.family, fontSize: 13, color: colors.mute, paddingHorizontal: space.xl, marginTop: space.lg, marginBottom: space.xs },
  group: { marginHorizontal: space.lg, borderRadius: 10, backgroundColor: colors.card, overflow: 'hidden' },
  row: {
    minHeight: 60,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    justifyContent: 'center',
  },
  pressed: { backgroundColor: colors.hover },
  name: { fontFamily: font.family, fontSize: 17, fontWeight: '600', color: colors.ink },
  sub: { fontFamily: font.family, fontSize: 14, color: colors.mute, marginTop: 2 },
  error: { fontFamily: font.family, fontSize: 15, color: colors.ink, padding: space.lg },
  note: { fontFamily: font.family, fontSize: 13, color: colors.mute, paddingHorizontal: space.xl, marginTop: space.lg },
  signOut: { marginHorizontal: space.lg, marginTop: space.xl, minHeight: 44, borderRadius: 10, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  signOutText: { fontFamily: font.family, fontSize: 17, color: colors.accent },
});
