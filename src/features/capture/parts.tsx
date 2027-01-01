// Buttons and fields shared by What's this?, the journal and the share screen (V3.4).
import { SymbolView, type SFSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { PHONE_KINDS } from '@/domain/entryTypes';
import { typeIcon } from '@/features/travel/itinerary';
import { Tap } from '@/features/travel/Tap';
import { TripMenu, type TripMenuItem } from '@/features/travel/TripMenu';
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

export function Field({ label, icon, ...props }: { label: string; icon?: SFSymbol } & TextInputProps) {
  return (
    <View style={{ gap: 4 }}>
      <Label icon={icon}>{label}</Label>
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

/** A small button in a card or a list: always an icon with its text. */
export function Act({ icon, label, onPress, danger, disabled, link, spoken }: { icon: SFSymbol; label: string; onPress: () => void; danger?: boolean; disabled?: boolean; link?: boolean; spoken?: string }) {
  const ink = danger ? t.red : t.blue;
  return (
    <Tap accessibilityRole={link ? 'link' : 'button'} accessibilityLabel={spoken ?? label} disabled={disabled} onPress={onPress} style={[styles.act, disabled && { opacity: 0.5 }]}>
      <SymbolView name={icon} size={17} tintColor={ink} />
      <Text style={[styles.link, { color: ink, flexShrink: 1 }]}>{label}</Text>
    </Tap>
  );
}

/** A line of text that starts with an icon. */
export function Line({ icon, children, strong }: { icon: SFSymbol; children: ReactNode; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <View style={styles.lineIcon}>
        <SymbolView name={icon} size={16} tintColor={t.sub} />
      </View>
      <Text style={[strong ? styles.text : styles.sub, { flex: 1 }]}>{children}</Text>
    </View>
  );
}

/** The name of a field or a choice, with its icon. */
export function Label({ icon, children }: { icon?: SFSymbol; children: ReactNode }) {
  return (
    <View style={styles.labelRow}>
      {icon ? <SymbolView name={icon} size={14} tintColor={t.sub} /> : null}
      <Text style={styles.label}>{children}</Text>
    </View>
  );
}

/** A rating as five stars. */
export function Stars({ rating }: { rating: number }) {
  return (
    <View accessible accessibilityLabel={`${rating} of 5`} style={{ flexDirection: 'row', gap: 3 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <SymbolView key={n} name={n <= rating ? 'star.fill' : 'star'} size={17} tintColor={n <= rating ? t.ink : t.sub} />
      ))}
    </View>
  );
}

/** One row that shows what is chosen and opens a menu of the rest (change request 99). */
export function MenuRow({ label, value, icon, items }: { label: string; value: string; icon?: SFSymbol; items: TripMenuItem[] }) {
  return (
    <TripMenu items={items}>
      <View accessible accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityHint="Opens a menu" style={styles.menuRow}>
        {icon ? <SymbolView name={icon} size={18} tintColor={t.ink} /> : null}
        <Text style={[styles.text, { flex: 1 }]} numberOfLines={1}>
          {value}
        </Text>
        <SymbolView name="chevron.up.chevron.down" size={14} tintColor={t.blue} />
      </View>
    </TripMenu>
  );
}

/** The kind of a new place. A guess outside the six (a tour, say) is offered too. */
export function KindRow({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const kinds: { value: string; label: string }[] = PHONE_KINDS.some((k) => k.value === value) ? [...PHONE_KINDS] : [...PHONE_KINDS, { value, label: value }];
  return (
    <MenuRow
      label="Kind"
      value={kinds.find((k) => k.value === value)!.label}
      icon={typeIcon(value) as SFSymbol}
      items={kinds.map((k) => ({ id: k.value, label: k.label, icon: typeIcon(k.value), on: k.value === value, run: () => onPick(k.value) }))}
    />
  );
}

export const styles = StyleSheet.create({
  btn: { minHeight: 48, borderRadius: 24, paddingHorizontal: 18, backgroundColor: t.chip, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnOn: { backgroundColor: t.blue },
  btnText: { fontSize: 17, fontWeight: '700' },
  label: { color: t.sub, fontSize: 13, fontWeight: '600' },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  act: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingRight: 6 },
  line: { flexDirection: 'row', gap: 8 },
  lineIcon: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  menuRow: { minHeight: 48, borderRadius: 14, paddingHorizontal: 14, backgroundColor: t.chip, flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: t.border, backgroundColor: t.panel, color: t.ink, paddingHorizontal: 14, paddingVertical: 10, fontSize: 17 },
  tall: { minHeight: 84, textAlignVertical: 'top' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: t.chip, justifyContent: 'center' },
  chipOn: { backgroundColor: t.blue },
  chipText: { color: t.ink, fontSize: 15, fontWeight: '600' },
  chipTextOn: { color: t.onBlue },
  photo: { width: '100%', height: 240, borderRadius: 16, backgroundColor: t.chip },
  row: { flexDirection: 'row', gap: 8 },
  title: { color: t.ink, fontSize: 22, fontWeight: '800' },
  text: { color: t.ink, fontSize: 17, lineHeight: 23 },
  sub: { color: t.sub, fontSize: 15, lineHeight: 20 },
  note: { color: t.mute, fontSize: 13, lineHeight: 18 },
  error: { color: t.red, fontSize: 15, lineHeight: 21 },
  link: { color: t.blue, fontSize: 15, fontWeight: '600' },
});
