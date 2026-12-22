import { describe, expect, it } from 'vitest';

import { neighbourId } from '../src/features/travel/travel';

describe('swiping between entries on the details (change request 71)', () => {
  const ids = ['checkout', 'flight', 'hotel', 'next', 'museum'];
  it('goes to the next and previous entry in the list order', () => {
    expect(neighbourId(ids, 'hotel', 1)).toBe('next');
    expect(neighbourId(ids, 'hotel', -1)).toBe('flight');
  });
  it('stops at either end and off the list', () => {
    expect(neighbourId(ids, 'museum', 1)).toBeNull();
    expect(neighbourId(ids, 'checkout', -1)).toBeNull();
    expect(neighbourId(ids, 'elsewhere', 1)).toBeNull();
    expect(neighbourId(ids, null, 1)).toBeNull();
  });
});
