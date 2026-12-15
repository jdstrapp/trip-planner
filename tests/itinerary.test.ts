import { describe, expect, it } from 'vitest';

import type { Entry, Place, TripDay } from '../src/data/models';
import { DEFAULT_FILTERS, type Filters } from '../src/domain/filters';
import {
  dayWord,
  distanceText,
  freeMinutes,
  freeText,
  groupByType,
  groupIfLong,
  nightText,
  notScheduled,
  notScheduledSummary,
  scopeDays,
  scopePins,
  sections,
  toBookAt,
  tripCounts,
} from '../src/features/plan/itineraryRules';

// Made-up test trip (not the owner's real plans): Lisbon May 1–3, Porto May 3–5, 2030.
const days: TripDay[] = ['2030-05-01', '2030-05-02', '2030-05-03', '2030-05-04', '2030-05-05'].map((date, i) => ({
  id: `d${i + 1}`,
  trip_id: 't1',
  date,
  place_id: i < 2 ? 'lis' : 'opo',
  night_covered: i === 4 ? null : true,
}));
const places: Place[] = [
  { id: 'lis', trip_id: 't1', place_key: 'lisbon', run_index: 1, name: 'Lisbon', country: 'Portugal', first_day: '2030-05-01', last_day: '2030-05-02', night_count: 2, sort_order: 1 },
  { id: 'opo', trip_id: 't1', place_key: 'porto', run_index: 1, name: 'Porto', country: 'Portugal', first_day: '2030-05-03', last_day: '2030-05-05', night_count: 2, sort_order: 2 },
];

let n = 0;
function entry(p: Partial<Entry>): Entry {
  n += 1;
  return {
    id: `e${String(n).padStart(2, '0')}`, trip_id: 't1', title: `Entry ${n}`, description: null, type: 'Sites', stage: 'planned',
    booking_status: 'not_needed', place_id: null, day_id: null, created_via: 'app',
    start_at: null, end_at: null, start_time_zone: null, end_time_zone: null,
    address: null, address_lookup: null, local_address: null, local_name: null, phone: null, website: null, email: null,
    reserve_url: null, notes: null, source: null, source_url: null, checked_at: null,
    pin_status: 'missing', latitude: null, longitude: null, ai_fields: {}, parent_entry_id: null, breakfast_of: null,
    custom_metadata: {}, created_at: '', updated_at: '', archived_at: null,
    stay: null, transport: null, booking: null, payments: [], deadlines: [],
    ...p,
  };
}
const stay = (check_in_day: string, nights: number, p: Partial<Entry> = {}) =>
  entry({ type: 'Stay', stay: { check_in_day, check_in_time: null, nights, check_out_time: null, accommodation_name: null, place_name: 'Lisbon', country: null, breakfast_included: false }, ...p });
const all: Filters = DEFAULT_FILTERS.shared;

describe('scope', () => {
  it('shows every day, a place\'s days, or one day', () => {
    expect(scopeDays({ kind: 'trip' }, days)).toHaveLength(5);
    expect(scopeDays({ kind: 'place', id: 'opo' }, days).map((d) => d.id)).toEqual(['d3', 'd4', 'd5']);
    expect(scopeDays({ kind: 'day', id: 'd2' }, days).map((d) => d.id)).toEqual(['d2']);
  });

  it('groups days in a row by place', () => {
    const s = sections(days, places);
    expect(s.map((x) => [x.place?.name, x.days.length])).toEqual([
      ['Lisbon', 2],
      ['Porto', 3],
    ]);
  });

  it('names the first day, the travel day and the last day', () => {
    expect(days.map((_, i) => dayWord(days, i))).toEqual(['arrive', null, 'travel', null, 'leave']);
  });
});

describe('day bands', () => {
  it('counts the nights of a stay', () => {
    const s = stay('2030-05-03', 2);
    expect(nightText(s, '2030-05-03')).toBe('night 1 of 2');
    expect(nightText(s, '2030-05-04')).toBe('night 2 of 2');
  });

  it('works out free time after the travel between two rows', () => {
    // 10:00 to 12:00 with 22 minutes of travel: 1 h 38 free.
    expect(freeMinutes(600, 720, 22)).toBe(98);
    expect(freeText(98)).toBe('free 1 h 38 min');
    // Under 15 minutes is not worth a line.
    expect(freeMinutes(600, 640, 30)).toBeNull();
    // Travel that does not fit shows how short it is.
    expect(freeMinutes(600, 620, 30)).toBe(-10);
    expect(freeText(-10)).toBe('10 min short');
    // Overlapping rows without travel are an overlap alert, not a free-time line.
    expect(freeMinutes(600, 580, null)).toBeNull();
  });
});

