import { describe, expect, it } from 'vitest';

import type { Place, PlaceGuide, TripDay } from '../src/data/models';
import { autoZone, countryCode, countryZones, offsetText, placeZone, searchZones, tripZoneOptions, zoneOfPlaceAt, type ZoneContext } from '../src/domain/zones';

const place = (id: string, name: string, country: string | null, first = '2027-02-14'): Place => ({
  id,
  trip_id: 't',
  place_key: name.toLowerCase(),
  run_index: 0,
  name,
  country,
  first_day: first,
  last_day: first,
  night_count: 1,
  sort_order: 0,
});
const day = (date: string, place_id: string | null): TripDay => ({ id: date, trip_id: 't', date, place_id, night_covered: true });

describe('working out a place time zone', () => {
  it('uses the country when it has one zone, ignoring zones shared with neighbours', () => {
    expect(countryZones('Vietnam')).toEqual(['Asia/Ho_Chi_Minh']);
    expect(placeZone(place('a', 'Hanoi', 'Vietnam'))).toEqual({ zone: 'Asia/Ho_Chi_Minh', how: 'country' });
    expect(placeZone(place('a', 'Lisbon', 'Portugal'))?.zone).toBe('Europe/Lisbon');
  });
  it('accepts common country spellings and codes', () => {
    expect(countryCode('Viet Nam')).toBe('VN');
    expect(countryCode('vietnam')).toBe('VN');
    expect(countryCode('UK')).toBe('GB');
    expect(countryCode('jp')).toBe('JP');
    expect(countryCode('Atlantis')).toBeNull();
  });
  it('matches the town for countries with several zones', () => {
    expect(placeZone(place('a', 'New York', 'USA'))?.zone).toBe('America/New_York');
    expect(placeZone(place('a', 'Toronto', 'Canada'))?.zone).toBe('America/Toronto');
    expect(placeZone(place('a', 'Smallville', 'USA'))).toBeNull();
  });
  it("prefers the owner's choice in the place guide", () => {
    const g = { time_zone: 'Asia/Bangkok' } as PlaceGuide;
    expect(placeZone(place('a', 'Hanoi', 'Vietnam'), g)).toEqual({ zone: 'Asia/Bangkok', how: 'guide' });
  });
});

describe('zones for entries', () => {
  const hcm = place('p1', 'Ho Chi Minh City', 'Vietnam');
  const lis = place('p2', 'Lisbon', 'Portugal', '2027-02-20');
  const c: ZoneContext = {
    days: [day('2027-02-14', 'p1'), day('2027-02-20', 'p2')],
    places: [hcm, lis],
    guides: [],
    homeZone: 'America/Toronto',
  };
  it("a new entry takes its trip day's place zone, else the home zone", () => {
    expect(autoZone(c, '2027-02-14')).toBe('Asia/Ho_Chi_Minh');
    expect(autoZone(c, '2027-02-20')).toBe('Europe/Lisbon');
    expect(autoZone(c, null, 'p2')).toBe('Europe/Lisbon');
    expect(autoZone(c, '2027-03-01')).toBe('America/Toronto');
    expect(zoneOfPlaceAt(c, '2027-03-01')).toBeNull();
  });
  it("offers the trip's zones first, labelled with their places and offsets", () => {
    const o = tripZoneOptions(c, { date: '2027-02-14', device: 'America/Toronto' });
    expect(o.map((x) => x.value)).toEqual(['Asia/Ho_Chi_Minh', 'Europe/Lisbon', 'America/Toronto']);
    expect(o[0].label).toBe('Ho Chi Minh City · Ho Chi Minh (UTC+7)');
    expect(o[2].label).toBe('Home · Toronto (UTC−5)');
  });
  it('shows summer time offsets and half hours', () => {
    expect(offsetText('America/Toronto', '2027-07-01')).toBe('UTC−4');
    expect(offsetText('Asia/Kolkata', '2027-07-01')).toBe('UTC+5:30');
    expect(offsetText('UTC', '2027-07-01')).toBe('UTC');
  });
  it('searches every zone by city or country', () => {
    expect(searchZones('lisbon').map((x) => x.value)).toContain('Europe/Lisbon');
    expect(searchZones('vietnam').map((x) => x.value)).toContain('Asia/Ho_Chi_Minh');
    expect(searchZones('new york')[0]?.label).toMatch(/^New York, United States of America \(UTC/);
    expect(searchZones('')).toEqual([]);
  });
});
