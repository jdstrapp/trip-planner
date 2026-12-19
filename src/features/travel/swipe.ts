// Sideways swipes on the iPhone (change request 37, owner chose the iPhone convention Dec 19,
// 2026): finger moving right to left (←) for the next day, left to right (→) for the previous
// day or back. Captures only a clearly sideways move, so lists still scroll up and down.
import { useMemo } from 'react';
import { PanResponder, type GestureResponderHandlers } from 'react-native';

const sideways = (dx: number, dy: number) => Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) * 2;

// A touch that starts in a sideways-scrolling row (the entry's photos, change request 58) belongs
// to that row: the page's swipe leaves it alone, so scrolling the photos never closes the entry.
let inSidewaysRow = false;
export const sidewaysRowTouch = {
  onTouchStart: () => {
    inSidewaysRow = true;
  },
  onTouchEnd: () => {
    inSidewaysRow = false;
  },
  onTouchCancel: () => {
    inSidewaysRow = false;
  },
};

export function useSideSwipe(onLeft: (() => void) | null, onRight: (() => void) | null): GestureResponderHandlers {
  return useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_e, g) => !inSidewaysRow && sideways(g.dx, g.dy),
        onPanResponderRelease: (_e, g) => {
          if (g.dx < -50 && onLeft) onLeft();
          else if (g.dx > 50 && onRight) onRight();
        },
      }).panHandlers,
    [onLeft, onRight],
  );
}
