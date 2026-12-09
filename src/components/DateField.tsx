import type { StyleProp, ViewStyle } from 'react-native';

import { Field } from './ui';

/** Date input as YYYY-MM-DD (native platforms). The web build uses DateField.web.tsx. */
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
    <Field
      label={label}
      value={value}
      onChangeText={onChange}
      placeholder="YYYY-MM-DD"
      autoCorrect={false}
      error={error}
      hint={hint}
      aiFilled={aiFilled}
      style={style}
    />
  );
}
