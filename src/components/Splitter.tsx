// Draggable column divider for wide browser windows. Arrow keys also resize when it has focus.
import { Platform, StyleSheet, View } from 'react-native';

import { colors } from '@/theme/tokens';

/**
 * `dir` is +1 when dragging right widens the pane (a left sidebar) and -1 when dragging
 * right narrows it (a right-hand panel).
 */
export function Splitter({ label, value, dir, onChange }: { label: string; value: number; dir: 1 | -1; onChange: (v: number) => void }) {
  if (Platform.OS !== 'web') return <View style={styles.line} />;

  const onPointerDown = (e: { nativeEvent: { clientX: number }; preventDefault?: () => void }) => {
    e.preventDefault?.();
    const startX = e.nativeEvent.clientX;
    const startValue = value;
    const move = (ev: PointerEvent) => onChange(startValue + dir * (ev.clientX - startX));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityHint="Drag, or use the left and right arrow keys, to resize"
      accessibilityValue={{ now: value }}
      focusable
      onPointerDown={onPointerDown}
      onKeyDown={(e) => {
        if (e.nativeEvent.key === 'ArrowLeft') onChange(value - dir * 20);
        if (e.nativeEvent.key === 'ArrowRight') onChange(value + dir * 20);
      }}
      style={styles.hit}
    >
      <View style={styles.line} />
    </View>
  );
}

const styles = StyleSheet.create({
  // @ts-expect-error web-only cursor
  hit: { width: 9, marginHorizontal: -4, zIndex: 5, alignItems: 'center', cursor: 'col-resize', touchAction: 'none' },
  line: { width: 1, flex: 1, backgroundColor: colors.line },
});
