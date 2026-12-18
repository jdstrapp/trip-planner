import { describe, expect, it } from 'vitest';
import { PALETTE, type ColourName } from '../src/features/travel/palette';

// WCAG contrast ratio between two #RRGGBB colours.
function ratio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

const pairs: [ColourName, ColourName, number][] = [
  ['ink', 'panel', 7],
  ['ink', 'bg', 7],
  ['mute', 'panel', 7],
  ['mute', 'chip', 4.5],
  ['blue', 'panel', 4.5],
  ['onBlue', 'blue', 4.5],
  ['green', 'greenTint', 4.5],
  ['amber', 'amberTint', 4.5],
  ['red', 'redTint', 4.5],
];

describe('Clear Blue palette', () => {
  it('has a day and a night value for every colour', () => {
    for (const tone of Object.values(PALETTE)) {
      expect(tone.light).toBeTruthy();
      expect(tone.dark).toBeTruthy();
    }
  });
  for (const mode of ['light', 'dark'] as const) {
    it(`keeps text readable in ${mode === 'light' ? 'day' : 'night'} mode`, () => {
      for (const [fg, bg, min] of pairs) {
        expect(ratio(PALETTE[fg][mode], PALETTE[bg][mode]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
      }
    });
  }
});
