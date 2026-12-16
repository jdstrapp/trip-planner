import { describe, expect, it } from 'vitest';

import { timeFixed, timeFixedChosen, timeShown, withTimeFixed } from '../src/domain/timing';

describe('fixed and planned times (item 20)', () => {
  it('journeys and Booked entries are fixed by default; the rest planned', () => {
    expect(timeFixed({ transport: { transport_mode: 'flight' } })).toBe(true);
    expect(timeFixed({ booking_status: 'booked' })).toBe(true);
    expect(timeFixed({ booking_status: 'to_book' })).toBe(false);
    expect(timeFixed({ booking_status: 'not_needed', transport: null })).toBe(false);
  });
  it("the owner's choice wins, and can go back to the default", () => {
    expect(timeFixed({ booking_status: 'booked', custom_metadata: { time_fixed: false } })).toBe(false);
    expect(timeFixed({ custom_metadata: { time_fixed: true } })).toBe(true);
    expect(timeFixedChosen({ custom_metadata: { time_fixed: true } })).toBe(true);
    const meta = withTimeFixed({ leg_mode: 'walk', time_fixed: true }, null);
    expect(meta).toEqual({ leg_mode: 'walk' });
    expect(withTimeFixed(null, false)).toEqual({ time_fixed: false });
  });
  it('a planned time is marked with "~"', () => {
    expect(timeShown('13:00', false)).toBe('~13:00');
    expect(timeShown('13:00', true)).toBe('13:00');
  });
});