describe('not scheduled', () => {
  const idea = entry({ title: 'B idea', stage: 'idea', place_id: 'lis' });
  const star = entry({ title: 'Z star', stage: 'shortlisted', place_id: 'lis' });
  const undated = entry({ title: 'Booked, no date', booking_status: 'booked', place_id: 'lis' });
  const dated = entry({ title: 'Dated', stage: 'planned', place_id: 'lis', day_id: 'd1' });
  const altHotel = stay('2030-05-01', 2, { title: 'Other hotel', stage: 'shortlisted', place_id: 'lis' });
  const hotel = stay('2030-05-01', 2, { title: 'Hotel', place_id: 'lis' });
  const elsewhere = entry({ title: 'Porto idea', stage: 'idea', place_id: 'opo' });
  const archived = entry({ title: 'Gone', stage: 'idea', place_id: 'lis', archived_at: '2030-01-01' });
  const list = [idea, star, undated, dated, altHotel, hotel, elsewhere, archived];

  it('lists the place\'s entries with no date, and stays that are not Planned', () => {
    expect(notScheduled(list, 'lis', all).map((e) => e.title)).toEqual(['Booked, no date', 'Other hotel', 'Z star', 'B idea']);
  });

  it('follows the shared filter', () => {
    expect(notScheduled(list, 'lis', { ...all, stages: ['idea'] }).map((e) => e.title)).toEqual(['B idea']);
    expect(notScheduled(list, 'lis', { ...all, stages: [...all.stages, 'archived'] }).map((e) => e.title)).toContain('Gone');
  });

  it('sums up the list', () => {
    expect(notScheduledSummary(notScheduled(list, 'lis', all))).toBe('1 to date · 2 starred · 1 idea');
  });

  it('always groups by broad type for opening one type at a time', () => {
    expect(groupByType([idea, star]).map((g) => g.heading)).toEqual([...new Set(groupByType([idea, star]).map((g) => g.heading))]);
    expect(groupByType([idea, star]).flatMap((g) => g.entries)).toHaveLength(2);
    expect(groupByType([])).toEqual([]);
  });

  it('groups by broad type only when the list is long', () => {
    expect(groupIfLong([idea, star])).toEqual([{ heading: null, entries: [idea, star] }]);
    const long = [...Array(9)].map((_, i) => entry({ type: i < 3 ? 'Restaurants' : 'Sites', stage: 'idea' }));
    expect(groupIfLong(long).map((g) => [g.heading, g.entries.length])).toEqual([
      ['Restaurants', 3],
      ['Do and see', 6],
    ]);
    expect(groupIfLong([])).toEqual([]);
  });
});

describe('counts', () => {
  it('counts what is still to book at a place and across the trip', () => {
    const a = entry({ booking_status: 'to_book', place_id: 'lis' });
    const b = entry({ booking_status: 'to_book', place_id: 'lis', stage: 'idea' });
    const c = entry({ booking_status: 'to_book', place_id: 'opo' });
    expect(toBookAt([a, b, c], 'lis')).toBe(1);
    expect(tripCounts([a, b, c], [], []).toBook).toBe(3);
  });
});

describe('map pins (change M)', () => {
  const hotel = stay('2030-05-01', 2, { title: 'Hotel', place_id: 'lis', stage: 'planned' });
  const sight = entry({ title: 'Sight', place_id: 'lis', day_id: 'd1' });
  const cafe = entry({ title: 'Cafe', type: 'Cafés and treats', place_id: 'lis', stage: 'idea' });
  const porto = entry({ title: 'Porto sight', place_id: 'opo', day_id: 'd3' });
  const list = [hotel, sight, cafe, porto];

  it('always shows hotels, and the rest by the filter with a hidden count', () => {
    const r = scopePins({ kind: 'place', id: 'lis' }, list, days, { ...all, types: ['Restaurants'] });
    expect(r.pins.map((p) => [p.entry.title, p.role])).toEqual([['Hotel', 'hotel']]);
    expect(r.hidden).toBe(2);
  });

  it('shows ideas as small pins and Planned entries as stops', () => {
    const r = scopePins({ kind: 'place', id: 'lis' }, list, days, all);
    expect(r.pins.map((p) => [p.entry.title, p.role])).toEqual([
      ['Hotel', 'hotel'],
      ['Sight', 'planned'],
      ['Cafe', 'idea'],
    ]);
  });

  it('a day shows its own plans and the place\'s unscheduled entries', () => {
    const later = entry({ title: 'Later', place_id: 'lis', day_id: 'd2' });
    const r = scopePins({ kind: 'day', id: 'd1' }, [...list, later], days, all);
    expect(r.pins.map((p) => p.entry.title)).toEqual(['Hotel', 'Sight', 'Cafe']);
  });

  it('a day shows its starred (not Planned) dated entries as small pins', () => {
    const starred = entry({ title: 'Lunch spot', type: 'Restaurants', place_id: 'lis', day_id: 'd1', stage: 'shortlisted' });
    const other = entry({ title: 'Other day', place_id: 'lis', day_id: 'd2', stage: 'shortlisted' });
    const r = scopePins({ kind: 'day', id: 'd1' }, [...list, starred, other], days, all);
    expect(r.pins.map((p) => [p.entry.title, p.role])).toEqual([
      ['Hotel', 'hotel'],
      ['Sight', 'planned'],
      ['Cafe', 'idea'],
      ['Lunch spot', 'idea'],
    ]);
  });
});

