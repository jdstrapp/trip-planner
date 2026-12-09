import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, font, space, touchTarget } from '@/theme/tokens';
import { AiDot } from './ui';

/** Web date input: the browser's date picker, value as YYYY-MM-DD. (Times are typed, never picked.) */
export function DateField({
  label,
  value,
  onChange,
  error,
  hint,
  aiFilled,
  style,
}: {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  error?: string;
  hint?: string;
  aiFilled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.field, style]}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        {aiFilled ? <AiDot /> : null}
      </View>
      <input
        type="date"
        aria-label={label}
        aria-invalid={!!error}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        style={{
          minHeight: touchTarget,
          boxSizing: 'border-box',
          border: `1px solid ${error ? colors.red : colors.line}`,
          borderRadius: 8,
          padding: `0 ${space.md}px`,
          fontFamily: font.family,
          fontSize: 15,
          color: colors.ink,
          background: colors.card,
          width: '100%',
        }}
      />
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
  field: { gap: space.xs, minWidth: 0 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.ink },
  error: { fontFamily: font.family, fontSize: 13, color: colors.red },
  hint: { fontFamily: font.family, fontSize: 12, color: colors.mute },
});
