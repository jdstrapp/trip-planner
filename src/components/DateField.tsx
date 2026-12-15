import { View, type StyleProp, type ViewStyle } from 'react-native';

import { todayIn } from '@/domain/dates';
import { QuickPicks } from './QuickPicks';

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
  today,
}: {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  error?: string;
  hint?: string;
  aiFilled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Show a one-click Today (the device's date). */
  today?: boolean;
}) {
  return (
    <View style={[{ minWidth: 0 }, style]}>
    <Field
      label={label}
      value={value}
      onChangeText={onChange}
      placeholder="YYYY-MM-DD"
      autoCorrect={false}
      error={error}
      hint={hint}
      aiFilled={aiFilled}
    />
    {today ? <QuickPicks picks={[{ label: 'Today', value: todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone) }]} onPick={onChange} /> : null}
    </View>
  );
}
