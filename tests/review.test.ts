// Booking details completed by Claude (doc 13 §10): the Missing list and field sources.
import { describe, expect, it } from 'vitest';

import { fieldWords, missingOf, needsReview, sourceGroups, withoutMissing, withoutSources } from '@/domain/review';

const AT = '2030-04-01T12:00:00Z';

describe('Missing list', () => {
  it('reads the list and ignores anything that is not text', () => {
    expect(missingOf({ missing: ['cancellation deadline', '', 3, 'phone'] })).toEqual(['cancellation deadline', 'phone']);
    expect(missingOf(null)).toEqual([]);
  });
  it('clears one item, and the key when the last goes', () => {
    expect(withoutMissing({ missing: ['a', 'b'], x: 1 }, 'a')).toEqual({ missing: ['b'], x: 1 });
    expect(withoutMissing({ missing: ['a'] }, 'a')).toEqual({});
  });
  it('counts under To check', () => {
    expect(needsReview({ ai_fields: {}, custom_metadata: { missing: ['phone'] } })).toBe(true);
    expect(needsReview({ ai_fields: { phone: AT }, custom_metadata: {} })).toBe(true);
    expect(needsReview({ ai_fields: {}, custom_metadata: {} })).toBe(false);
  });
});

describe('field sources', () => {
  it('groups the sources of fields still to check; checked fields show none', () => {
    const meta = { field_sources: { phone: 'From the booking email', 'stay.check_in_time': 'From the booking email', website: 'From the website', title: 'gone' } };
    const ai = { phone: AT, 'stay.check_in_time': AT, website: AT };
    expect(sourceGroups(meta, ai)).toEqual([
      { source: 'From the booking email', paths: ['phone', 'stay.check_in_time'] },
      { source: 'From the website', paths: ['website'] },
    ]);
    expect(withoutSources(meta)).toEqual({});
  });
  it('names fields in plain words', () => {
    expect(fieldWords('stay.check_in_time')).toBe('check-in time');
    expect(fieldWords('booking.confirmation_number')).toBe('confirmation number');
    expect(fieldWords('phone')).toBe('phone');
  });
});
