// Tap-to-pick time: an hour grid, then :00 :15 :30 :45. Shown in the owner's 12/24-hour format.
// Opened from the clock button beside every time box; typing a time still works.
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatTime, parseTypedTime, type TimeFormat } from '@/domain/time';
import { colors, font, space } from '@/theme/tokens';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const MINUTES = [0, 15, 30, 45];
const two = (n: number) => String(n).padStart(2, '0');

/** "3 pm" / "15" for the hour buttons. */
function hourText(h: number, format: TimeFormat): string {
  if (format === '24h') return two(h);
  if (h === 0) return '12 am';
  if (h === 12) return 'noon';
  return h < 12 ? `${h} am` : `${h - 12} pm`;
}

export function TimePicker({
  label,
  value,
  format,
  open,
  onClose,
  onPick,
}: {
  label: string;
  value: string;
  format: TimeFormat;
  open: boolean;
  onClose: () => void;
  /** Gets the picked time as HH:MM, or '' to clear. */
  onPick: (hhmm: string) => void;
}) {
  const current = parseTypedTime(value) || null;
  const [hour, setHour] = useState<number | null>(null);
  const shownHour = hour ?? (current ? Number(current.slice(0, 2)) : null);
  const shownMin = hour === null && current ? Number(current.slice(3, 5)) : null;

  const close = () => {
    setHour(null);
    onClose();
  };
  const pick = (h: number, m: number) => {
    onPick(`${two(h)}:${two(m)}`);
    close();
  };

  return (
    <Modal transparent visible={open} animationType="fade" onRequestClose={close}>
      <Pressable accessibilityLabel="Close time picker" style={styles.backdrop} onPress={close}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.title}>{label}</Text>
          <Text style={styles.step}>{shownHour === null ? '1. Pick the hour' : `1. Hour: ${hourText(shownHour, format)}`}</Text>
          <View style={styles.grid}>
            {HOURS.map((h) => {
              const on = h === shownHour;
              return (
                <Pressable
                  key={h}
                  accessibilityRole="button"
                  accessibilityLabel={hourText(h, format)}
                  accessibilityState={{ selected: on }}
                  onPress={() => setHour(h)}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.cell, on && styles.on, hovered && !on && styles.hover]}
                >
                  <Text style={[styles.cellText, on && styles.onText]}>{hourText(h, format)}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.step}>2. Pick the minutes</Text>
          <View style={styles.row}>
            {MINUTES.map((m) => {
              const on = m === shownMin;
              const disabled = shownHour === null;
              return (
                <Pressable
                  key={m}
                  accessibilityRole="button"
                  accessibilityLabel={shownHour === null ? `:${two(m)}` : formatTime(`${two(shownHour)}:${two(m)}`, format)}
                  disabled={disabled}
                  onPress={() => shownHour !== null && pick(shownHour, m)}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.min, on && styles.on, hovered && !disabled && !on && styles.hover, disabled && styles.disabled]}
                >
                  <Text style={[styles.cellText, on && styles.onText]}>{shownHour === null ? `:${two(m)}` : formatTime(`${two(shownHour)}:${two(m)}`, format)}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.actions}>
            {value ? (
              <Pressable accessibilityRole="button" onPress={() => { onPick(''); close(); }} style={styles.link}>
                <Text style={styles.linkText}>Clear time</Text>
              </Pressable>
            ) : <View />}
            <Pressable accessibilityRole="button" onPress={close} style={styles.link}>
              <Text style={styles.linkText}>Cancel</Text>
            </Pressable>
          </View>
          <Text style={styles.note}>Other minutes, like 1:10? Type them in the box.</Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.15)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  sheet: { width: '100%', maxWidth: 380, backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.line, padding: space.md, gap: space.sm },
  title: { fontFamily: font.family, fontSize: 16, fontWeight: '700', color: colors.ink },
  step: { fontFamily: font.family, fontSize: 12, fontWeight: '700', color: colors.mute, textTransform: 'uppercase' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { width: '15%', minWidth: 48, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: colors.line },
  row: { flexDirection: 'row', gap: 6 },
  min: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: colors.line },
  on: { backgroundColor: colors.accent, borderColor: colors.accent },
  hover: { backgroundColor: colors.hover },
  disabled: { opacity: 0.4 },
  cellText: { fontFamily: font.family, fontSize: 13, color: colors.ink },
  onText: { color: '#ffffff', fontWeight: '700' },
  actions: { flexDirection: 'row', justifyContent: 'space-between' },
  link: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.xs },
  linkText: { fontFamily: font.family, fontSize: 14, color: colors.accent, fontWeight: '600' },
  note: { fontFamily: font.family, fontSize: 12, color: colors.mute },
});
