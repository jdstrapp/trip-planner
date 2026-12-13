import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Place, TripDay } from '@/data/models';
import { dayShort, dayWord, shortRange } from '@/features/plan/itineraryRules';
import { colors, font, space, status, teal } from '@/theme/tokens';

export type Scope = { kind: 'trip' } | { kind: 'place'; id: string } | { kind: 'day'; id: string };

/**
 * The Days panel (change P, Dec 12, 2026): Whole trip, then the places with their days. It sets
 * the scope for every view and the map. The trip name and the way back are in the top banner.
 */
export function Sidebar({ places, days, scope, onScope }: { places: Place[]; days: TripDay[]; scope: Scope; onScope: (s: Scope) => void }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const selectedPlace =
    scope.kind === 'place' ? scope.id : scope.kind === 'day' ? days.find((d) => d.id === scope.id)?.place_id ?? null : null;
  const open = expanded ?? selectedPlace;
  const nights = Math.max(0, days.length - 1);
  const dayItem = (d: TripDay) => {
    const word = dayWord(days, days.indexOf(d));
    return (
      <Item
        key={d.id}
        indent
        label={`${dayShort(d.date)}${word ? ` · ${word}` : ''}`}
        warn={d.night_covered === false ? 'No stay' : undefined}
        on={scope.kind === 'day' && scope.id === d.id}
        onPress={() => onScope({ kind: 'day', id: d.id })}
      />
    );
  };

  return (
    <View style={styles.side}>
      <ScrollView contentContainerStyle={{ paddingBottom: space.xl, gap: 1 }}>
        <Item label="Whole trip" sub={days.length ? `${nights} ${nights === 1 ? 'night' : 'nights'}` : undefined} on={scope.kind === 'trip'} strong onPress={() => onScope({ kind: 'trip' })} />
        {places.map((p) => {
          const placeDays = days.filter((d) => d.place_id === p.id);
          const isOpen = open === p.id;
          const on = selectedPlace === p.id;
          return (
            <View key={p.id} style={{ gap: 1 }}>
              <Item
                label={p.name}
                sub={`${shortRange(p.first_day, p.last_day)} · ${p.night_count}n`}
                on={scope.kind === 'place' && scope.id === p.id}
                inPlace={on && scope.kind === 'day'}
                strong
                onPress={() => {
                  // Clicking the selected place again folds its days away.
                  if (scope.kind === 'place' && scope.id === p.id && isOpen) setExpanded('');
                  else {
                    setExpanded(p.id);
                    onScope({ kind: 'place', id: p.id });
                  }
                }}
              />
              {isOpen ? placeDays.map(dayItem) : null}
            </View>
          );
        })}
        {!places.length && days.length ? days.map(dayItem) : null}
        {!days.length ? <Text style={styles.note}>Set exact dates to see places and days.</Text> : null}
        {days.length && !places.length ? <Text style={styles.note}>Add Planned stays to see places.</Text> : null}
      </ScrollView>
    </View>
  );
}

function Item({
  label,
  sub,
  on,
  onPress,
  indent,
  warn,
  strong,
  inPlace,
}: {
  label: string;
  sub?: string;
  on: boolean;
  onPress: () => void;
  indent?: boolean;
  warn?: string;
  strong?: boolean;
  /** The place of the selected day: marked, not filled. */
  inPlace?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={[label, sub, warn].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.item,
        indent && styles.indent,
        hovered && !on && styles.itemHover,
        pressed && !on && styles.itemPress,
        inPlace && styles.itemIn,
        on && styles.itemOn,
      ]}
    >
      <Text style={[styles.itemText, strong && styles.strong, on && styles.textOn]} numberOfLines={1}>
        {label}
        {sub ? <Text style={[styles.sub, on && styles.subOn]}>{`  ·  ${sub}`}</Text> : null}
      </Text>
      {warn ? <Text style={styles.warn}>{warn}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  side: { flex: 1, backgroundColor: colors.side, paddingHorizontal: space.sm, paddingTop: space.md },
  item: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, paddingHorizontal: space.sm, borderRadius: 6 },
  indent: { paddingLeft: space.xl, minHeight: 30 },
  itemHover: { backgroundColor: colors.sideHover },
  itemPress: { backgroundColor: colors.sidePress },
  itemIn: { backgroundColor: colors.sideHover },
  itemOn: { backgroundColor: '#ffffff' },
  itemText: { fontFamily: font.family, fontSize: 13.5, color: colors.sideInk, flexShrink: 1 },
  strong: { fontWeight: '600' },
  textOn: { color: teal[900] },
  sub: { fontFamily: font.family, fontSize: 12, fontWeight: '400', color: colors.sideMute },
  subOn: { color: colors.mute },
  warn: { fontFamily: font.family, fontSize: 11, color: status.toBook[300], fontWeight: '700' },
  note: { fontFamily: font.family, fontSize: 13, color: colors.sideMute, padding: space.sm },
});
