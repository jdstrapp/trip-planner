import { type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, font, space } from '@/theme/tokens';
import { AccountMenu } from './AccountMenu';

/** Top bar: brand or trip title on the left, the quiet account menu on the right. */
export function AppBar({ left }: { left?: ReactNode }) {
  return (
    <View style={styles.bar}>
      <View style={styles.left}>
        {left ?? (
          <Text accessibilityRole="header" style={styles.brand}>
            Trip Planner
          </Text>
        )}
      </View>
      <View style={styles.right}>
        <AccountMenu />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    backgroundColor: colors.side,
    minHeight: 56,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  right: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  brand: { fontFamily: font.family, fontSize: 17, fontWeight: '700', color: colors.sideInk },
});
