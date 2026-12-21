import { describe, expect, it } from 'vitest';

import { compassPoint, compassTap, facingText, headingMoved, northOnScreen } from '../src/features/travel/compass';

describe('compass (change request 64)', () => {
  it('names the direction the phone faces', () => {
    expect(compassPoint(0)).toBe('N');
    expect(compassPoint(42)).toBe('NE');
    expect(compassPoint(350)).toBe('N');
    expect(compassPoint(200)).toBe('S');
    expect(facingText(42.4)).toBe('NE 42°');
    expect(facingText(-10)).toBe('N 350°');
  });
  it('taps: north up, then follow, then north up', () => {
    expect(compassTap('free', 35)).toEqual({ mode: 'free', northUp: true });
    expect(compassTap('free', 0)).toEqual({ mode: 'follow', northUp: false });
    expect(compassTap('free', 359.6)).toEqual({ mode: 'follow', northUp: false });
    expect(compassTap('follow', 120)).toEqual({ mode: 'free', northUp: true });
  });
  it('ignores tiny wobbles, across north too', () => {
    expect(headingMoved(null, 10)).toBe(true);
    expect(headingMoved(10, 12)).toBe(false);
    expect(headingMoved(359, 3)).toBe(true);
    expect(headingMoved(359, 1)).toBe(false);
  });
  it('points to real north as the phone turns (change request 70)', () => {
    expect(northOnScreen(0, 40)).toBe(0);
    expect(northOnScreen(166, 0)).toBe(194);
    expect(northOnScreen(90, 0)).toBe(270);
    expect(northOnScreen(null, 30)).toBe(330);
    expect(northOnScreen(null, 0)).toBe(0);
  });
});
