// Quicker time entry (queued item 9): Lunch and Dinner come from the meal-time preferences.
import { describe, expect, it } from 'vitest';

import { mealPicks } from '@/data/models';

describe('mealPicks', () => {
  it('uses the defaults when nothing is set', () => {
    expect(mealPicks(undefined)).toEqual([
      { label: 'Lunch', value: '12:00' },
      { label: 'Dinner', value: '19:00' },
    ]);
  });
  it('uses the owner preferences, ignoring bad values', () => {
    expect(mealPicks({ lunch_time: '12:30', dinner_time: 'late' }).map((p) => p.value)).toEqual(['12:30', '19:00']);
  });
});
