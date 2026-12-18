// The day at the top of the panel (V3.2, change request 27): swipe it left for the next day,
// right for the previous; ‹ › do the same; tapping the date opens Trip days.
import { useMemo } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';

import { t } from './theme';

export function DayLine({
  title,
  sub,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onPick,
}: {
  title: string;
  sub: string;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onPick: () => void;
}) {
  const swipe = useMemo(
    () =>
      PanResponder.create({
        // Only a clearly sideways move: up and down drags the panel.
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderRelease: (_e, g) => {
          if (g.dx < -40 && hasNext) onNext();
          else if (g.dx > 40 && hasPrev) onPrev();
        },
      }),
    [hasPrev, hasNext, onPrev, onNext],
  );
  return (
    <View style={styles.line} {...swipe.panHandlers}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous day" disabled={!hasPrev} onPress={onPrev} hitSlop={8} style={styles.arrow}>
        <Text style={[styles.arrowText, !hasPrev && styles.off]}>‹</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${sub}. Choose the day`}
        accessibilityHint="Swipe left or right to change day"
        onPress={onPick}
        style={styles.mid}
      >
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {sub}
        </Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Next day" disabled={!hasNext} onPress={onNext} hitSlop={8} style={styles.arrow}>
        <Text style={[styles.arrowText, !hasNext && styles.off]}>›</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    marginBottom: 4,
  },
  arrow: {
    width: 40,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowText: { color: t.blue, fontSize: 30, fontWeight: '400', marginTop: -4 },
  off: { color: t.line },
  mid: { flex: 1, alignItems: 'center' },
  title: { color: t.ink, fontSize: 17, fontWeight: '800' },
  sub: { color: t.sub, fontSize: 13, marginTop: 1 },
});
