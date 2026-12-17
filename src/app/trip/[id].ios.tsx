import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useEntries, useTimeFormat, useTrip } from '@/data/hooks';
import type { Entry } from '@/data/models';
import { formatDate } from '@/domain/dates';
import { BOOKING_LABEL } from '@/domain/entryTypes';
import { formatTime, utcToLocal, type TimeFormat } from '@/domain/time';
import { whenText } from '@/features/entries/present';
import { dayList } from '@/features/travel/dayList';
import { colors, font, space } from '@/theme/tokens';

/** Local start time on the row: a stay shows check-in, a journey its departure. */
function rowTime(e: Entry, format: TimeFormat): string {
  if (e.stay) return 'Stay';
  const t = e.transport;
  if (t?.departure_at && t.departure_time_zone) return formatTime(utcToLocal(t.departure_at, t.departure_time_zone).time, format);
  if (e.start_at && e.start_time_zone) return formatTime(utcToLocal(e.start_at, e.start_time_zone).time, format);
  return '';
}

/** iPhone trip (V3.0, read only): each day's entries in time order; tap one for its details. */
export default function TripIos() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const trip = useTrip(id);
  const entries = useEntries(id);
  const format = useTimeFormat();
  const [open, setOpen] = useState<string | null>(null);

  const sections = useMemo(() => {
    if (!trip.data || !entries.data) return [];
    return dayList(trip.data.days, trip.data.places, entries.data).map((s) => ({
      ...s,
      heading: s.date ? `${formatDate(s.date, { weekday: true })}${s.title ? ` · ${s.title}` : ''}` : s.title,
      data: s.entries,
    }));
  }, [trip.data, entries.data]);

  const details = (e: Entry) => {
    const lines: { label: string; value: string; url?: string }[] = [];
    const when = whenText(e, format);
    if (when) lines.push({ label: 'When', value: when });
    if (e.local_name || e.local_address) lines.push({ label: 'Local', value: [e.local_name, e.local_address].filter(Boolean).join('\n') });
    const addr = e.address_lookup?.google ?? e.address;
    if (addr) lines.push({ label: 'Address', value: addr });
    if (e.booking?.confirmation_number) lines.push({ label: 'Confirmation', value: e.booking.confirmation_number });
    if (e.phone) lines.push({ label: 'Phone', value: e.phone, url: `tel:${e.phone.replace(/[^\d+]/g, '')}` });
    if (e.website) lines.push({ label: 'Website', value: e.website.replace(/^https?:\/\//, ''), url: e.website });
    if (e.description) lines.push({ label: 'About', value: e.description });
    return (
      <View style={styles.details}>
        {lines.map((l) => (
          <Pressable key={l.label} disabled={!l.url} onPress={() => l.url && void Linking.openURL(l.url)} style={styles.line}>
            <Text style={styles.lineLabel}>{l.label}</Text>
            <Text style={[styles.lineValue, l.url ? styles.link : null]} selectable>
              {l.value}
            </Text>
          </Pressable>
        ))}
      </View>
    );
  };

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to trips" onPress={() => router.back()} style={styles.back} hitSlop={8}>
          <Text style={styles.backText}>‹ Trips</Text>
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {trip.data?.trip.name ?? ''}
        </Text>
      </View>
      {trip.isPending || entries.isPending ? <ActivityIndicator style={{ marginTop: space.xl }} color={colors.accent} accessibilityLabel="Loading the trip" /> : null}
      {trip.error || entries.error ? <Text style={styles.empty}>Could not load the trip: {(trip.error ?? entries.error)?.message}</Text> : null}
      <SectionList
        sections={sections}
        keyExtractor={(e) => e.id}
        stickySectionHeadersEnabled
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }}
        renderSectionHeader={({ section }) => <Text style={styles.heading}>{section.heading}</Text>}
        renderSectionFooter={({ section }) => (section.data.length ? null : <Text style={styles.empty}>Nothing planned</Text>)}
        renderItem={({ item: e }) => {
          const time = rowTime(e, format);
          const booking = e.booking_status === 'booked' || e.booking_status === 'to_book' ? BOOKING_LABEL[e.booking_status] : null;
          return (
            <View style={styles.rowWrap}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: open === e.id }}
                onPress={() => setOpen(open === e.id ? null : e.id)}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <Text style={styles.time}>{time}</Text>
                <View style={styles.rowText}>
                  <Text style={styles.name}>{e.title}</Text>
                  <Text style={styles.sub}>{[e.type, booking].filter(Boolean).join(' · ')}</Text>
                </View>
              </Pressable>
              {open === e.id ? details(e) : null}
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.hover },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: 44 },
  back: { minHeight: 44, justifyContent: 'center' },
  backText: { fontFamily: font.family, fontSize: 17, color: colors.accent },
  title: { flex: 1, fontFamily: font.family, fontSize: 17, fontWeight: '600', color: colors.ink },
  heading: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.mute, backgroundColor: colors.hover, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xs },
  rowWrap: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingHorizontal: space.lg, paddingVertical: space.sm },
  pressed: { backgroundColor: colors.hover },
  time: { width: 64, fontFamily: font.family, fontSize: 15, fontWeight: '600', color: colors.ink },
  rowText: { flex: 1 },
  name: { fontFamily: font.family, fontSize: 16, color: colors.ink },
  sub: { fontFamily: font.family, fontSize: 13, color: colors.mute, marginTop: 1 },
  details: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm },
  line: { gap: 1 },
  lineLabel: { fontFamily: font.family, fontSize: 12, color: colors.mute },
  lineValue: { fontFamily: font.family, fontSize: 15, color: colors.ink },
  link: { color: colors.accent },
  empty: { fontFamily: font.family, fontSize: 14, color: colors.mute, paddingHorizontal: space.lg, paddingVertical: space.sm },
});
