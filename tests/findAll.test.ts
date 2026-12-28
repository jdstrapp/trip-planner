import { describe, expect, it } from 'vitest';

import type { Entry, Place, TripDay } from '../src/data/models';
import { entryRefs, falseFar, judge, keepPin, needsAutoLookup, needsPin, pinQuery } from '../src/features/maps/findAll';

const e = (p: Partial<Entry>) => ({ title: 'Bún chả Hương Liên', address: null, local_address: null, archived_at: null, transport: null, breakfast_of: null, pin_status: 'missing', ...p }) as Entry;
const hanoi = { lat: 21.03, lng: 105.85 };
const at = (lat: number, lng: number, pin_status = 'verified') => ({ lat, lng, pin_status });

describe('find all on the map', () => {
  it('picks the entries that still need a pin', () => {
    expect(needsPin(e({}))).toBe(true);
    expect(needsPin(e({ pin_status: 'approximate' }))).toBe(true);
    expect(needsPin(e({ pin_status: 'verified' }))).toBe(false);
    expect(needsPin(e({ archived_at: '2027-01-01' }))).toBe(false);
    expect(needsPin(e({ transport: {} as Entry['transport'] }))).toBe(false);
  });

  it('searches the address, else the name in its place', () => {
    expect(pinQuery(e({ address: ' 24 Lê Văn Hưu ' }), 'Hanoi')).toEqual({ query: '24 Lê Văn Hưu', byName: false });
    expect(pinQuery(e({ local_address: 'số 24' }), null)).toEqual({ query: 'số 24', byName: false });
    expect(pinQuery(e({}), 'Hanoi')).toEqual({ query: 'Bún chả Hương Liên, Hanoi', byName: true });
    expect(pinQuery(e({}), null)).toBeNull();
  });

  it('pins one clear answer, asks when there are several, trusts names only nearby', () => {
    expect(judge([at(21.02, 105.85)], false, hanoi).kind).toBe('one');
    expect(judge([at(21.02, 105.85), at(21.05, 105.8)], false, hanoi).kind).toBe('choose');
    expect(judge([], false, hanoi).kind).toBe('none');
    // By name: a match in another country, or only a town, does not count.
    expect(judge([at(10.77, 106.7)], true, hanoi).kind).toBe('none');
    expect(judge([at(21.03, 105.85, 'approximate')], true, hanoi).kind).toBe('none');
    expect(judge([at(21.02, 105.85), at(10.77, 106.7)], true, hanoi).kind).toBe('one');
  });
});

describe('automatic lookup of addresses never checked with Google', () => {
  const lookup = { google: 'x', flag: null, at: '2030-01-01T00:00:00Z' };

  it('looks up every live address without a lookup, pinned or not', () => {
    expect(needsAutoLookup(e({ address: '24 Lê Văn Hưu' }))).toBe(true);
    expect(needsAutoLookup(e({ address: '24 Lê Văn Hưu', pin_status: 'verified', latitude: 21, longitude: 105 }))).toBe(true);
    expect(needsAutoLookup(e({ address: '24 Lê Văn Hưu', address_lookup: lookup }))).toBe(false);
    expect(needsAutoLookup(e({ address: '  ' }))).toBe(false);
    expect(needsAutoLookup(e({ address: '24 Lê Văn Hưu', archived_at: '2027-01-01' }))).toBe(false);
    expect(needsAutoLookup(e({ address: 'Airport', transport: {} as Entry['transport'] }))).toBe(false);
  });

  it('keeps an exact pin, and any pin when the lookup found none', () => {
    const found = { latitude: 21.5, longitude: 105.5, pin_status: 'verified' as const };
    const none = { latitude: null, longitude: null, pin_status: 'missing' as const };
    expect(keepPin({ latitude: 21, longitude: 105, pin_status: 'verified' }, found)).toEqual({ latitude: 21, longitude: 105, pin_status: 'verified' });
    expect(keepPin({ latitude: 21, longitude: 105, pin_status: 'approximate' }, none)).toEqual({ latitude: 21, longitude: 105, pin_status: 'approximate' });
    expect(keepPin({ latitude: 21, longitude: 105, pin_status: 'approximate' }, found)).toEqual(found);
    expect(keepPin({ latitude: null, longitude: null, pin_status: 'missing' }, found)).toEqual(found);
  });
});

