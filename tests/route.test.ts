import { describe, expect, it } from 'vitest';

import type { Entry } from '../src/data/models';
import { chooseMode, legPlan, legText, pinState, routeStops } from '../src/domain/route';

// Made-up test data: one day with a hotel, two sights and a ride.
let n = 0;
function entry(p: Partial<Entry>): Entry {
  n += 1;
  return {
    id: `r${n}`, trip_id: 't1', title: `Stop ${n}`, description: null, type: 'Sites', stage: 'planned',
    booking_status: 'not_needed', place_id: null, day_id: null, created_via: 'app',
    start_at: null, end_at: null, start_time_zone: null, end_time_zone: null,
    address: null, local_address: null, local_name: null, phone: null, website: null, email: null,
    reserve_url: null, notes: null, source: null, source_url: null, checked_at: null,
    pin_status: 'verified', latitude: 1, longitude: 2, ai_fields: {}, parent_entry_id: null, breakfast_of: null,
    custom_metadata: {}, created_at: '', updated_at: '', archived_at: null,
    stay: null, transport: null, booking: null, payments: [], deadlines: [],
    ...p,
  };
}
const hotel = (title: string) =>
  entry({ title, type: 'Stay', stay: { check_in_day: '2030-05-01', check_in_time: null, nights: 2, check_out_time: null, accommodation_name: null, place_name: 'X', country: null, planned_arrival_time: null, planned_departure_time: null, breakfast_included: false } });

describe('day route', () => {
  const a = hotel('Hotel A');
  const b = hotel('Hotel B');
  const museum = entry({ title: 'Museum' });
  const lunch = entry({ title: 'Lunch' });
  const untimed = entry({ title: 'Someday' });
  const ride = entry({ title: 'Ride', transport: {} as Entry['transport'] });
  const times = new Map<string, number | null>([[museum.id, 600], [lunch.id, 720], [untimed.id, null], [ride.id, 800], [a.id, 660]]);

  it('orders timed stops between the morning and evening hotels, numbering sights', () => {
    const stops = routeStops({ entries: [lunch, museum, untimed, ride], startHotel: a, endHotel: b, timeOf: (e) => times.get(e.id) ?? null });
    expect(stops.map((s) => `${s.mark} ${s.entry.title}`)).toEqual(['H Hotel A', '1 Museum', '2 Lunch', 'H Hotel B']);
  });

  it('never makes a leg from a place to itself', () => {
    const stops = routeStops({ entries: [museum, lunch], startHotel: a, endHotel: a, timeOf: (e) => times.get(e.id) ?? null });
    expect(stops.map((s) => s.entry.title)).toEqual(['Hotel A', 'Museum', 'Lunch', 'Hotel A']);
    const only = routeStops({ entries: [], startHotel: a, endHotel: a, timeOf: () => null });
    expect(only).toHaveLength(1);
  });

  it('gives no travel time for missing or approximate pins', () => {
    const rough = entry({ pin_status: 'approximate' });
    const none = entry({ pin_status: 'missing', latitude: null, longitude: null });
    expect(pinState(rough)).toBe('approximate');
    expect(pinState(none)).toBe('missing');
    expect(legPlan(museum, rough).kind).toBe('skip');
    expect(legPlan(none, museum).kind).toBe('skip');
    expect(legPlan(museum, lunch)).toMatchObject({ kind: 'fetch', override: null });
    expect(legPlan(museum, entry({ custom_metadata: { leg_mode: 'ride' } }))).toMatchObject({ override: 'ride' });
  });

  it('walks an hour or less, else uses the place mode, unless the owner chose', () => {
    expect(chooseMode(null, 60, 'ride')).toBe('walk');
    expect(chooseMode(null, 61, 'ride')).toBe('ride');
    expect(chooseMode(null, 61, null)).toBe('transit');
    expect(chooseMode('drive', 5, null)).toBe('drive');
    expect(chooseMode(null, null, 'ride')).toBeNull();
    expect(legText(18, 'walk')).toBe('18 min walk');
    expect(legText(75, 'transit')).toBe('1 h 15 min by transit');
  });
});
