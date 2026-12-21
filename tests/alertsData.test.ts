import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/data/supabase/client', () => ({ supabase: {} }));

import { currentAlerts, currentBriefing, type Briefing, type TripAlert } from '../src/data/alerts';

const b = (p: Partial<Briefing>): Briefing => ({
  id: 'b',
  trip_id: 't',
  kind: 'daily',
  for_date: '2027-02-17',
  time_zone: 'Asia/Ho_Chi_Minh',
  title: 'Daily briefing',
  body: { kind: 'daily', forDate: '2027-02-17', place: 'Hanoi', sections: [], askHotel: null },
  status: 'ready',
  error: null,
  model: null,
  dismissed_at: null,
  created_at: '2027-02-17T00:05:00Z',
  ...p,
});

describe('which briefing shows at the top of Today', () => {
  it("shows today's daily briefing until dismissed", () => {
    expect(currentBriefing([b({})], '2027-02-17')?.id).toBe('b');
    expect(currentBriefing([b({ dismissed_at: '2027-02-17T02:00:00Z' })], '2027-02-17')).toBeNull();
    expect(currentBriefing([b({})], '2027-02-18')).toBeNull();
  });

  it('keeps a weekly briefing for the week', () => {
    expect(currentBriefing([b({ kind: 'weekly', for_date: '2026-12-20' })], '2026-12-26')).not.toBeNull();
    expect(currentBriefing([b({ kind: 'weekly', for_date: '2026-12-20' })], '2026-12-27')).toBeNull();
  });
});

describe('current alerts', () => {
  const a = (p: Partial<TripAlert>) => ({ id: 'a', dismissed_at: null, ends_at: null, ...p }) as TripAlert;
  it('leaves out dismissed alerts and those over for more than a day', () => {
    const now = Date.parse('2027-02-17T12:00:00Z');
    expect(currentAlerts([a({}), a({ id: 'd', dismissed_at: 'x' }), a({ id: 'old', ends_at: '2027-02-15T00:00:00Z' })], now).map((x) => x.id)).toEqual(['a']);
  });
});
