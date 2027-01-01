// Rows for Settings and the Edit page (change requests 105 and 110), as in the iPhone's own Settings:
// a rounded group of rows, each with an icon, a name and the current value.
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Children, isValidElement, type ReactNode } from 'react';
import { StyleSheet, Switch, Text, View, type ColorValue } from 'react-native';

import { Head } from './MenuScreens';
import { Tap } from './Tap';
import { TripMenu } from './TripMenu';
import { t } from './theme';

/** A heading, the rows in one block with thin lines between them, and a short note under it. */
export function Group({ icon, title, note, children }: { icon?: SFSymbol; title: string; note?: string | null; children: ReactNode }) {
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={{ gap: 6 }}>
      <Head icon={icon}>{title}</Head>
      <View style={styles.group}>
        {rows.map((r, i) => (
          <View key={r.key ?? i} style={i > 0 && styles.line}>
            {r}
          </View>
        ))}
      </View>
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

/** The inside of a row: icon, name, then its value or control on the right. */
export function Inside({ icon, label, value, end, ink }: { icon?: SFSymbol; label: string; value?: string; end?: ReactNode; ink?: ColorValue }) {
  return (
    <View style={styles.row}>
      {icon ? (
        <View style={styles.icon}>
          <SymbolView name={icon} size={19} tintColor={ink ?? t.blue} />
        </View>
      ) : null}
      <Text style={[styles.label, ink ? { color: ink } : null]}>{label}</Text>
      {value ? <Text style={styles.value}>{value}</Text> : null}
      {end}
    </View>
  );
}

/** A choice from a few: the row shows what is chosen and opens a menu. */
export function ChoiceRow<V extends string>({ icon, label, value, options, onChange }: { icon?: SFSymbol; label: string; value: V; options: readonly { value: V; label: string }[]; onChange: (v: V) => void }) {
  const now = options.find((o) => o.value === value)?.label ?? value;
  return (
    <TripMenu items={options.map((o) => ({ id: o.value, label: o.label, on: o.value === value, run: () => onChange(o.value) }))}>
      <View accessible accessibilityRole="button" accessibilityLabel={`${label}: ${now}`} accessibilityHint="Opens a menu">
        <Inside icon={icon} label={label} value={now} end={<SymbolView name="chevron.up.chevron.down" size={13} tintColor={t.sub} />} />
      </View>
    </TripMenu>
  );
}

/** A row that does something when tapped. */
export function ActionRow({ icon, label, value, onPress, disabled, danger }: { icon: SFSymbol; label: string; value?: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Tap accessibilityRole="button" accessibilityLabel={value ? `${label}: ${value}` : label} disabled={disabled} onPress={onPress} style={disabled && { opacity: 0.5 }}>
      <Inside icon={icon} label={label} value={value} ink={danger ? t.red : t.blue} />
    </Tap>
  );
}

export function SwitchRow({ icon, label, value, onChange, disabled }: { icon?: SFSymbol; label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <Inside icon={icon} label={label} end={<Switch accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled} />} />;
}

const styles = StyleSheet.create({
  group: { backgroundColor: t.panel, borderRadius: 16, borderWidth: 1, borderColor: t.line, overflow: 'hidden' },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line },
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8 },
  icon: { width: 26, alignItems: 'center' },
  label: { color: t.ink, fontSize: 17, flexGrow: 1, flexShrink: 1 },
  value: { color: t.sub, fontSize: 17, flexShrink: 1, textAlign: 'right' },
  note: { color: t.mute, fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
});
