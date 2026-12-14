import { describe, expect, it } from 'vitest';

import { readEntry, readScope, readView, screenParams } from '@/features/trip/screenState';

describe('trip screen in the address (owner, Dec 14, 2026)', () => {
  it('writes only what differs from the whole-trip Itinerary', () => {
    expect(screenParams({ kind: 'trip' }, 'itinerary', null)).toEqual({ s: undefined, v: undefined, e: undefined });
    expect(screenParams({ kind: 'day', id: 'd-1' }, 'week', 'e-2')).toEqual({ s: 'day:d-1', v: 'week', e: 'e-2' });
  });
  it('reads it back, and anything odd as the default', () => {
    expect(readScope('place:p-9')).toEqual({ kind: 'place', id: 'p-9' });
    expect(readScope(['day:d-1'])).toEqual({ kind: 'day', id: 'd-1' });
    expect(readScope('trip')).toEqual({ kind: 'trip' });
    expect(readScope('day:<script>')).toEqual({ kind: 'trip' });
    expect(readView('month')).toBe('month');
    expect(readView('list')).toBe('itinerary');
    expect(readEntry('3f2a-1')).toBe('3f2a-1');
    expect(readEntry('a b')).toBeNull();
    expect(readEntry(undefined)).toBeNull();
  });
});
