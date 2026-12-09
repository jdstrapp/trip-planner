import { useEffect, useRef, useState } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { formatTime, parseTypedTime, type TimeFormat } from '@/domain/time';
import { Field } from './ui';

/**
 * Typed time input (no browser time picker). Accepts 15:30, 1530, 3:30 pm, 4pm.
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
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  format: TimeFormat;
  error?: string;
  aiFilled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const display = (v: string) => {
    const p = parseTypedTime(v);
    return p ? formatTime(p, format) : v;
  };
  const [text, setText] = useState(() => display(value));
  const [local, setLocal] = useState<string | undefined>();
  const lastSent = useRef(value);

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

  return (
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
      style={style}
    />
  );
}