describe('distance', () => {
  it('reads in metres, then kilometres', () => {
    expect(distanceText(320)).toBe('300 m');
    expect(distanceText(1240)).toBe('1.2 km');
    expect(distanceText(12400)).toBe('12 km');
  });
});

describe('date labels', () => {
  it('reads short in the Days panel and headers', async () => {
    const { shortRange, dayShort, dayLong, placeRange } = await import('../src/features/plan/itineraryRules');
    expect(shortRange('2027-02-14', '2027-02-19')).toBe('Feb 14–19');
    expect(shortRange('2027-02-28', '2027-03-02')).toBe('Feb 28–Mar 2');
    expect(dayShort('2027-02-14')).toBe('Sun 14');
    expect(dayLong('2027-02-14')).toBe('Sun 14 Feb');
    expect(placeRange('2027-02-14', '2027-02-19')).toBe('Sun 14 – Fri 19 Feb');
    expect(placeRange('2027-02-28', '2027-03-02')).toBe('Sun 28 Feb – Tue 2 Mar');
  });
});

describe('stop numbers (map and Itinerary match)', () => {
  it('numbers a place\'s timed Planned entries in time order across its days', async () => {
    const { placeNumbers } = await import('../src/features/plan/itineraryRules');
    const t = (title: string, date: string, time: string, p: Partial<Entry> = {}) =>
      entry({ title, place_id: 'lis', start_at: `${date}T${time}:00.000Z`, start_time_zone: 'UTC', ...p });
    const late = t('Late', '2030-05-01', '18:00');
    const early = t('Early', '2030-05-01', '09:00');
    const next = t('Next day', '2030-05-02', '08:00');
    const idea = t('Idea', '2030-05-01', '10:00', { stage: 'idea' });
    const hotel = stay('2030-05-01', 2, { place_id: 'lis' });
    const n = placeNumbers(days.slice(0, 2), [late, early, next, idea, hotel]);
    expect([n.get(early.id), n.get(late.id), n.get(next.id), n.get(idea.id), n.get(hotel.id)]).toEqual(['1', '2', '3', undefined, undefined]);
  });
});

describe('before the trip', () => {
  it('lists deadlines and payments dated before the first day, by the filter', async () => {
    const { beforeTrip } = await import('../src/features/plan/itineraryRules');
    const pay = (date: string) => ({ label: 'Deposit', amount: 100, currency: 'EUR', due_at: `${date}T00:00:00.000Z`, due_time_zone: 'UTC', paid_at: null, home_amount: null });
    const booked = entry({ title: 'Hotel', booking_status: 'booked', payments: [pay('2030-03-01'), pay('2030-05-02')] });
    const idea = entry({ title: 'Tour', stage: 'idea', booking_status: 'booked', payments: [pay('2030-04-01')] });
    const list = beforeTrip([booked, idea], days, all, '2030-01-01', 'UTC');
    expect(list.map((d) => [d.entry.title, d.date])).toEqual([
      ['Hotel', '2030-03-01'],
      ['Tour', '2030-04-01'],
    ]);
    expect(beforeTrip([booked, idea], days, { ...all, stages: ['planned'] }, '2030-01-01', 'UTC')).toHaveLength(1);
    expect(beforeTrip([booked], days, { ...all, alert: 'to_book' }, '2030-01-01', 'UTC')).toHaveLength(0);
  });
});

describe('map names and colours', () => {
  it('shortens names and groups types into four kinds', async () => {
    const { shortName, mapGroup } = await import('../src/domain/entryTypes');
    expect(shortName('Flight BR 35: Toronto (YYZ) to Taipei (TPE)')).toBe('Flight BR 35');
    expect(shortName('Airport transfer (La Siesta Premium Saigon)')).toBe('Airport transfer');
    expect(shortName('War Remnants Museum and Reunification Palace')).toBe('War Remnants Museum a…');
    expect(['Restaurants', 'Cafés and treats', 'Museums and galleries', 'Tours and tickets', 'Markets', 'To buy or try', 'Stay'].map(mapGroup)).toEqual([
      'eat', 'eat', 'see', 'see', 'shop', 'shop', 'stay',
    ]);
  });
});
