// The six-dot grip (⠿) at the right of a row or chip: the only place an entry is picked up, with
// a mouse, a finger or a pen (items 16 and 21, owner Dec 15, 2026). The rest of the row opens the
// entry or scrolls, and never moves it.
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/components/Icon';
import { colors, dense, touchTarget } from '@/theme/tokens';

type PointerDown = Parameters<NonNullable<React.ComponentProps<typeof View>['onPointerDown']>>[0];

export function DragHandle({ label, onPointerDown, style }: { label: string; onPointerDown: (e: PointerDown) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View onPointerDown={onPointerDown} style={[styles.handle, style]} accessibilityLabel={label} {...({ title: 'Drag to move' } as object)}>
      <Icon name="grip" size={13} color={colors.faint} strokeWidth={3.2} />
    </View>
  );
}

const styles = StyleSheet.create({
  // A finger-size target on touch screens; with a mouse a narrow strip.
  // @ts-expect-error web-only touch handling: the handle takes the finger, the rest scrolls
  handle: { width: dense ? 22 : touchTarget, minHeight: dense ? 24 : touchTarget, alignItems: 'center', justifyContent: 'center', touchAction: 'none', cursor: 'grab', userSelect: 'none' },
});
