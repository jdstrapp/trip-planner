import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Place, Trip, TripDay } from '@/data/models';
import { formatDate } from '@/domain/dates';
import { colors, font, space, status, teal } from '@/theme/tokens';

export type Scope = { kind: 'trip' } | { kind: 'place'; id: string } | { kind: 'day'; id: string };

/** Sidebar chooses scope: whole trip, a place, or a day (02-information-architecture §2). */
export function Sidebar({
  trip,
  places,
  days,
  scope,
  onScope,
  onBack,
}: {
  trip: Trip;
  places: Place[];
  days: TripDay[];
  scope: Scope;
  onScope: (s: Scope) => void;
  onBack: () => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const selectedPlace =
    scope.kind === 'place' ? scope.id : scope.kind === 'day' ? days.find((d) => d.id === scope.id)?.place_id ?? null : null;
  const open = expanded ?? selectedPlace;

  return (
    <View style={styles.side}>
      <Pressable accessibilityRole="link" accessibilityLabel="Back to Trips" onPress={onBack} style={styles.back}>
        <Text style={styles.backText}>← Trips</Text>
      </Pressable>
      <Text accessibilityRole="header" style={styles.tripName} numberOfLines={2}>
        {trip.name}
      </Text>
      <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
        <Item label="Overview" on={scope.kind === 'trip'} onPress={() => onScope({ kind: 'trip' })} />
        {places.length ? <Text style={styles.heading}>Itinerary</Text> : null}
        {places.map((p) => {
          const placeDays = days.filter((d) => d.place_id === p.id);
          const isOpen = open === p.id;
          return (
            <View key={p.id}>
              <Item
                label={p.name}
                sub={`${formatDate(p.first_day)} – ${formatDate(p.last_day)} · ${p.night_count} ${p.night_count === 1 ? 'night' : 'nights'}`}
                on={scope.kind === 'place' && scope.id === p.id}
                onPress={() => {
                  // Clicking the selected place again collapses its days.
                  if (scope.kind === 'place' && scope.id === p.id && isOpen) setExpanded('');
                  else {
                    setExpanded(p.id);
                    onScope({ kind: 'place', id: p.id });
                  }
                }}
              />
              {isOpen
                ? placeDays.map((d) => (
                    <Item
                      key={d.id}
                      indent
                      label={formatDate(d.date, { weekday: true })}
                      warn={d.night_covered === false ? 'No stay' : undefined}
                      on={scope.kind === 'day' && scope.id === d.id}
                      onPress={() => onScope({ kind: 'day', id: d.id })}
                    />
                  ))
                : null}
            </View>
          );
        })}
        {!places.length && days.length ? (
          <>
            <Text style={styles.heading}>Days</Text>
            {days.map((d) => (
              <Item
                key={d.id}
                indent
                label={formatDate(d.date, { weekday: true })}
                warn={d.night_covered === false ? 'No stay' : undefined}
                on={scope.kind === 'day' && scope.id === d.id}
                onPress={() => onScope({ kind: 'day', id: d.id })}
              />
            ))}
          </>
        ) : null}
        {!days.length ? <Text style={styles.note}>Set exact dates to see places and days.</Text> : null}
        {days.length && !places.length ? <Text style={styles.note}>Add Planned stays to see places.</Text> : null}
      </ScrollView>
    </View>
  );
}

function Item({ label, sub, on, onPress, indent, warn }: { label: string; sub?: string; on: boolean; onPress: () => void; indent?: boolean; warn?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={[label, sub, warn].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.item, indent && styles.indent, hovered && styles.itemHover, pressed && styles.itemPress, on && styles.itemOn]}
    >
      <View style={styles.itemLine}>
        <Text style={[styles.itemText, on && { fontWeight: '700' }]} numberOfLines={1}>
          {label}
        </Text>
        {warn ? <Text style={styles.warn}>{warn}</Text> : null}
      </View>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  side: { flex: 1, backgroundColor: colors.side, paddingHorizontal: space.sm, paddingTop: space.sm },
  back: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.sm },
  backText: { fontFamily: font.family, fontSize: 14, color: teal[100], fontWeight: '600' },
  tripName: { fontFamily: font.family, fontSize: 18, fontWeight: '700', color: colors.sideInk, paddingHorizontal: space.sm, paddingBottom: space.md },
  heading: { fontFamily: font.family, fontSize: 11, fontWeight: '700', color: colors.sideMute, textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: space.sm, paddingTop: space.lg, paddingBottom: space.xs },
  item: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.sm, borderRadius: 6 },
  indent: { paddingLeft: space.xl, minHeight: 36 },
  itemHover: { backgroundColor: colors.sideHover },
  itemPress: { backgroundColor: colors.sidePress },
  itemOn: { backgroundColor: colors.sidePress },
  itemLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  itemText: { fontFamily: font.family, fontSize: 14, color: colors.sideInk, flexShrink: 1 },
  sub: { fontFamily: font.family, fontSize: 12, color: colors.sideMute },
  warn: { fontFamily: font.family, fontSize: 11, color: status.toBook[300], fontWeight: '700' },
  note: { fontFamily: font.family, fontSize: 13, color: colors.sideMute, padding: space.sm },
});
