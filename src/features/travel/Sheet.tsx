// The panel under the map (mockup): three heights, changed by dragging or tapping the handle.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useReduceMotion } from './a11y';
import { t } from './theme';

export type SheetLevel = 0 | 1 | 2;

export function useSheetHeights(): [number, number, number] {
  const { height } = useWindowDimensions();
  return [212, Math.round(height * 0.45), Math.round(height - 175)];
}

export function Sheet({ level, onLevel, children, footer, hidden }: { level: SheetLevel; onLevel: (l: SheetLevel) => void; children: ReactNode; footer?: ReactNode; /** Something lies over the panel: VoiceOver skips it. */ hidden?: boolean }) {
  const heights = useSheetHeights();
  const [h] = useState(() => new Animated.Value(heights[level]));
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    // Reduce Motion: the panel changes height at once, without sliding.
    if (reduceMotion) h.setValue(heights[level]);
    else
      Animated.spring(h, {
        toValue: heights[level],
        useNativeDriver: false,
        bounciness: 0,
        speed: 18,
      }).start();
  }, [level, heights, h, reduceMotion]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6,
        // Drag from where the panel is: the offset holds its height when the drag began.
        onPanResponderGrant: () => {
          h.stopAnimation();
          h.extractOffset();
        },
        onPanResponderMove: (_e, g) => h.setValue(-g.dy),
        onPanResponderRelease: (_e, g) => {
          h.flattenOffset();
          h.stopAnimation((now) => {
            const target = now - g.vy * 120;
            let best: SheetLevel = 0;
            heights.forEach((v, i) => {
              if (Math.abs(v - target) < Math.abs(heights[best] - target)) best = i as SheetLevel;
            });
            if (best === level)
              Animated.spring(h, {
                toValue: heights[best],
                useNativeDriver: false,
                bounciness: 0,
              }).start();
            onLevel(best);
          });
        },
      }),
    [heights, level, onLevel, h],
  );
  const height = h.interpolate({
    inputRange: [heights[0] - 40, heights[2] + 20],
    outputRange: [heights[0] - 40, heights[2] + 20],
    extrapolate: 'clamp',
  });

  return (
    <Animated.View accessibilityElementsHidden={hidden} style={[styles.sheet, { height }]}>
      <View {...pan.panHandlers}>
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel="List height"
          accessibilityValue={{ text: ['Low', 'Half', 'Full'][level] }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(ev) => {
            if (ev.nativeEvent.actionName === 'increment' && level < 2) onLevel((level + 1) as SheetLevel);
            if (ev.nativeEvent.actionName === 'decrement' && level > 0) onLevel((level - 1) as SheetLevel);
          }}
          onPress={() => onLevel(((level + 1) % 3) as SheetLevel)}
          hitSlop={{ top: 0, bottom: 12, left: 40, right: 40 }}
          style={styles.handleHit}
        >
          <View style={styles.handle} />
        </Pressable>
      </View>
      <View style={styles.body}>{children}</View>
      {footer}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: t.panel,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingBottom: 26,
    overflow: 'hidden',
  },
  handleHit: { height: 32, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: t.handle },
  body: { flex: 1, minHeight: 0 },
});
