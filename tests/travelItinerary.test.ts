import { describe, expect, it } from 'vitest';

import type { Entry, TripDay } from '../src/data/models';
import { itineraryDays, itineraryStart, typeSymbol } from '../src/features/travel/itinerary';
import { clusterMarks, labelShown, zoomOf } from '../src/features/travel/mapLayout';
import type { MapMark } from '../src/features/travel/mapTypes';

// Made-up test trip (not the owner's real plans): Taipei Feb 15–16, 2030.
const days: TripDay[] = ['2030-02-16', '2030-02-15', '2030-02-17'].map((date) => ({ id: `d-${date}`, trip_id: 't1', date, place_id: 'tpe', night_covered: true }));

let n = 0;
function entry(p: Partial<Entry>): Entry {
  n += 1;
  return {
    id: `e${n}`,
    trip_id: 't1',
    title: `Entry ${n}`,
    description: null,
    type: 'Sites',
    stage: 'planned',
    booking_status: 'not_needed',
    place_id: 'tpe',
    day_id: null,
    created_via: 'app',
    start_at: null,
    end_at: null,
    start_time_zone: null,
    end_time_zone: null,
    address: null,
    address_lookup: null,
    local_address: null,
    local_name: null,
    phone: null,
    website: null,
    email: null,
    reserve_url: null,
    notes: null,
    source: null,
    source_url: null,
    checked_at: null,
    pin_status: 'missing',
    latitude: null,
    longitude: null,
    ai_fields: {},
    parent_entry_id: null,
    breakfast_of: null,
    custom_metadata: {},
    created_at: '',
    updated_at: '',
    archived_at: null,
    stay: null,
    transport: null,
    booking: null,
    payments: [],
    deadlines: [],
    ...p,
  } as Entry;
}

describe('iPhone Itinerary (V3.2)', () => {
  const hotel = entry({
    title: 'Hotel',
    type: 'Stay',
    booking_status: 'booked',
    stay: {
      check_in_day: '2030-02-15',
      check_in_time: '14:00',
      nights: 2,
      check_out_time: '11:00',
      accommodation_name: null,
      place_name: 'Taipei',
      country: 'Taiwan',
      breakfast_included: false,
    },
  });
  // Taipei is UTC+8: 19:00 local is 11:00 UTC.
  const dinner = entry({ title: 'Dinner', type: 'Restaurants', start_at: '2030-02-15T11:00:00Z', start_time_zone: 'Asia/Taipei', booking_status: 'booked' });
  const walk = entry({ title: 'Walk', start_at: '2030-02-16T05:00:00Z', start_time_zone: 'Asia/Taipei' });
  const flight = entry({
    title: 'Flight BR 391',
    type: 'Getting around',
    booking_status: 'booked',
    transport: {
      transport_mode: 'flight',
      origin: 'TPE',
      destination: 'SGN',
      departure_at: '2030-02-17T01:10:00Z',
      departure_time_zone: 'Asia/Taipei',
      arrival_at: '2030-02-17T04:05:00Z',
      arrival_time_zone: 'Asia/Ho_Chi_Minh',
      provider_number: 'BR 391',
      seats: null,
      route_reference: null,
    },
  });
  const idea = entry({ title: 'Idea', stage: 'idea' });
  const list = itineraryDays(days, [dinner, hotel, walk, flight, idea]);

  it('lists the days in order, with stays on check-in and check-out days only', () => {
    expect(list.map((d) => d.day.date)).toEqual(['2030-02-15', '2030-02-16', '2030-02-17']);
    expect(list[0].rows.map((r) => [r.entry.title, r.kind, r.time])).toEqual([
      ['Hotel', 'check-in', '14:00'],
      ['Dinner', 'event', '19:00'],
    ]);
    expect(list[1].rows.map((r) => r.entry.title)).toEqual(['Walk']);
    expect(list[2].rows.map((r) => [r.entry.title, r.kind, r.time])).toEqual([
      ['Flight BR 391', 'journey', '09:10'],
      ['Hotel', 'check-out', '11:00'],
    ]);
  });

  it("shows your own leaving time, with the hotel's rule beside it (change request 110)", () => {
    const early = { ...hotel, end_at: '2030-02-16T22:00:00Z', end_time_zone: 'Asia/Taipei' };
    const out = itineraryDays(days, [early])[2].rows[0];
    expect([out.kind, out.time, out.policy]).toEqual(['check-out', '06:00', '11:00']);
    expect(itineraryDays(days, [hotel])[2].rows[0].policy).toBeNull();
  });

  it('gives a journey both ends, and marks fixed, planned and booked', () => {
    const f = list[2].rows[0];
    expect(f.arrive).toEqual({ date: '2030-02-17', time: '11:05', zone: 'Asia/Ho_Chi_Minh' });
    expect([f.fixed, f.booked]).toEqual([true, true]);
    expect([list[1].rows[0].fixed, list[1].rows[0].booked]).toEqual([false, false]);
  });

  it('opens on today during the trip, else the first day', () => {
    expect(itineraryStart(days, '2030-02-16')).toBe(1);
    expect(itineraryStart(days, '2029-12-01')).toBe(0);
    expect(itineraryStart(days, '2031-01-01')).toBe(0);
  });

  it('has a symbol for each type', () => {
    expect(typeSymbol(flight)).toBe('airplane');
    expect(typeSymbol(hotel)).toBe('bed.double.fill');
    expect(typeSymbol(dinner)).toBe('fork.knife');
  });
});

describe('iPhone map labels and clusters (V3.2)', () => {
  const mark = (id: string, kind: MapMark['kind'], lat: number, lng: number): MapMark => ({ id, kind, label: id, at: { lat, lng } });
  it('names only the hotel, next, stops and the chosen pin until street level', () => {
    expect(labelShown(mark('a', 'near', 0, 0), 12, null)).toBe(false);
    expect(labelShown(mark('a', 'near', 0, 0), 12, 'a')).toBe(true);
    expect(labelShown(mark('h', 'hotel', 0, 0), 12, null)).toBe(true);
    expect(labelShown(mark('a', 'near', 0, 0), 15.2, null)).toBe(true);
    expect(Math.round(zoomOf(360 / 2 ** 12))).toBe(12);
  });
  it('merges close dots into a count, never the hotel or the chosen pin', () => {
    const ms = [
      mark('h', 'hotel', 43.65, -79.38),
      mark('a', 'near', 43.6501, -79.3801),
      mark('b', 'near', 43.6502, -79.3802),
      mark('c', 'near', 43.6503, -79.3803),
      mark('far', 'near', 43.7, -79.5),
    ];
    const r = clusterMarks(ms, 12, 'c');
    expect(r.marks.map((m) => m.id).sort()).toEqual(['c', 'far', 'h']);
    expect(r.clusters).toHaveLength(1);
    expect(r.clusters[0].count).toBe(2);
    expect(clusterMarks(ms, 17, null).clusters).toHaveLength(0);
  });
});
