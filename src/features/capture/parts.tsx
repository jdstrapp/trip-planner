// Buttons and fields shared by What's this?, the journal and the share screen (V3.4).
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { Tap } from '@/features/travel/Tap';
import { t } from '@/features/travel/theme';

export function Btn({ label, icon, onPress, primary, danger, disabled, grow }: { label: string; icon?: SFSymbol; onPress: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; grow?: boolean }) {
  const ink = primary ? t.onBlue : danger ? t.red : t.ink;
  return (
    <Tap accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.btn, primary && styles.btnOn, grow && { flex: 1 }, disabled && { opacity: 0.5 }]}>
      {icon ? <SymbolView name={icon} size={17} tintColor={ink} /> : null}
      <Text style={[styles.btnText, { color: ink }]}>{label}</Text>
    </Tap>
  );
}

export function Field({ label, ...props }: { label: string } & TextInputProps) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={t.mute} {...props} style={[styles.input, props.multiline && styles.tall]} />
    </View>
  );
}

/** A choice from a few: one is on. */
export function Pick<T extends string>({ options, value, onPick }: { options: readonly { value: T; label: string }[]; value: T | null; onPick: (v: T) => void }) {
  return (
    <View style={styles.wrap}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Tap key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onPick(o.value)} style={[styles.chip, on && styles.chipOn]}>
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
          </Tap>
        );
      })}
    </View>
  );
}

/** Kinds of place offered when a new one is added on the phone. */
export const NEW_TYPES = [
  { value: 'Restaurants', label: 'Restaurant' },
  { value: 'Cafés and treats', label: 'Café' },
  { value: 'Sites', label: 'Sight' },
  { value: 'Museums and galleries', label: 'Museum' },
  { value: 'Markets', label: 'Market' },
  { value: 'Shopping', label: 'Shop' },
  { value: 'Nature and walks', label: 'Nature' },
  { value: 'Activities', label: 'Activity' },
] as const;
export type NewType = (typeof NEW_TYPES)[number]['value'];

export const styles = StyleSheet.create({
  btn: { minHeight: 48, borderRadius: 24, paddingHorizontal: 18, backgroundColor: t.chip, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnOn: { backgroundColor: t.blue },
  btnText: { fontSize: 16, fontWeight: '700' },
  label: { color: t.sub, fontSize: 13, fontWeight: '600' },
  input: { minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel, color: t.ink, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16 },
  tall: { minHeight: 84, textAlignVertical: 'top' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: t.chip, justifyContent: 'center' },
  chipOn: { backgroundColor: t.blue },
  chipText: { color: t.ink, fontSize: 14, fontWeight: '600' },
  chipTextOn: { color: t.onBlue },
  photo: { width: '100%', height: 240, borderRadius: 16, backgroundColor: t.chip },
  row: { flexDirection: 'row', gap: 8 },
  title: { color: t.ink, fontSize: 22, fontWeight: '800' },
  text: { color: t.ink, fontSize: 16, lineHeight: 23 },
  sub: { color: t.sub, fontSize: 14, lineHeight: 20 },
  note: { color: t.mute, fontSize: 13, lineHeight: 18 },
  error: { color: t.red, fontSize: 15, lineHeight: 21 },
  link: { color: t.blue, fontSize: 15, fontWeight: '600' },
});
