import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { formatTime, parseTypedTime, type TimeFormat } from '@/domain/time';
import { colors, font } from '@/theme/tokens';
import { QuickPicks } from './QuickPicks';
import { TimePicker } from './TimePicker';
import { Field } from './ui';

/**
 * Time input: type it (15:30, 1530, 3:30 pm, 4pm, noon is 12pm), or tap the clock to pick
 * an hour and 15-minute step (TimePicker). No browser time picker: it ignores the 12/24-hour preference.
 * Every keystroke is passed up as typed text (so a Save never misses it); on leaving the
 * field a valid time is rewritten in the owner's 12/24-hour format, and an invalid one
 * stays visible with an explanation. The save step re-parses and rejects invalid text.
 */
export function TimeField({
  label,
  value,
  onChange,
  format,
  error,
  aiFilled,
  style,
  quick,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  format: TimeFormat;
  error?: string;
  aiFilled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** One-click times under the box, e.g. Lunch and Dinner (HH:MM). */
  quick?: { label: string; value: string }[];
}) {
  const display = (v: string) => {
    const p = parseTypedTime(v);
    return p ? formatTime(p, format) : v;
  };
  const [text, setText] = useState(() => display(value));
  const [local, setLocal] = useState<string | undefined>();
  const lastSent = useRef(value);
  const [picking, setPicking] = useState(false);

  // Follow outside changes (e.g. a different entry opened), not our own echoes.
  useEffect(() => {
    if (value !== lastSent.current) {
      lastSent.current = value;
      setText(display(value));
      setLocal(undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, format]);

  function send(v: string) {
    lastSent.current = v;
    onChange(v);
  }

  function normalize() {
    const parsed = parseTypedTime(text);
    if (parsed === null) {
      setLocal(format === '12h' ? 'Enter a time such as 3:30 pm or 15:30.' : 'Enter a time such as 15:30 or 3:30 pm.');
      return;
    }
    setLocal(undefined);
    const shown = parsed ? formatTime(parsed, format) : '';
    setText(shown);
    send(shown);
  }

  const pick = (hhmm: string) => {
    const shown = hhmm ? formatTime(hhmm, format) : '';
    setText(shown);
    setLocal(undefined);
    send(shown);
  };

  return (
    <View style={[{ minWidth: 0 }, style]}>
    <View style={styles.row}>
    <Field
      label={label}
      value={text}
      onChangeText={(v) => {
        setText(v);
        setLocal(undefined);
        send(v);
      }}
      onBlur={normalize}
      onSubmitEditing={normalize}
      placeholder={format === '12h' ? '3:30 pm' : '15:30'}
      autoCorrect={false}
      autoCapitalize="none"
      error={local ?? error}
      aiFilled={aiFilled}
      style={styles.grow}
    />
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Pick ${label.toLowerCase()} from a list`}
      onPress={() => setPicking(true)}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.clock, hovered && { backgroundColor: colors.hover }]}
    >
      <Text style={styles.clockText}>🕒</Text>
    </Pressable>
    <TimePicker
      label={label}
      value={text}
      format={format}
      open={picking}
      onClose={() => setPicking(false)}
      onPick={pick}
    />
    </View>
    {quick ? <QuickPicks picks={quick} onPick={pick} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, minWidth: 0 },
  grow: { flex: 1 },
  // Lines up with the input box, under the field's label.
  clock: { marginTop: 22, width: 40, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: colors.line },
  clockText: { fontFamily: font.family, fontSize: 18 },
});
