import { describe, expect, it } from 'vitest';

import { exportFileName, fromPublicJson } from '@/data/publicTrip';

const doc = {
  format: 'trip-planner.public',
  version: 1,
  trip: { name: 'Vietnam', exact_start_date: '2030-05-01', exact_end_date: '2030-05-03', home_time_zone: 'America/Toronto', default_time_format: '12h', published_at: '2030-01-01T00:00:00Z' },
  places: [{ id: 'p1', place_key: 'hanoi', run_index: 0, name: 'Hanoi', country: 'Vietnam', first_day: '2030-05-01', last_day: '2030-05-03', night_count: 2, sort_order: 0 }],
  days: [{ id: 'd1', date: '2030-05-01', place_id: 'p1', night_covered: true }],
  entries: [
    {
      id: 'e1', title: 'Hotel', type: 'Stay', stage: 'planned', booking_status: 'booked', place_id: 'p1', day_id: null,
      google_address: '1 Street, Hanoi', google_place_id: 'ChIJ', latitude: 21, longitude: 105, pin_status: 'verified',
      details: { opening_hours: { periods: null } },
      stay: { check_in_day: '2030-05-01', nights: 2, place_name: 'Hanoi', country: 'Vietnam', breakfast_included: true, check_in_time: null, check_out_time: null, accommodation_name: null },
      // A field the database would never send is still not trusted:
      notes: 'should not appear',
    },
    { id: 'e2', title: 'Idea', type: 'Do and see', stage: 'idea', booking_status: 'to_book', transport: { transport_mode: 'flight', origin: 'HAN', destination: 'SGN' } },
  ],
  guides: [{ place_key: 'hanoi', language: 'Xin chào', travel_mode: 'ride' }],
};

describe('public trip document', () => {
  it('reads the allowlisted fields into the app shapes', () => {
    const t = fromPublicJson(doc, 'vietnam-abc')!;
    expect(t.trip.name).toBe('Vietnam');
    expect(t.trip.default_time_format).toBe('12h');
    expect(t.places[0].name).toBe('Hanoi');
    expect(t.days[0].place_id).toBe('p1');
    const hotel = t.entries[0];
    expect(hotel.address_lookup).toEqual({ google: '1 Street, Hanoi', flag: null, at: '', place_id: 'ChIJ' });
    expect(hotel.stay?.breakfast_included).toBe(true);
    expect(hotel.custom_metadata).toEqual({ opening_hours: { periods: null } });
    expect(t.guides[0].language).toBe('Xin chào');
    expect(t.guides[0].travel_mode).toBe('ride');
  });

  it('keeps private fields empty, whatever the document holds', () => {
    const t = fromPublicJson(doc, 'vietnam-abc')!;
    const hotel = t.entries[0];
    expect(hotel.notes).toBeNull();
    expect(hotel.booking).toBeNull();
    expect(hotel.payments).toEqual([]);
    expect(hotel.deadlines).toEqual([]);
    expect(hotel.ai_fields).toEqual({});
    // "To book" is the owner's to-do: never shown.
    expect(t.entries[1].booking_status).toBe('not_needed');
    expect(t.entries[1].transport?.provider_number).toBeNull();
    expect(t.entries[1].transport?.seats).toBeNull();
  });

  it('refuses anything that is not a public trip document', () => {
    expect(fromPublicJson(null, 'x')).toBeNull();
    expect(fromPublicJson({ format: 'trip-planner.private' }, 'x')).toBeNull();
  });
});

describe('export file name', () => {
  it('uses the trip name, the kind and the date', () => {
    expect(exportFileName('Vietnam & Taiwan 2027!', 'private', '2026-12-13')).toBe('vietnam-taiwan-2027-2026-12-13.json');
    expect(exportFileName('Vietnam & Taiwan 2027!', 'public', '2026-12-13')).toBe('vietnam-taiwan-2027-public-2026-12-13.json');
    expect(exportFileName('Été', 'private', '2026-12-13')).toBe('t-2026-12-13.json');
    expect(exportFileName('***', 'private', '2026-12-13')).toBe('trip-2026-12-13.json');
  });
});
