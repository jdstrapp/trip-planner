import { describe, expect, it } from 'vitest';

import type { Entry } from '../src/data/models';
import { directionsOrigin, directionsUrl, mapTarget, money, placeQuery, stayForNight, telUrl } from '../src/features/entries/facts';

// Made-up test data: two hotels, May 1–3 and May 3–5, 2030.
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
const stay = (title: string, check_in_day: string, nights: number, p: Partial<Entry> = {}) =>
  entry({
    title, type: 'Stay', address: `${title} street`,
    stay: { check_in_day, check_in_time: null, nights, check_out_time: null, accommodation_name: null, place_name: 'X', country: null, breakfast_included: false },
    ...p,
  });

describe('details panel row actions', () => {
  const a = stay('Hotel A', '2030-05-01', 2);
  const b = stay('Hotel B', '2030-05-03', 2);
  const idea = stay('Hotel Idea', '2030-05-03', 2, { stage: 'idea' });
  const all = [a, b, idea];

  it('finds the hotel for a night, ignoring ideas', () => {
    expect(stayForNight(all, '2030-05-02')?.title).toBe('Hotel A');
    expect(stayForNight(all, '2030-05-03')?.title).toBe('Hotel B');
    expect(stayForNight(all, '2030-05-05')).toBeNull();
  });

  it('starts directions from where you woke up, switching to the new hotel once you arrive', () => {
    const at = (date: string | null, startMin?: number | null, placeId?: string | null) => ({ date, startMin, placeId });
    expect(directionsOrigin(all, at('2030-05-02', 600), { isStay: false })?.title).toBe('Hotel A');
    // Moving day (May 3): Hotel B's arrival defaults to its 15:00 check-in.
    expect(directionsOrigin(all, at('2030-05-03', 10 * 60), { isStay: false })?.title).toBe('Hotel A');
    expect(directionsOrigin(all, at('2030-05-03', 16 * 60), { isStay: false })?.title).toBe('Hotel B');
    expect(directionsOrigin(all, at('2030-05-03'), { isStay: false })?.title).toBe('Hotel B'); // untimed
    // A planned arrival moves the switch.
    const early = stay('Hotel C', '2030-06-02', 1, { stay: { ...b.stay!, check_in_day: '2030-06-02', nights: 1 }, start_at: '2030-06-02T09:00:00.000Z', start_time_zone: 'UTC' });
    const before = stay('Hotel D', '2030-06-01', 1);
    expect(directionsOrigin([early, before], at('2030-06-02', 10 * 60), { isStay: false })?.title).toBe('Hotel C');
    expect(directionsOrigin(all, at('2030-05-05', 600), { isStay: false })?.title).toBe('Hotel B'); // checkout day
    expect(directionsOrigin(all, at('2030-05-01', 600), { isStay: false })?.title).toBe('Hotel A'); // first day: tonight's
    expect(directionsOrigin(all, at('2030-05-03'), { id: b.id, isStay: true })?.title).toBe('Hotel A');
    expect(directionsOrigin(all, at('2030-05-01'), { id: a.id, isStay: true })).toBeNull();
    // Not on a day: a hotel at the same place.
    const placed = stay('Hotel P', '2030-07-01', 2, { place_id: 'p1' });
    expect(directionsOrigin([placed], at(null, null, 'p1'), { isStay: false })?.title).toBe('Hotel P');
    expect(directionsOrigin(all, at(null), { isStay: false })).toBeNull();
  });

  it('builds map, phone and money text', () => {
    expect(directionsUrl('google', { query: '46A Đinh Công Tráng' }, { query: 'Hotel A street' })).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=46A%20%C4%90inh%20C%C3%B4ng%20Tr%C3%A1ng&origin=Hotel%20A%20street',
    );
    expect(directionsUrl('apple', { query: 'Museum' })).toBe('https://maps.apple.com/?daddr=Museum');
    expect(telUrl('+84 28 (3824) 1110')).toBe('tel:+842838241110');
    expect(placeQuery({ title: 'Lunch', address: null, local_address: 'Quận 1' })).toBe('Quận 1');
    expect(money(2400000, 'VND')).toBe('₫2,400,000');
    expect(money('38.5', 'USD')).toBe('$38.50');
    expect(money(null, 'USD')).toBe('');
  });
});

describe('directions with Google place IDs (owner decision Dec 13, 2026)', () => {
  const lookup = (place_id: string | null, flag: 'far' | null = null) => ({ google: '46A Đinh Công Tráng, Quận 1', flag, at: '2030-04-01T00:00:00Z', place_id });

  it('Google gets the place IDs of the destination and the starting hotel beside the text', () => {
    const dest = mapTarget({ title: 'Museum', address: '46A Dinh Cong Trang', local_address: null, address_lookup: lookup('ChIJdest') });
    const from = mapTarget({ title: 'Hotel A', address: 'Hotel A street', local_address: null, address_lookup: lookup('ChIJhotel') });
    expect(directionsUrl('google', dest, from)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=46A%20%C4%90inh%20C%C3%B4ng%20Tr%C3%A1ng%2C%20Qu%E1%BA%ADn%201&destination_place_id=ChIJdest' +
        '&origin=46A%20%C4%90inh%20C%C3%B4ng%20Tr%C3%A1ng%2C%20Qu%E1%BA%ADn%201&origin_place_id=ChIJhotel',
    );
  });

  it('a lookup with a Check flag, or none, gives no place ID', () => {
    expect(mapTarget({ title: 'X', address: 'Y', local_address: null, address_lookup: lookup('ChIJx', 'far') }).placeId).toBeNull();
    expect(mapTarget({ title: 'X', address: 'Y', local_address: null }).placeId).toBeNull();
  });

  it('Apple Maps gets the exact pin, else the text', () => {
    const exact = mapTarget({ title: 'Museum', address: 'Y', local_address: null, latitude: 10.78, longitude: 106.7, pin_status: 'verified' });
    expect(directionsUrl('apple', exact)).toBe('https://maps.apple.com/?daddr=10.78%2C106.7');
    const rough = mapTarget({ title: 'Museum', address: 'Y', local_address: null, latitude: 10.78, longitude: 106.7, pin_status: 'approximate' });
    expect(directionsUrl('apple', rough)).toBe('https://maps.apple.com/?daddr=Y');
  });
});
