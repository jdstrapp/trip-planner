// The iPhone Itinerary (V3.2, change request 24; reference: the owner's TripIt screenshot).
// The whole trip day by day: type symbol, name, time (padlock fixed, ~ planned), address and a
// Booked tag with the confirmation number. Tapping an entry opens it on the map. Works from the
// offline copy.
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useRef } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import type { Entry } from '@/data/models';
import { formatDate } from '@/domain/dates';
import { deviceTimeZone, formatTime, type TimeFormat } from '@/domain/time';
import { offsetText } from '@/domain/zones';
import type { ItineraryDay, ItineraryRow } from './itinerary';
import { itineraryStart, typeSymbol } from './itinerary';
import { t } from './theme';

type Item = ItineraryRow | { key: string; empty: true };

export function ItineraryView({
  days,
  today,
  format,
  search,
  topInset,
  bottomInset,
  undated = [],
  onOpen,
}: {
  days: ItineraryDay[];
  today: string;
  format: TimeFormat;
  search: string;
  topInset: number;
  bottomInset: number;
  /** Booked entries with no date yet: a last section, shown only when there are some (change request 40). */
  undated?: Entry[];
  onOpen: (e: Entry, date: string) => void;
}) {
  const list = useRef<SectionList<Item, { title: string; date: string; data: Item[] }>>(null);
  const q = search.trim().toLowerCase();
  const sections = days
    .map((d) => {
      const rows = q ? d.rows.filter((r) => r.entry.title.toLowerCase().includes(q) || (r.entry.local_name ?? '').toLowerCase().includes(q)) : d.rows;
      return {
        title: formatDate(d.day.date, { weekday: true }),
        date: d.day.date,
        data: rows.length ? (rows as Item[]) : q ? [] : [{ key: `${d.day.id}-empty`, empty: true as const }],
      };
    })
    .filter((s) => s.data.length);
  const loose: ItineraryRow[] = undated
    .filter((e) => !q || e.title.toLowerCase().includes(q) || (e.local_name ?? '').toLowerCase().includes(q))
    .map((entry) => ({ key: `${entry.id}-undated`, entry, kind: 'event', time: null, zone: null, arrive: null, fixed: false, booked: true }));
  if (loose.length) sections.push({ title: 'Booked, no date yet', date: '', data: loose });
  const start = q
    ? 0
    : itineraryStart(
        days.map((d) => d.day),
        today,
      );
  const phoneZone = deviceTimeZone();

  // Open on today (or the first day).
  useEffect(() => {
    if (!start) return;
    const id = setTimeout(
      () =>
        list.current?.scrollToLocation({
          sectionIndex: start,
          itemIndex: 0,
          viewOffset: 0,
          animated: false,
        }),
      200,
    );
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const zoneNote = (zone: string | null, date: string) => {
    if (!zone) return '';
    const z = offsetText(zone, date);
    return z === offsetText(phoneZone, date) ? '' : ` ${z}`;
  };

  const row = (r: ItineraryRow, date: string) => {
    const e = r.entry;
    const time = (hhmm: string) => `${r.fixed ? '' : '~'}${formatTime(hhmm, format)}`;
    const tr = e.transport;
    const lines: string[] = [];
    if (r.kind === 'check-in') {
      lines.push(`${r.policy !== undefined && r.policy !== null ? 'Arrive' : 'Check in'}${r.time ? ` ${time(r.time)}` : ''}`);
      if (r.policy) lines.push(`Check-in from ${formatTime(r.policy.slice(0, 5), format)}`);
    }
    else if (r.kind === 'check-out') {
      lines.push(`${r.policy ? 'Leave' : 'Check out'}${r.time ? ` ${time(r.time)}` : ''}`);
      if (r.policy) lines.push(`Check-out by ${formatTime(r.policy.slice(0, 5), format)}`);
    }
    else if (r.kind === 'journey') {
      if (tr?.origin || tr?.destination) lines.push(`${tr?.origin ?? '?'} → ${tr?.destination ?? '?'}${tr?.provider_number ? ` · ${tr.provider_number}` : ''}`);
      if (r.time) lines.push(`Depart ${time(r.time)}${zoneNote(r.zone, date)}`);
      if (r.arrive)
        lines.push(`Arrive ${formatTime(r.arrive.time, format)}${zoneNote(r.arrive.zone, r.arrive.date)}${r.arrive.date !== date ? ` (${formatDate(r.arrive.date)})` : ''}`);
    } else if (r.time) lines.push(`${time(r.time)}${zoneNote(r.zone, date)}`);
    const english = e.address_lookup?.google || e.address;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityHint="Opens it on the map"
        onPress={() => onOpen(e, date)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={styles.rail}>
          <View style={styles.line} />
          <View style={styles.icon}>
            <SymbolView name={typeSymbol(e) as SFSymbol} size={18} tintColor={t.ink} accessibilityLabel={e.type} />
          </View>
        </View>
        <View style={styles.body}>
          {r.booked ? (
            <View style={styles.booked}>
              <Text style={styles.bookedText}>
                Booked
                {e.booking?.confirmation_number ? ` · ${e.booking.confirmation_number}` : ''}
              </Text>
            </View>
          ) : e.booking_status === 'to_book' ? (
            <Text style={styles.toBook}>To book</Text>
          ) : null}
          <Text style={styles.title}>{e.title}</Text>
          {lines.map((l, i) => (
            <View key={l} style={styles.timeLine}>
              {i === 0 && r.fixed && (r.time || r.kind === 'journey') ? <SymbolView name="lock.fill" size={12} tintColor={t.sub} accessibilityLabel="Fixed time" /> : null}
              <Text style={styles.time}>{l}</Text>
            </View>
          ))}
          {e.local_address || e.local_name ? (
            <Text style={styles.address} numberOfLines={2}>
              {[e.local_name, e.local_address].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
          {english && r.kind !== 'journey' ? (
            <Text style={styles.english} numberOfLines={2}>
              {english}
            </Text>
          ) : null}
        </View>
      </Pressable>
    );
  };

  return (
    <SectionList
      ref={list}
      sections={sections}
      keyExtractor={(i) => i.key}
      stickySectionHeadersEnabled
      style={styles.page}
      contentContainerStyle={{
        paddingTop: topInset,
        paddingBottom: bottomInset + 24,
      }}
      onScrollToIndexFailed={() => undefined}
      ListEmptyComponent={<Text style={styles.empty}>{q ? 'Nothing matches.' : 'Nothing scheduled yet.'}</Text>}
      renderSectionHeader={({ section }) => (
        <Text style={[styles.heading, section.date === today && styles.headingToday]}>
          {section.title.toUpperCase()}
          {section.date === today ? ' · TODAY' : ''}
        </Text>
      )}
      renderItem={({ item, section }) => ('empty' in item ? <Text style={styles.empty}>Nothing scheduled</Text> : row(item, section.date))}
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: t.bg },
  heading: {
    color: t.sub,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
    backgroundColor: t.panel,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  headingToday: { color: t.blue },
  row: { flexDirection: 'row', paddingRight: 16, minHeight: 64 },
  pressed: { backgroundColor: t.line },
  rail: { width: 56, alignItems: 'center' },
  line: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: t.line },
  icon: {
    marginTop: 12,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.chip,
  },
  body: {
    flex: 1,
    paddingVertical: 12,
    gap: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.line,
  },
  booked: {
    alignSelf: 'flex-start',
    backgroundColor: t.greenTint,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 2,
  },
  bookedText: { color: t.green, fontSize: 13, fontWeight: '800' },
  toBook: { color: t.amber, fontSize: 13, fontWeight: '800' },
  title: { color: t.ink, fontSize: 17, fontWeight: '700' },
  timeLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  time: { color: t.ink, fontSize: 15, fontWeight: '600' },
  address: { color: t.sub, fontSize: 15 },
  english: { color: t.mute, fontSize: 13 },
  empty: {
    color: t.mute,
    fontSize: 15,
    paddingHorizontal: 56,
    paddingVertical: 10,
  },
});
