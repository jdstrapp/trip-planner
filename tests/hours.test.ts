// Opening hours (change N): plain rules for reading, typing, merging and checking hours.
import { describe, expect, it, vi } from 'vitest';

// hoursFetch calls the maps function; these tests never do.
vi.mock('@/data/maps', () => ({ hoursForPlace: vi.fn() }));

import { buildEntryPayload, summarizeEntry, type EntryRow, type TripContext } from '../supabase/functions/trip-mcp/logic';
import { hoursFrom, parseRequest } from '../supabase/functions/maps/logic';
import { dayText, fromGoogle, groupedHours, groupText, hoursStale, mergeGoogle, parseHours, toText, visitNote, weekLines, type OpeningHours, type Period } from '@/domain/hours';
import { hoursPlace, needsHours } from '@/features/entries/hoursFetch';
import type { Entry } from '@/data/models';

const NOW = new Date('2030-04-20T12:00:00Z');
const g = (day: number, hour: number, minute = 0) => ({ day, hour, minute });
const hours = (periods: Period[] | null, source: OpeningHours['source'] = 'google', at = NOW.toISOString()): OpeningHours => ({ periods, source, at });

describe('fromGoogle', () => {
  it('reads Google periods, sorted, with midnight closes as 24:00', () => {
    const json = {
      periods: [
        { open: g(2, 9), close: g(2, 17, 30) },
        { open: g(1, 18), close: g(2, 0) },
        { open: g(1, 9), close: g(1, 12) },
      ],
    };
    expect(fromGoogle(json)).toEqual([
      { day: 1, open: '09:00', close: '12:00' },
      { day: 1, open: '18:00', close: '24:00' },
      { day: 2, open: '09:00', close: '17:30' },
    ]);
  });
  it('treats an open with no close as open all day, every day', () => {
    const ps = fromGoogle({ periods: [{ open: g(0, 0) }] })!;
    expect(ps).toHaveLength(7);
    expect(dayText(ps, 3)).toBe('Open 24 hours');
  });
  it('returns null when Google has no hours', () => {
    expect(fromGoogle(null)).toBeNull();
    expect(fromGoogle({ periods: [] })).toBeNull();
  });
});

describe('parseHours and toText', () => {
  it('reads ranges, lists, closed days and short times', () => {
    const r = parseHours('Mon-Fri: 9:00-17:00\nSat 10-14; Sun: closed');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.periods.filter((p) => p.day === 1)).toEqual([{ day: 1, open: '09:00', close: '17:00' }]);
    expect(r.periods.filter((p) => p.day === 6)).toEqual([{ day: 6, open: '10:00', close: '14:00' }]);
    expect(r.periods.some((p) => p.day === 0)).toBe(false);
  });
  it('reads "Sat, Sun: closed", split hours and pm times', () => {
    const r = parseHours('Daily: 11:30am-2:30pm, 6pm-10pm\nSat, Sun: closed');
    expect(r.ok && r.periods.filter((p) => p.day === 3)).toEqual([
      { day: 3, open: '11:30', close: '14:30' },
      { day: 3, open: '18:00', close: '22:00' },
    ]);
    expect(r.ok && r.periods.some((p) => p.day === 6 || p.day === 0)).toBe(false);
  });
  it('reads 24 hours and a close at midnight', () => {
    const r = parseHours('Fri: 20:00-00:00\nSat: open 24 hours');
    expect(r.ok && r.periods).toEqual([
      { day: 5, open: '20:00', close: '24:00' },
      { day: 6, open: '00:00', close: '24:00' },
    ]);
  });
  it('names the line it cannot read', () => {
    const r = parseHours('Mon-Fri: 9 till late');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/9 till late/);
    expect(parseHours('').ok).toBe(false);
  });
  it('round-trips through the editable text', () => {
    const r = parseHours('Tue-Sun: 10:00-18:00');
    if (!r.ok) throw new Error(r.error);
    const again = parseHours(toText(r.periods));
    expect(again.ok && again.periods).toEqual(r.periods);
    expect(weekLines(r.periods)[0]).toEqual(['Mon', 'Closed']);
  });
});

