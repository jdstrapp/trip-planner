import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/data/supabase/client', () => ({ supabase: {} }));

import { checkText, currentAlerts, currentBriefing, newsList, type Briefing, type TripAlert } from '../src/data/alerts';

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

describe('the list of briefings and alerts (change request 102)', () => {
  it('mixes them newest first, the dismissed ones apart', () => {
    const bs = [b({ id: 'b1', created_at: '2027-02-17T00:00:00Z' }), b({ id: 'b0', created_at: '2027-02-15T00:00:00Z', dismissed_at: 'x' })];
    const as = [{ id: 'a1', created_at: '2027-02-16T00:00:00Z', dismissed_at: null }, { id: 'a2', created_at: '2027-02-18T00:00:00Z', dismissed_at: null }] as TripAlert[];
    const ids = (off: boolean) => newsList(bs, as, off).map((x) => (x.kind === 'alert' ? x.alert.id : x.briefing.id));
    expect(ids(false)).toEqual(['a2', 'b1', 'a1']);
    expect(ids(true)).toEqual(['b0']);
  });
  it('never says only "Nothing new" when a source did not answer', () => {
    const r = { found: 0, missed: [] as string[], news: 'recent' as const, checked_at: '' };
    expect(checkText(r, '3:42 PM')).toBe('Checked 3:42 PM. Nothing new.');
    expect(checkText({ ...r, missed: ['USGS earthquakes'] }, '3:42 PM')).toContain('No answer from: USGS earthquakes');
    expect(checkText({ ...r, found: 2, news: 'looking' }, '3:42 PM')).toMatch(/2 new alerts\. Still looking/);
  });
});
