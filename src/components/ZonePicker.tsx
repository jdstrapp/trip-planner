// Time zone chooser: a short list of the zones that matter for this trip, plus a search over
// every zone by city or country. No long names to type.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { searchZones, type ZoneOption } from '@/domain/zones';
import { colors, font, space } from '@/theme/tokens';
import { Button, Field, MenuChip } from './ui';

type Props = {
  label: string;
  value: string;
  options: ZoneOption[];
  onChange: (zone: string) => void;
  /** Date the offsets are shown for (summer time). */
  date?: string | null;
  error?: string;
  hint?: string;
  /** A better zone the app worked out, offered as one tap. */
  suggestion?: { zone: string; text: string } | null;
  style?: StyleProp<ViewStyle>;
};

export function ZonePicker({ label, value, options, onChange, date, error, hint, suggestion, style }: Props) {
  const [query, setQuery] = useState<string | null>(null);
  const list = options.some((o) => o.value === value) || !value ? options : [...options, { value, label: value }];
  const results = query ? searchZones(query, date) : [];

  const pick = (z: string) => {
    onChange(z);
    setQuery(null);
  };

  return (
    <View style={[styles.wrap, style]}>
      <Text style={styles.label}>{label}</Text>
      {query === null ? (
        <MenuChip label={label} value={value} options={list} onChange={pick} extra={{ label: 'Other time zone…', onPress: () => setQuery('') }} />
      ) : (
        <View style={styles.search}>
          <Field label="Search by city or country" value={query} onChangeText={setQuery} autoFocus autoCapitalize="none" placeholder="e.g. Lisbon, Vietnam, New York" />
          {results.map((r) => (
            <Pressable key={r.value} accessibilityRole="button" onPress={() => pick(r.value)} style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.result, hovered && styles.hover]}>
              <Text style={styles.resultText}>{r.label}</Text>
            </Pressable>
          ))}
          {query && !results.length ? <Text style={styles.hint}>No time zone matches “{query}”.</Text> : null}
          <View style={{ alignSelf: 'flex-start' }}>
            <Button label="Cancel" variant="secondary" compact onPress={() => setQuery(null)} />
          </View>
        </View>
      )}
      {suggestion && suggestion.zone !== value ? (
        <View style={styles.suggest}>
          <Text style={styles.hint}>{suggestion.text}</Text>
          <Button label="Use it" variant="secondary" compact onPress={() => onChange(suggestion.zone)} />
        </View>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs, minWidth: 0 },
  label: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.ink },
  search: { gap: space.xs },
  result: { paddingVertical: 8, paddingHorizontal: space.md, borderRadius: 6, borderWidth: 1, borderColor: colors.line },
  hover: { backgroundColor: colors.hover },
  resultText: { fontFamily: font.family, fontSize: 14, color: colors.ink },
  suggest: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  hint: { fontFamily: font.family, fontSize: 12, color: colors.mute },
  error: { fontFamily: font.family, fontSize: 12, color: colors.red },
});