describe('groupedHours (compact line)', () => {
  const every = (days: number[], open: string, close: string) => days.map((day) => ({ day, open, close }));
  const line = (ps: Period[]) => groupedHours(ps).map(groupText).join(' · ');
  it('groups days with the same hours, closed days last', () => {
    const ps = [...every([1, 3, 4, 5], '10:00', '22:00'), ...every([6, 0], '09:00', '23:00')];
    expect(line(ps)).toBe('Mon, Wed–Fri 10:00–22:00 · Sat–Sun 09:00–23:00 · closed Tue');
  });
  it('says Daily when every day is the same', () => {
    expect(line(every([0, 1, 2, 3, 4, 5, 6], '10:00', '22:00'))).toBe('Daily 10:00–22:00');
  });
  it('keeps split hours together and knows each group\'s days', () => {
    const ps = [...every([1, 2, 3, 4, 5], '10:00', '14:00'), ...every([1, 2, 3, 4, 5], '16:00', '21:00')];
    const gs = groupedHours(ps);
    expect(gs.map(groupText)).toEqual(['Mon–Fri 10:00–14:00, 16:00–21:00', 'closed Sat–Sun']);
    expect(gs[1].days).toEqual([6, 0]);
  });
  it('says closed every day when no day opens', () => {
    expect(line([])).toBe('Closed every day');
  });
});

describe('visitNote', () => {
  const lunch = hours(parseHours('Tue-Sun: 12:00-15:00, 19:00-23:00').ok ? (parseHours('Tue-Sun: 12:00-15:00, 19:00-23:00') as { periods: Period[] }).periods : null);
  it('is quiet when the visit fits', () => {
    expect(visitNote(lunch, '2030-05-01', '12:30', '14:00')).toBeNull(); // Wednesday
  });
  it('notes a closed day', () => {
    expect(visitNote(lunch, '2030-04-29', '12:30', null)).toMatch(/Closed on Mondays/); // Monday
  });
  it('notes a visit outside the hours', () => {
    expect(visitNote(lunch, '2030-05-01', '15:30', '16:30')).toMatch(/Outside opening hours \(12:00–15:00, 19:00–23:00\)/);
    expect(visitNote(lunch, '2030-05-01', '14:00', '16:00')).toMatch(/Outside/);
  });
  it('counts last night\'s late hours (open past midnight)', () => {
    const bar = hours([{ day: 5, open: '20:00', close: '02:00' }]);
    expect(visitNote(bar, '2030-05-04', '01:00', '01:30')).toBeNull(); // Saturday 1am: Friday's hours
    expect(visitNote(bar, '2030-05-03', '23:00', '01:00')).toBeNull(); // Friday night past midnight
  });
  it('says nothing when the hours are unknown', () => {
    expect(visitNote(null, '2030-05-01', '03:00', null)).toBeNull();
    expect(visitNote(hours(null), '2030-05-01', '03:00', null)).toBeNull();
  });
});

describe('mergeGoogle', () => {
  const mine = hours([{ day: 1, open: '09:00', close: '17:00' }], 'owner', '2030-01-01T00:00:00Z');
  const google = [{ day: 1, open: '10:00', close: '18:00' }];
  it('never replaces the owner\'s hours, only notes that Google differs', () => {
    expect(mergeGoogle(mine, google, NOW)).toEqual({ ...mine, google_differs: true });
    expect(mergeGoogle(mine, mine.periods, NOW).google_differs).toBe(false);
  });
  it('replaces Claude\'s hours with Google\'s, but keeps them when Google has none', () => {
    const claude = hours([{ day: 2, open: '08:00', close: '12:00' }], 'claude');
    expect(mergeGoogle(claude, google, NOW)).toEqual({ periods: google, source: 'google', at: NOW.toISOString() });
    expect(mergeGoogle(claude, null, NOW)).toBe(claude);
  });
  it('records that Google has no hours', () => {
    expect(mergeGoogle(null, null, NOW)).toEqual({ periods: null, source: 'google', at: NOW.toISOString() });
  });
});

