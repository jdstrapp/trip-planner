import { describe, expect, it } from 'vitest';

import type { Entry } from '../src/data/models';
import { bookedKind, bookedText, chooseMode, dayDistanceParts, dayStartHotel, distanceTotals, durationText, kmText, legPlan, legText, onePlace, pinState, routeStops, transportQuery, type Stop } from '../src/domain/route';

// Made-up test data: one day with a hotel, two sights and a ride.
let n = 0;
function entry(p: Partial<Entry>): Entry {
  n += 1;
  return {
    id: `r${n}`, trip_id: 't1', title: `Stop ${n}`, description: null, type: 'Sites', stage: 'planned',
    booking_status: 'not_needed', place_id: null, day_id: null, created_via: 'app',
    start_at: null, end_at: null, start_time_zone: null, end_time_zone: null,
    address: null, address_lookup: null, local_address: null, local_name: null, phone: null, website: null, email: null,
    reserve_url: null, notes: null, source: null, source_url: null, checked_at: null,
    pin_status: 'verified', latitude: 1, longitude: 2, ai_fields: {}, parent_entry_id: null, breakfast_of: null,
    custom_metadata: {}, created_at: '', updated_at: '', archived_at: null,
    stay: null, transport: null, booking: null, payments: [], deadlines: [],
    ...p,
  };
}
const hotel = (title: string) =>
  entry({ title, type: 'Stay', stay: { check_in_day: '2030-05-01', check_in_time: null, nights: 2, check_out_time: null, accommodation_name: null, place_name: 'X', country: null, breakfast_included: false } });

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
    expect(stops.map((s) => `${s.mark} ${s.title}`)).toEqual(['H Hotel A', '1 Museum', '2 Lunch', 'H Hotel B']);
  });

  it('never makes a leg from a place to itself', () => {
    const stops = routeStops({ entries: [museum, lunch], startHotel: a, endHotel: a, timeOf: (e) => times.get(e.id) ?? null });
    expect(stops.map((s) => s.title)).toEqual(['Hotel A', 'Museum', 'Lunch', 'Hotel A']);
    const only = routeStops({ entries: [], startHotel: a, endHotel: a, timeOf: () => null });
    expect(only).toHaveLength(1);
  });

  it('gives no travel time for missing pins, and an estimate marked approximate for approximate ones', () => {
    const rough = entry({ pin_status: 'approximate' });
    const none = entry({ pin_status: 'missing', latitude: null, longitude: null });
    expect(pinState(rough)).toBe('approximate');
    expect(pinState(none)).toBe('missing');
    const stops = routeStops({ entries: [museum, rough, none, lunch], startHotel: null, endHotel: null, timeOf: () => 600 });
    const by = (title: string) => stops.find((s) => s.title === title)!;
    expect(legPlan(by('Museum'), by(rough.title))).toEqual({ kind: 'fetch', override: null, approx: true });
    expect(legPlan(by(none.title), by('Museum')).kind).toBe('skip');
    expect(legPlan(by('Museum'), by('Lunch'))).toEqual({ kind: 'fetch', override: null });
    const ridden = entry({ title: 'Bar', custom_metadata: { leg_mode: 'ride' } });
    const two = routeStops({ entries: [museum, ridden], startHotel: null, endHotel: null, timeOf: (e) => (e.id === museum.id ? 600 : 700) });
    expect(legPlan(two[0], two[1])).toEqual({ kind: 'fetch', override: 'ride' });
  });

  it('adds both ends of a flight at its times, with the flight as a booked leg', () => {
    const flight = entry({ title: 'VJ 941', transport: { transport_mode: 'flight', origin: 'TPE', destination: 'SGN' } as Entry['transport'] });
    const airports = new Map([[`${flight.id}:from`, { lat: 25.08, lng: 121.23, pin: 'exact' as const }], [`${flight.id}:to`, { lat: 10.82, lng: 106.66, pin: 'exact' as const }]]);
    const stops = routeStops({
      entries: [flight],
      startHotel: null,
      endHotel: b,
      timeOf: () => null,
      transportTimes: () => ({ dep: 8 * 60, arr: 11 * 60 }),
      endpoint: (e, end) => airports.get(`${e.id}:${end}`) ?? null,
    });
    expect(stops.map((s) => `${s.mark} ${s.title}`)).toEqual(['✈ TPE', '✈ SGN', 'H Hotel B']);
    expect(legPlan(stops[0], stops[1], 240)).toEqual({ kind: 'booked', minutes: 240 });
    expect(legPlan(stops[1], stops[2])).toEqual({ kind: 'fetch', override: null });
    // An overnight arrival tomorrow: only the departure is on this day.
    expect(routeStops({ entries: [flight], startHotel: null, endHotel: null, timeOf: () => null, transportTimes: () => ({ dep: 1380, arr: null }) })).toHaveLength(1);
  });

  it('treats a ride with no From or To as the booked way to the next stop', () => {
    const flight = entry({ title: 'BR 391', transport: { transport_mode: 'flight', origin: 'Taipei (TPE)', destination: 'Ho Chi Minh City (SGN)' } as Entry['transport'] });
    const transfer = entry({ title: 'Airport transfer', transport: { transport_mode: 'ride', origin: null, destination: null } as unknown as Entry['transport'] });
    const pin = { lat: 1, lng: 1, pin: 'exact' as const };
    const stops = routeStops({
      entries: [flight, transfer],
      startHotel: a,
      endHotel: b,
      timeOf: () => null,
      transportTimes: (e) => (e.id === flight.id ? { dep: 550, arr: 690 } : { dep: 720, arr: 765 }),
      endpoint: () => pin,
    });
    expect(stops.map((s) => s.mark)).toEqual(['H', '✈', '✈', 'H']);
    expect(stops[3].via?.id).toBe(transfer.id);
    expect(legPlan(stops[2], stops[3], 45)).toEqual({ kind: 'booked', minutes: 45 });
  });

  it('gives no travel line where a ride ends at the next stop (the transfer to the hotel)', () => {
    const flight = entry({ title: 'BR 391', transport: { transport_mode: 'flight', origin: 'Taipei (TPE)', destination: 'Ho Chi Minh City (SGN)' } as Entry['transport'] });
    const transfer = entry({ title: 'Airport transfer', transport: { transport_mode: 'ride', origin: 'Tan Son Nhat (SGN)', destination: 'La Siesta Premium Saigon' } as Entry['transport'] });
    const siesta = { ...hotel('La Siesta Premium Saigon'), latitude: 10.77, longitude: 106.7, custom_metadata: { leg_mode: 'ride' } };
    // The transfer's end was looked up elsewhere: the name still says it is the hotel.
    const pins = new Map([[`${flight.id}:to`, { lat: 10.818, lng: 106.659 }], [`${transfer.id}:from`, { lat: 10.8185, lng: 106.6592 }], [`${transfer.id}:to`, { lat: 10.9, lng: 106.9 }]]);
    const stops = routeStops({
      entries: [flight, transfer],
      startHotel: null,
      endHotel: siesta,
      timeOf: () => null,
      transportTimes: (e) => (e.id === flight.id ? { dep: null, arr: 695 } : { dep: 735, arr: 780 }),
      endpoint: (e, end) => {
        const p = pins.get(`${e.id}:${end}`);
        return p ? { ...p, pin: 'exact' as const } : null;
      },
    });
    expect(stops.map((s) => s.title)).toEqual(['Ho Chi Minh City (SGN)', 'Tan Son Nhat (SGN)', 'La Siesta Premium Saigon', 'La Siesta Premium Saigon']);
    expect(legPlan(stops[0], stops[1])).toEqual({ kind: 'same' }); // off the plane, onto the transfer: same airport
    expect(legPlan(stops[1], stops[2], 45)).toEqual({ kind: 'booked', minutes: 45 });
    expect(legPlan(stops[2], stops[3])).toEqual({ kind: 'same' }); // the transfer ends at the hotel
    // Two ordinary sights side by side keep their short walk.
    const cafe = entry({ title: 'Cafe' });
    const two = routeStops({ entries: [museum, cafe], startHotel: null, endHotel: null, timeOf: (e) => (e.id === museum.id ? 600 : 700) });
    expect(legPlan(two[0], two[1]).kind).toBe('fetch');
  });

  it('totals the day by mode: route distances, booked trips as a straight line', () => {
    const flight = entry({ title: 'BR 391', transport: { transport_mode: 'flight', origin: 'TPE', destination: 'SGN' } as Entry['transport'] });
    const stop = (e: Entry, kind: Stop['kind'], at: Stop['at']): Stop => ({ key: `${e.id}:${kind}`, entry: e, mark: '', role: 'stop', kind, title: e.title, at });
    const tpe = stop(flight, 'from', { lat: 25.08, lng: 121.23, pin: 'exact' });
    const sgn = stop(flight, 'to', { lat: 10.82, lng: 106.66, pin: 'exact' });
    const m = stop(museum, 'stop', { lat: 10.77, lng: 106.7, pin: 'exact' });
    const l = stop(lunch, 'stop', { lat: 10.78, lng: 106.7, pin: 'approximate' });
    const parts = dayDistanceParts([
      { from: tpe, to: sgn, booked: { minutes: 205 }, leg: null, mode: null },
      { from: sgn, to: m, booked: null, leg: { meters: 9400 }, mode: 'ride' },
      { from: m, to: l, booked: null, leg: { meters: 1200 }, mode: 'walk' },
      { from: l, to: m, booked: null, leg: { meters: 1300 }, mode: 'walk' },
      { from: m, to: m, same: true, booked: null, leg: null, mode: null },
      { from: m, to: l, booked: null, leg: null, mode: 'walk' }, // no route found: not counted
    ]);
    const totals = distanceTotals(parts);
    expect(totals.map((t) => t.label)).toEqual(['Walk', 'Ride', 'Flight']);
    expect(kmText(totals[0].meters)).toBe('2.5 km');
    expect(kmText(totals[1].meters)).toBe('9.4 km');
    expect(totals[2].meters).toBeGreaterThan(2_000_000); // Taipei to Saigon, about 2,200 km in a straight line
    expect(kmText(2_203_400)).toBe('2,203 km');
    expect(kmText(30)).toBe('0.1 km');
    expect(bookedKind('rental_car')).toBe('drive');
    expect(bookedKind('ride')).toBe('ride');
  });

  it("starts the day at last night's hotel, or with today's journey on an arrival day (item 19)", () => {
    expect(dayStartHotel('Taipei hotel', 'Saigon hotel', true)).toBe('Taipei hotel');
    expect(dayStartHotel(null, 'Saigon hotel', true)).toBeNull(); // flew in: the day starts at the airport
    expect(dayStartHotel(null, 'Saigon hotel', false)).toBe('Saigon hotel');
  });

  it('looks up airports and stations by their names', () => {
    expect(transportQuery('TPE', 'flight')).toBe('TPE airport');
    expect(transportQuery('Ga Hà Nội', 'train')).toBe('Ga Hà Nội');
    expect(transportQuery('Hue', 'train')).toBe('Hue station');
    expect(transportQuery('Sapa', 'bus')).toBe('Sapa bus station');
    expect(transportQuery('Bến xe Mỹ Đình', 'bus')).toBe('Bến xe Mỹ Đình');
    expect(transportQuery('Cat Ba', 'ferry')).toBe('Cat Ba ferry terminal');
    expect(transportQuery('Tuan Chau Pier', 'ferry')).toBe('Tuan Chau Pier');
    expect(transportQuery('Taipei (TPE)', 'flight')).toBe('TPE Taipei airport');
    expect(transportQuery('Ho Chi Minh City (SGN)', 'flight')).toBe('SGN Ho Chi Minh City airport');
    expect(transportQuery('Tan Son Nhat Airport', 'flight')).toBe('Tan Son Nhat Airport');
    expect(transportQuery('Hanoi', 'train')).toBe('Hanoi station');
    expect(transportQuery('Hotel lobby', 'ride')).toBe('Hotel lobby');
    expect(transportQuery('  ', 'ride')).toBeNull();
  });

  it('walks an hour or less, else uses the place mode, unless the owner chose', () => {
    expect(chooseMode(null, 60, 'ride')).toBe('walk');
    expect(chooseMode(null, 61, 'ride')).toBe('ride');
    expect(chooseMode(null, 61, null)).toBe('transit');
    expect(chooseMode('drive', 5, null)).toBe('drive');
    expect(chooseMode(null, null, 'ride')).toBeNull();
    expect(legText(18, 'walk')).toBe('18 min walk');
    expect(legText(75, 'transit')).toBe('1 h 15 min by transit');
    expect(durationText(185)).toBe('3 h 05 min');
    expect(durationText(120)).toBe('2 h');
    expect(bookedText('flight', 185)).toBe('Flight · 3 h 05 min');
    expect(bookedText('flight', null)).toBe('Flight');
  });
});

describe('checking a typed address', () => {
  it('takes the only answer, or the first when all are at the same spot; else asks', () => {
    const p = (lat: number, lng: number) => ({ lat, lng });
    expect(onePlace([])).toBeNull();
    expect(onePlace([p(10.77, 106.7)])).toEqual(p(10.77, 106.7));
    expect(onePlace([p(10.77, 106.7), p(10.7705, 106.7005)])).toEqual(p(10.77, 106.7));
    expect(onePlace([p(10.77, 106.7), p(10.8, 106.66)])).toBeNull();
  });
});