describe('"more than 50 km from this place" (change request 93)', () => {
  // Made-up trip in the shape that gave false warnings: a far first city, a wide region, a city visited twice.
  const places = [
    { id: 'tpe', name: 'Taipei' },
    { id: 'sgn', name: 'Ho Chi Minh City' },
    { id: 'delta', name: 'Mekong Delta' },
    { id: 'han1', name: 'Hanoi' },
    { id: 'hills', name: 'Hills' },
    { id: 'han2', name: 'Hanoi' },
  ] as Place[];
  const days = ['tpe', 'sgn', 'delta', 'delta', 'han1', 'hills', 'han2'].map((place_id, i) => ({ id: `d${i}`, date: `2027-01-0${i + 1}`, place_id })) as TripDay[];
  const pin = (id: string, day: number | null, place_id: string, latitude: number, longitude: number, p: Partial<Entry> = {}) => e({ id, day_id: day === null ? null : `d${day}`, place_id, latitude, longitude, pin_status: 'verified', ...p });
  const stay = (id: string, day: number, lat: number, lng: number, p: Partial<Entry> = {}) => pin(id, day, days[day].place_id!, lat, lng, { stay: { check_in_day: days[day].date, nights: 1 } as Entry['stay'], ...p });
  const far = { pin_status: 'approximate' as const, address_lookup: { google: 'x', flag: 'far' as const, at: '2026-12-27T00:00:00Z' } };
  const taipei = stay('hotel-tpe', 0, 25.05, 121.51);
  const benTre = stay('hotel-ben', 2, 10.24, 106.37);
  const canTho = stay('hotel-can', 3, 10.03, 105.79, far);
  const all = [taipei, benTre, canTho];
  const wrong = (x: Entry, list = all) => falseFar(x, [...list, x], days, places);

  it('does not compare with a hotel in another town', () => {
    expect(wrong(pin('museum', 1, 'sgn', 10.78, 106.7, far))).toBe(true);
    expect(entryRefs(pin('museum', 1, 'sgn', 10.78, 106.7), all, days, places)).toEqual([]);
  });
  it('on a travel day, the place you leave counts too', () => {
    const cafe = pin('cafe', null, 'sgn', 10.77, 106.7);
    expect(wrong(pin('breakfast', 2, 'delta', 10.78, 106.69, far), [benTre, cafe])).toBe(true);
  });
  it('compares with the nearest hotel of a wide region', () => {
    expect(wrong(pin('temple', 3, 'delta', 10.035, 105.788, far))).toBe(true);
  });
  it('takes the place from the date, also before the entry has one', () => {
    expect(entryRefs(e({ id: 'new', day_id: 'd3', place_id: null }), all, days, places)[0]).toEqual({ lat: 10.24, lng: 106.37 });
  });
  it('uses exact pins of the place, and both visits to a city', () => {
    const lake = pin('lake', null, 'han1', 21.03, 105.85);
    expect(wrong(stay('hotel-han', 6, 21.04, 105.84, far), [taipei, lake])).toBe(true);
  });
  it('still warns when the pin is far from everything known in its place', () => {
    const lake = pin('lake', null, 'han1', 21.03, 105.85);
    expect(wrong(pin('elsewhere', null, 'han1', 10.78, 106.7, far), [taipei, lake])).toBe(false);
  });
  it('leaves other warnings alone', () => {
    expect(wrong(pin('m', 1, 'sgn', 10.78, 106.7, { address_lookup: { google: 'x', flag: 'mismatch', at: '' } }))).toBe(false);
  });
});
