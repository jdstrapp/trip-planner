import { describe, expect, it } from 'vitest';

import type { Entry } from '../src/data/models';
import { directionsOrigin, directionsUrl, money, placeQuery, stayForNight, telUrl } from '../src/features/entries/facts';

// Made-up test data: two hotels, May 1–3 and May 3–5, 2030.
let n = 0;
function entry(p: Partial<Entry>): Entry {
  n += 1;
  return {
    id: `e${n}`, trip_id: 't1', title: `Entry ${n}`, description: null, type: 'Sites', stage: 'planned',
    booking_status: 'not_needed', place_id: null, day_id: null, created_via: 'app',
    start_at: null, end_at: null, start_time_zone: null, end_time_zone: null,
    address: null, local_address: null, local_name: null, phone: null, website: null, email: null,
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
    stay: { check_in_day, check_in_time: null, nights, check_out_time: null, accommodation_name: null, place_name: 'X', country: null, planned_arrival_time: null, planned_departure_time: null, breakfast_included: false },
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

  it('starts directions from that night\'s hotel, or the previous stop for a hotel', () => {
    expect(directionsOrigin(all, '2030-05-02', { isStay: false })?.title).toBe('Hotel A');
    expect(directionsOrigin(all, '2030-05-05', { isStay: false })?.title).toBe('Hotel B'); // last day: the night before
    expect(directionsOrigin(all, '2030-05-03', { id: b.id, isStay: true })?.title).toBe('Hotel A');
    expect(directionsOrigin(all, '2030-05-01', { id: a.id, isStay: true })).toBeNull();
    expect(directionsOrigin(all, null, { isStay: false })).toBeNull();
  });

  it('builds map, phone and money text', () => {
    expect(directionsUrl('google', '46A Đinh Công Tráng', 'Hotel A street')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=46A%20%C4%90inh%20C%C3%B4ng%20Tr%C3%A1ng&origin=Hotel%20A%20street',
    );
    expect(directionsUrl('apple', 'Museum')).toBe('https://maps.apple.com/?daddr=Museum');
    expect(telUrl('+84 28 (3824) 1110')).toBe('tel:+842838241110');
    expect(placeQuery({ title: 'Lunch', address: null, local_address: 'Quận 1' })).toBe('Quận 1');
    expect(money(2400000, 'VND')).toBe('₫2,400,000');
    expect(money('38.5', 'USD')).toBe('$38.50');
    expect(money(null, 'USD')).toBe('');
  });
});
