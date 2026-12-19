// Sideways swipes on the iPhone (change request 37, owner chose the iPhone convention Dec 19,
// 2026): finger moving right to left (←) for the next day, left to right (→) for the previous
// day or back. Captures only a clearly sideways move, so lists still scroll up and down.
import { useMemo } from 'react';
import { PanResponder, type GestureResponderHandlers } from 'react-native';

const sideways = (dx: number, dy: number) => Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) * 2;

export function useSideSwipe(onLeft: (() => void) | null, onRight: (() => void) | null): GestureResponderHandlers {
  return useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_e, g) => sideways(g.dx, g.dy),
        onPanResponderRelease: (_e, g) => {
          if (g.dx < -50 && onLeft) onLeft();
          else if (g.dx > 50 && onRight) onRight();
        },
      }).panHandlers,
    [onLeft, onRight],
  );
}
