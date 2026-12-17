import { describe, expect, it } from 'vitest';

import type { Entry, Place, TripDay } from '../src/data/models';
import { dayList } from '../src/features/travel/dayList';

// Made-up test trip (not the owner's real plans): Lisbon May 1–2, Porto May 3, 2030.
const days: TripDay[] = ['2030-05-03', '2030-05-01', '2030-05-02'].map((date) => ({
  id: `d-${date}`,
  trip_id: 't1',
  date,
  place_id: date < '2030-05-03' ? 'lis' : 'opo',
  night_covered: true,
}));
const places: Place[] = [
  { id: 'opo', trip_id: 't1', place_key: 'porto', run_index: 1, name: 'Porto', country: 'Portugal', first_day: '2030-05-03', last_day: '2030-05-03', night_count: 1, sort_order: 2 },
  { id: 'lis', trip_id: 't1', place_key: 'lisbon', run_index: 1, name: 'Lisbon', country: 'Portugal', first_day: '2030-05-01', last_day: '2030-05-02', night_count: 2, sort_order: 1 },
];

let n = 0;
function entry(p: Partial<Entry>): Entry {
  n += 1;
  return {
    id: `e${n}`, trip_id: 't1', title: `Entry ${n}`, description: null, type: 'Sites', stage: 'planned',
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

describe('iPhone trip list (V3.0)', () => {
  // Lisbon is UTC+1 in May: 18:00 local is 17:00 UTC.
  const dinner = entry({ title: 'Dinner', start_at: '2030-05-01T17:00:00Z', start_time_zone: 'Europe/Lisbon' });
  const lunch = entry({ title: 'Lunch', start_at: '2030-05-01T11:30:00Z', start_time_zone: 'Europe/Lisbon' });
  const hotel = entry({
    title: 'Hotel',
    type: 'Stay',
    stay: { check_in_day: '2030-05-01', check_in_time: null, nights: 2, check_out_time: null, accommodation_name: null, place_name: 'Lisbon', country: null, breakfast_included: false },
  });
  const idea = entry({ title: 'Tram 28', stage: 'idea', place_id: 'lis' });
  const porto = entry({ title: 'Bookshop', stage: 'shortlisted', place_id: 'opo' });
  const gone = entry({ title: 'Archived', start_at: '2030-05-01T10:00:00Z', start_time_zone: 'Europe/Lisbon', archived_at: '2030-04-01T00:00:00Z' });
  const sections = dayList(days, places, [dinner, lunch, hotel, idea, porto, gone]);

  it('lists the days in date order with their place', () => {
    expect(sections.slice(0, 3).map((s) => [s.date, s.title])).toEqual([
      ['2030-05-01', 'Lisbon'],
      ['2030-05-02', 'Lisbon'],
      ['2030-05-03', 'Porto'],
    ]);
  });

  it('puts a day\'s entries in time order, stays first, archived left out', () => {
    expect(sections[0].entries.map((e) => e.title)).toEqual(['Hotel', 'Lunch', 'Dinner']);
    expect(sections[2].entries.map((e) => e.title)).toEqual(['Hotel']); // check-out day
  });

  it('lists entries without a date under Not scheduled, by place in trip order', () => {
    expect(sections.slice(3).map((s) => [s.title, s.entries.map((e) => e.title)])).toEqual([
      ['Not scheduled · Lisbon', ['Tram 28']],
      ['Not scheduled · Porto', ['Bookshop']],
    ]);
  });
});
