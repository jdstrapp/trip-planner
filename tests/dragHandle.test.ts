import { describe, expect, it } from 'vitest';

import { dragAllowed } from '@/components/dragRule';

const press = (pointerType: string | undefined, onHandle: boolean) => ({
  nativeEvent: { pointerType, target: { closest: (s: string) => (onHandle && s === '[data-drag-handle]' ? {} : null) } },
});

describe('drag handle (item 16)', () => {
  it('a mouse drags from anywhere on the row', () => {
    expect(dragAllowed(press('mouse', false))).toBe(true);
    expect(dragAllowed(press(undefined, false))).toBe(true);
  });
  it('a finger or pen drags only from the handle, so scrolling never moves an entry', () => {
    expect(dragAllowed(press('touch', false))).toBe(false);
    expect(dragAllowed(press('pen', false))).toBe(false);
    expect(dragAllowed(press('touch', true))).toBe(true);
    expect(dragAllowed(press('pen', true))).toBe(true);
  });
});
