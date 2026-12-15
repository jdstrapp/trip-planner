// The six-dot grip (⠿) that picks an entry up (item 16). With a mouse the whole row or chip
// drags; with a finger or a pen only this handle does, so the page still scrolls under a finger
// and a scroll never moves an entry by accident.
import { useCallback, type ComponentRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/components/Icon';
import { colors } from '@/theme/tokens';

import { HANDLE_ATTR as ATTR } from './dragRule';

export { dragAllowed } from './dragRule';

export function DragHandle({ label, style }: { label: string; style?: StyleProp<ViewStyle> }) {
  // React Native Web passes the DOM element to the ref; mark it so dragAllowed can find it.
  const mark = useCallback((el: ComponentRef<typeof View> | null) => {
    (el as unknown as HTMLElement | null)?.setAttribute?.(ATTR, '');
  }, []);
  return (
    <View ref={mark} style={[styles.handle, style]} accessibilityLabel={label}>
      <Icon name="grip" size={12} color={colors.faint} strokeWidth={3.2} />
    </View>
  );
}

const styles = StyleSheet.create({
  // @ts-expect-error web-only touch handling: the handle takes the finger, the rest scrolls
  handle: { alignItems: 'center', justifyContent: 'center', touchAction: 'none', cursor: 'grab' },
});