describe('hoursStale and needsHours', () => {
  const old = hours([], 'google', '2030-04-01T00:00:00Z');
  it('fetches again only close to the trip, when more than a week old', () => {
    expect(hoursStale(old, '2030-05-01', '2030-04-20', NOW)).toBe(true);
    expect(hoursStale(old, '2030-06-01', '2030-04-20', NOW)).toBe(false); // trip far off
    expect(hoursStale(hours([], 'google', '2030-04-18T00:00:00Z'), '2030-05-01', '2030-04-20', NOW)).toBe(false); // fresh
    expect(hoursStale({ ...old, source: 'owner' }, '2030-05-01', '2030-04-20', NOW)).toBe(false); // the owner's own
  });
  const entry = (over: Partial<Entry>): Entry =>
    ({ id: 'e1', type: 'Restaurants', archived_at: null, custom_metadata: {}, address_lookup: { google: 'x', flag: null, at: '', place_id: 'P1' }, ...over }) as Entry;
  it('fetches hours for trusted places of types that keep hours', () => {
    expect(needsHours(entry({}), '2030-05-01', '2030-04-20')).toBe(true);
    expect(needsHours(entry({ type: 'Stay' }), '2030-05-01', '2030-04-20')).toBe(false);
    expect(needsHours(entry({ address_lookup: { google: 'x', flag: 'several', at: '', place_id: 'P1' } }), '2030-05-01', '2030-04-20')).toBe(false);
    expect(needsHours(entry({ custom_metadata: { opening_hours: hours(null, 'google', new Date().toISOString()) } }), '2030-05-01', '2030-04-20')).toBe(false);
  });
  it('takes hours only from a place without a Check flag', () => {
    expect(hoursPlace({ google: 'x', flag: null, at: '', place_id: 'P1' })).toBe('P1');
    expect(hoursPlace({ google: 'x', flag: 'far', at: '', place_id: 'P1' })).toBeNull();
    expect(hoursPlace(null)).toBeNull();
  });
});

describe('maps function: hours', () => {
  it('accepts an hours request with a place ID', () => {
    expect(parseRequest({ action: 'hours', placeId: ' ChIJ123 ' })).toEqual({ action: 'hours', placeId: 'ChIJ123' });
    expect(typeof parseRequest({ action: 'hours' })).toBe('string');
  });
  it('passes Google\'s periods through, or null', () => {
    expect(hoursFrom({ regularOpeningHours: { periods: [{ open: g(1, 9) }] } })).toEqual({ periods: [{ open: g(1, 9) }] });
    expect(hoursFrom({})).toBeNull();
  });
});

describe('connector: opening hours', () => {
  const ctx: TripContext = {
    trip: { id: 'trip-1', name: 'Test trip', exact_start_date: '2030-05-01', exact_end_date: '2030-05-02', approximate_timing: null, interests: [], home_time_zone: 'America/Toronto', default_time_format: '24h', archived_at: null },
    places: [],
    days: [],
  };
  it('stores Claude\'s hours, marked for review', () => {
    const r = buildEntryPayload({ trip_id: 'trip-1', title: 'Café', type: 'Restaurants', opening_hours: 'Mon-Sat: 8:00-16:00; Sun: closed' }, ctx, undefined, NOW);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const h = (r.payload.custom_metadata as Record<string, OpeningHours>).opening_hours;
    expect(h.source).toBe('claude');
    expect(h.periods).toHaveLength(6);
    expect(r.payload.ai_fields).toHaveProperty(['custom_metadata.opening_hours']);
  });
  it('explains hours it cannot read', () => {
    const r = buildEntryPayload({ trip_id: 'trip-1', title: 'Café', type: 'Restaurants', opening_hours: 'mornings' }, ctx, undefined, NOW);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors[0]).toMatch(/^opening_hours:/);
  });
  it('shows the hours in the entry summary', () => {
    const e = { id: 'e1', trip_id: 'trip-1', title: 'Café', type: 'Restaurants', ai_fields: {}, custom_metadata: { opening_hours: hours([{ day: 1, open: '08:00', close: '16:00' }]) } } as unknown as EntryRow;
    expect(summarizeEntry(e, ctx, 'https://x/').opening_hours).toMatch(/^Mon: 08:00-16:00; Tue: Closed.*\(from Google\)$/);
  });
});
