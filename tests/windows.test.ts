import { describe, expect, it } from 'vitest';

import { withoutWindow, withWindow } from '../src/lib/windowList';

describe('pop-out windows (change H)', () => {
  it('keeps one window per kind, in a steady order', () => {
    let w = withWindow([], { kind: 'guide', place: 'p1' });
    w = withWindow(w, { kind: 'map' });
    w = withWindow(w, { kind: 'guide', place: 'p2' });
    expect(w).toEqual([{ kind: 'map' }, { kind: 'guide', place: 'p2' }]);
    expect(withoutWindow(w, 'map')).toEqual([{ kind: 'guide', place: 'p2' }]);
  });
});
