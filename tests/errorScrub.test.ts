import { describe, expect, it } from 'vitest';

import { errorLocation, errorText, makeLimiter, scrubError } from '@/lib/errorScrub';

describe('error log scrubbing', () => {
  it('removes e-mail, long numbers and codes', () => {
    expect(scrubError('Saving the entry: guest a.b@example.invalid booking ABC123XYZ phone +84 912 345 678 failed')).toBe(
      'Saving the entry: guest [email] booking [code] phone +[number] failed',
    );
  });
  it('keeps ordinary text and cuts long messages', () => {
    expect(scrubError('Loading entries: the server could not be reached.')).toBe('Loading entries: the server could not be reached.');
    expect(scrubError('x'.repeat(400))).toHaveLength(300);
  });
  it('drops ids from routes', () => {
    expect(errorLocation('/trip-planner/trip/3f2a-11/x?y=1')).toBe('/trip-planner/trip/[id]/x');
    expect(errorLocation('/trip-planner/p/vietnam-abc')).toBe('/trip-planner/p/[slug]');
  });
  it('reads anything thrown', () => {
    expect(errorText(new TypeError('bad'))).toBe('TypeError: bad');
    expect(errorText(new Error('plain'))).toBe('plain');
    expect(errorText({ a: 1 })).toBe('{"a":1}');
  });
  it('skips repeats within a minute and stops at 20', () => {
    let t = 0;
    const allow = makeLimiter(() => t);
    expect(allow('a')).toBe(true);
    expect(allow('a')).toBe(false);
    t = 61_000;
    expect(allow('a')).toBe(true);
    for (let i = 0; i < 18; i++) allow(`m${i}`);
    expect(allow('new')).toBe(false);
  });
});
