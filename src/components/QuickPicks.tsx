import { StyleSheet, View } from 'react-native';

import { Button } from './ui';

/** One-click values under a time or date box: "Lunch", "Dinner", "Today" (owner, Dec 13, 2026). */
export function QuickPicks({ picks, onPick }: { picks: { label: string; value: string }[]; onPick: (value: string) => void }) {
  if (!picks.length) return null;
  return (
    <View style={styles.row}>
      {picks.map((p) => (
        <Button key={p.label} label={p.label} variant="link" compact onPress={() => onPick(p.value)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: -2 },
});
