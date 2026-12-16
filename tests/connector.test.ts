import { describe, expect, it } from 'vitest';

import {
  archivedText,
  deadlinesOut,
  paymentsOut,
  buildEntryPayload,
  buildTripPayload,
  buildTripUpdate,
  buildGuidePatch,
  findGuidePlace,
  summarizeGuide,
  applyLookup,
  lookupNote,
  needsLookup,
  summarizeEntry,
  summarizeTrip,
  unscheduleInput,
  type EntryRow,
  type TripContext,
} from '../supabase/functions/trip-mcp/logic';

// Made-up test trip (not the owner's real plans).
const ctx: TripContext = {
  trip: {
    id: 'trip-1',
    name: 'Test trip',
    exact_start_date: '2030-05-01',
    exact_end_date: '2030-05-04',
    approximate_timing: null,
    interests: [],
    home_time_zone: 'America/Toronto',
    default_time_format: '24h',
    archived_at: null,
  },
  places: [
    { id: 'pl-lis', name: 'Lisbon', country: 'Portugal', first_day: '2030-05-01', last_day: '2030-05-02', night_count: 2, sort_order: 1 },
    { id: 'pl-opo', name: 'Porto', country: 'Portugal', first_day: '2030-05-03', last_day: '2030-05-04', night_count: 1, sort_order: 2 },
  ],
  days: [
    { id: 'd1', date: '2030-05-01', place_id: 'pl-lis', night_covered: true },
    { id: 'd2', date: '2030-05-02', place_id: 'pl-lis', night_covered: true },
    { id: 'd3', date: '2030-05-03', place_id: 'pl-opo', night_covered: false },
    { id: 'd4', date: '2030-05-04', place_id: 'pl-opo', night_covered: null },
  ],
};
const NOW = new Date('2030-04-01T12:00:00Z');
const ok = (r: ReturnType<typeof buildEntryPayload>) => {
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r;
};
const fail = (r: ReturnType<typeof buildEntryPayload>) => {
  if (r.ok) throw new Error('expected errors');
  return r.errors.join('\n');
};

describe('add_entry payloads', () => {
  it('converts a local dinner time with its zone and marks every field Claude set', () => {
    const r = ok(buildEntryPayload(
      { trip_id: 'trip-1', title: 'Dinner at Cervejaria', type: 'Restaurants', date: '2030-05-02', start_time: '7pm', time_zone: 'Europe/Lisbon' },
      ctx, undefined, NOW,
    ));
    expect(r.payload.start_at).toBe('2030-05-02T18:00:00.000Z'); // Lisbon is UTC+1 in May
    expect(r.payload.start_time_zone).toBe('Europe/Lisbon');
    expect(r.payload.day_id).toBeNull(); // the database assigns the day from the local date
    expect(r.payload.booking_status).toBe('to_book');
    expect(r.payload.stage).toBe('idea');
    expect(r.payload.source).toBe('Claude');
    expect(Object.keys(r.payload.ai_fields as object).sort()).toEqual(['date', 'start_time', 'title', 'type', 'zone']);
    expect(r.payload.checked_at).toBeNull();
  });

  it("keeps a tour's meeting point and marks it for review", () => {
    const r = ok(buildEntryPayload({ trip_id: 'trip-1', title: 'Food walk', type: 'Tours and tickets', meeting_point: 'Praça do Comércio, by the arch' }, ctx, undefined, NOW));
    expect((r.payload.custom_metadata as Record<string, unknown>).meeting_point).toBe('Praça do Comércio, by the arch');
    expect(Object.keys(r.payload.ai_fields as object)).toContain('custom_metadata.meeting_point');
  });

  it('accepts an explicit UTC offset as the zone', () => {
    const r = ok(buildEntryPayload({ trip_id: 'trip-1', title: 'Walk', type: 'Nature and walks', date: '2030-05-03', start_time: '09:30', time_zone: '+01:00' }, ctx, undefined, NOW));
    expect(r.payload.start_at).toBe('2030-05-03T08:30:00.000Z');
  });

  it('puts an untimed entry on its day', () => {
    const r = ok(buildEntryPayload({ trip_id: 'trip-1', title: 'Tile museum', type: 'Museums and galleries', date: '2030-05-02' }, ctx, undefined, NOW));
    expect(r.payload.day_id).toBe('d2');
    expect(r.payload.booking_status).toBe('not_needed');
  });

  it('refuses a time without a zone, an unknown zone, and a date outside the trip', () => {
    expect(fail(buildEntryPayload({ trip_id: 'trip-1', title: 'X', type: 'Sites', date: '2030-05-02', start_time: '10:00' }, ctx))).toMatch(/time zone/);
    expect(fail(buildEntryPayload({ trip_id: 'trip-1', title: 'X', type: 'Sites', date: '2030-05-02', start_time: '10:00', time_zone: 'Lisbon' }, ctx))).toMatch(/not a time zone/);
    expect(fail(buildEntryPayload({ trip_id: 'trip-1', title: 'X', type: 'Sites', date: '2030-06-01' }, ctx))).toMatch(/outside the trip \(2030-05-01 to 2030-05-04\)/);
  });

  it('refuses an end before the start', () => {
    expect(fail(buildEntryPayload({ trip_id: 'trip-1', title: 'X', type: 'Sites', date: '2030-05-02', start_time: '10:00', end_time: '09:00', time_zone: 'Europe/Lisbon' }, ctx))).toMatch(/end is before the start/);
  });

  it('resolves a place by name for an idea, and lists the places when it is unknown', () => {
    expect(ok(buildEntryPayload({ trip_id: 'trip-1', title: 'Bookshop', type: 'Shopping', place: ' porto ' }, ctx)).payload.place_id).toBe('pl-opo');
    expect(fail(buildEntryPayload({ trip_id: 'trip-1', title: 'Bookshop', type: 'Shopping', place: 'Faro' }, ctx))).toMatch(/Lisbon, Porto/);
  });

  it('builds a stay from check-in and check-out dates', () => {
    const r = ok(buildEntryPayload(
      { trip_id: 'trip-1', title: 'Hotel Ribeira', type: 'Stay', booking_status: 'booked', stay: { place_name: 'Porto', check_in_date: '2030-05-03', check_out_date: '2030-05-04', check_in_time: '3 pm' } },
      ctx, undefined, NOW,
    ));
    expect(r.payload.stay).toMatchObject({ place_name: 'Porto', check_in_day: '2030-05-03', nights: 1, check_in_time: '15:00' });
    expect(r.marked).toEqual(expect.arrayContaining(['stay.place_name', 'stay.check_in_day', 'stay.nights', 'stay.check_in_time', 'booking_status']));
  });

  it('keeps planned times apart from policy times, and needs a zone to start breakfasts', () => {
    const stay = { place_name: 'Porto', check_in_date: '2030-05-03', nights: 2, check_in_time: '15:00', planned_arrival_time: '1:30 pm', time_zone: '+01:00' };
    const r = ok(buildEntryPayload({ trip_id: 'trip-1', title: 'Hotel', type: 'Stay', stay }, ctx, undefined, NOW));
    expect(r.payload.stay).toMatchObject({ check_in_time: '15:00' });
    expect(r.payload.stay).not.toHaveProperty('planned_arrival_time');
    // The planned arrival is the entry's start (change O); no departure given, no end.
    expect(r.payload).toMatchObject({ start_at: '2030-05-03T12:30:00.000Z', start_time_zone: '+01:00', end_at: null });
    expect(r.payload.stay).not.toHaveProperty('breakfast_included');
    expect(fail(buildEntryPayload({ trip_id: 'trip-1', title: 'Hotel', type: 'Stay', stay: { place_name: 'Porto', check_in_date: '2030-05-03', nights: 2, planned_departure_time: '10:00' } }, ctx))).toMatch(/stay.time_zone/);
    expect(fail(buildEntryPayload({ trip_id: 'trip-1', title: 'Hotel', type: 'Stay', stay: { place_name: 'Porto', check_in_date: '2030-05-03', nights: 2, breakfast_included: true } }, ctx))).toMatch(/stay.time_zone/);
    const b = ok(buildEntryPayload({ trip_id: 'trip-1', title: 'Hotel', type: 'Stay', stay: { ...stay, breakfast_included: true, time_zone: 'Europe/Lisbon' } }, ctx, undefined, NOW));
    expect(b.payload).toMatchObject({ breakfast_time_zone: 'Europe/Lisbon', stay: { breakfast_included: true } });
  });

  it('refuses stay details on other types, and a stay without its dates', () => {
    expect(fail(buildEntryPayload({ trip_id: 'trip-1', title: 'X', type: 'Sites', stay: { place_name: 'Porto' } }, ctx))).toMatch(/only entries of type "Stay"/);
    expect(fail(buildEntryPayload({ trip_id: 'trip-1', title: 'X', type: 'Stay' }, ctx))).toMatch(/needs stay.place_name/);
    expect(fail(buildEntryPayload({ trip_id: 'trip-1', title: 'X', type: 'Stay', stay: { place_name: 'Porto', check_in_date: '2030-05-03', check_out_date: '2030-05-03' } }, ctx))).toMatch(/nights/);
  });

  it('converts transport legs in their own zones and checks their order', () => {
    const r = ok(buildEntryPayload(
      {
        trip_id: 'trip-1', title: 'Train to Porto', type: 'Getting around',
        transport: { mode: 'train', departure_date: '2030-05-03', departure_time: '08:00', departure_time_zone: 'Europe/Lisbon', arrival_date: '2030-05-03', arrival_time: '11:00', arrival_time_zone: 'Europe/Lisbon' },
      },
      ctx, undefined, NOW,
    ));
    expect(r.payload.transport).toMatchObject({ transport_mode: 'train', departure_at: '2030-05-03T07:00:00.000Z', arrival_at: '2030-05-03T10:00:00.000Z' });
    expect(fail(buildEntryPayload(
      { trip_id: 'trip-1', title: 'Flight', type: 'Getting around', transport: { mode: 'flight', departure_date: '2030-05-03', departure_time: '10:00', departure_time_zone: 'Europe/Lisbon', arrival_date: '2030-05-03', arrival_time: '08:00', arrival_time_zone: 'Europe/Lisbon' } },
      ctx,
    ))).toMatch(/arrival is before departure/);
  });

  it('guesses a new journey\'s mode from its name when Claude gives none', () => {
    const r = ok(buildEntryPayload(
      { trip_id: 'trip-1', title: 'Private transfer: Pù Luông to Hanoi', type: 'Getting around', transport: { departure_date: '2030-05-03', departure_time: '13:00', departure_time_zone: 'Asia/Ho_Chi_Minh' } },
      ctx, undefined, NOW,
    ));
    expect(r.payload.transport).toMatchObject({ transport_mode: 'ride' });
  });

  it('validates links, email and currency', () => {
    const e = fail(buildEntryPayload({ trip_id: 'trip-1', title: 'X', type: 'Sites', website: 'example.com', email: 'nope', booking: { currency: 'euro' } }, ctx));
    expect(e).toMatch(/website: enter a full link/);
    expect(e).toMatch(/email/);
    expect(e).toMatch(/currency/);
  });
});

describe('update_entry payloads', () => {
  const existing: EntryRow = {
    id: 'e1', trip_id: 'trip-1', title: 'Dinner', description: null, type: 'Restaurants', stage: 'planned',
    booking_status: 'to_book', place_id: 'pl-lis', day_id: 'd2',
    start_at: '2030-05-02T18:00:00.000Z', end_at: null, start_time_zone: 'Europe/Lisbon', end_time_zone: null,
    address: 'Rua 1', local_address: null, local_name: null, phone: null, website: 'https://example.invalid/menu', email: null,
    reserve_url: null, notes: 'owner note', source: null, source_url: null, checked_at: '2030-03-01T00:00:00.000Z',
    pin_status: 'missing', latitude: null, longitude: null, ai_fields: { address: '2030-03-01T00:00:00.000Z' },
    parent_entry_id: null, custom_metadata: {}, archived_at: null, stay: null, transport: null, booking: null,
  };

  it('changes only the time, keeps the date, zone and every other field, and marks the change', () => {
    const r = ok(buildEntryPayload({ start_time: '20:30' }, ctx, existing, NOW));
    expect(r.payload).toMatchObject({
      id: 'e1', trip_id: 'trip-1', title: 'Dinner', stage: 'planned', notes: 'owner note', website: 'https://example.invalid/menu',
      start_at: '2030-05-02T19:30:00.000Z', start_time_zone: 'Europe/Lisbon',
    });
    expect(r.payload.ai_fields).toEqual({ address: '2030-03-01T00:00:00.000Z', start_time: NOW.toISOString() });
    expect(r.payload.checked_at).toBeNull();
    expect('stay' in r.payload).toBe(false); // sub-objects untouched
  });

  it('clears a field when given null', () => {
    expect(ok(buildEntryPayload({ notes: null }, ctx, existing, NOW)).payload.notes).toBeNull();
  });

  it('unschedules in one step (V1.2): date and times go, place and notes stay, Planned not booked becomes Shortlisted', () => {
    const un = unscheduleInput({ unschedule: true }, existing);
    if ('error' in un) throw new Error(un.error);
    const r = ok(buildEntryPayload(un.fields, ctx, existing, NOW));
    expect(r.payload).toMatchObject({ start_at: null, end_at: null, start_time_zone: null, day_id: null, place_id: 'pl-lis', notes: 'owner note', stage: 'shortlisted' });
    expect(r.marked).toEqual(expect.arrayContaining(['date', 'start_time', 'stage']));
    const booked = unscheduleInput({ unschedule: true }, { ...existing, booking_status: 'booked' });
    expect('fields' in booked && booked.fields.stage).toBeUndefined();
  });

  it('refuses to unschedule stays, transport, tour parts, or with a new date', () => {
    expect(unscheduleInput({ unschedule: true }, { ...existing, type: 'Stay' })).toHaveProperty('error');
    expect(unscheduleInput({ unschedule: true }, { ...existing, parent_entry_id: 'tour' })).toHaveProperty('error');
    expect(unscheduleInput({ unschedule: true, date: '2030-05-03' }, existing)).toHaveProperty('error');
    expect(unscheduleInput({ notes: 'x' }, existing)).toEqual({ fields: { notes: 'x' } });
  });
});

describe('add_trip payloads', () => {
  it('uses exact dates and the defaults from the owner\'s latest trip', () => {
    const r = buildTripPayload({ name: 'Spring test', start_date: '2031-04-01', end_date: '2031-04-10' }, { home_time_zone: 'America/Toronto', default_time_format: '24h' });
    expect(r.ok && r.payload).toMatchObject({ exact_start_date: '2031-04-01', home_time_zone: 'America/Toronto' });
  });
  it('accepts an approximate month, and asks for a home zone when there is no earlier trip', () => {
    const m = buildTripPayload({ name: 'Later', month: '2031-09', home_time_zone: 'Europe/Lisbon' }, null);
    expect(m.ok && m.payload).toMatchObject({ approximate_timing: { mode: 'month', month: '2031-09' }, home_time_zone: 'Europe/Lisbon' });
    const z = buildTripPayload({ name: 'Later' }, null);
    expect(!z.ok && z.errors.join(' ')).toMatch(/home_time_zone/);
  });
});

describe('results', () => {
  it('reports archiving as done, not as a question, with the provider note and how to undo', () => {
    const msg = archivedText('Hotel Ribeira');
    expect(msg).toBe('Done: "Hotel Ribeira" is archived. Nothing was cancelled or changed with the provider. To undo, ask me to restore it or restore it in the app.');
    expect(msg).not.toContain('?');
  });
  it('reports times in local wall time and the app\'s own night counts', () => {
    const e = summarizeEntry(
      { ...({} as EntryRow), id: 'e1', trip_id: 'trip-1', title: 'Dinner', type: 'Restaurants', stage: 'planned', booking_status: 'to_book', day_id: 'd2', place_id: 'pl-lis', start_at: '2030-05-02T18:00:00.000Z', start_time_zone: 'Europe/Lisbon', end_at: null, end_time_zone: null, ai_fields: { title: 'x' }, parent_entry_id: null, archived_at: null, created_via: 'claude' },
      ctx, 'https://example.invalid/app/',
    );
    expect(e).toMatchObject({ day: '2030-05-02', place: 'Lisbon', starts: '2030-05-02 19:00 (Europe/Lisbon)', added_from_claude: true, to_check: ['title'], link: 'https://example.invalid/app/trip/trip-1' });
    const t = summarizeTrip(ctx, { to_book_count: 2, missing_nights: 1, entry_count: 5 }, 'https://example.invalid/app/');
    expect(t.nights_without_a_stay).toEqual(['2030-05-03']);
    expect(t.timing).toBe('2030-05-01 to 2030-05-04');
  });
});

describe('update_trip (owner, Dec 13, 2026)', () => {
  const trip = {
    id: 'trip-1', name: 'Asia', exact_start_date: '2031-02-14', exact_end_date: '2031-03-09', approximate_timing: null,
    interests: ['Food'], home_time_zone: 'America/Toronto', default_time_format: '24h' as const, archived_at: null,
  };
  const payload = (r: ReturnType<typeof buildTripUpdate>) => {
    if (!r.ok) throw new Error(r.errors.join('; '));
    return r.payload;
  };

  it('keeps what is not given and changes one end of the dates', () => {
    const r = buildTripUpdate(trip, { end_date: '2031-03-12' });
    expect(payload(r)).toMatchObject({ id: 'trip-1', name: 'Asia', exact_start_date: '2031-02-14', exact_end_date: '2031-03-12', interests: ['Food'] });
    expect(r.ok && r.shrinks).toBe(false);
    expect(payload(buildTripUpdate(trip, { name: 'Asia 2031' }))).toMatchObject({ name: 'Asia 2031', exact_start_date: '2031-02-14', exact_end_date: '2031-03-09' });
  });

  it('says when the new dates leave days out', () => {
    const r = buildTripUpdate(trip, { start_date: '2031-02-16' });
    expect(r.ok && r.shrinks).toBe(true);
  });

  it('can turn exact dates into a month, or clear them', () => {
    expect(payload(buildTripUpdate(trip, { month: '2031-02' }))).toMatchObject({ exact_start_date: null, exact_end_date: null, approximate_timing: { mode: 'month', month: '2031-02' } });
    expect(payload(buildTripUpdate(trip, { clear_timing: true }))).toMatchObject({ exact_start_date: null, approximate_timing: null });
  });

  it('keeps approximate timing when it is not mentioned', () => {
    const later = { ...trip, exact_start_date: null, exact_end_date: null, approximate_timing: { mode: 'month', month: '2032-05' } };
    expect(payload(buildTripUpdate(later, { name: 'Later' }))).toMatchObject({ approximate_timing: { mode: 'month', month: '2032-05' } });
  });

  it('checks the new values like a new trip', () => {
    const bad = buildTripUpdate(trip, { end_date: '2031-02-01' });
    expect(bad.ok ? '' : bad.errors.join(' ')).toMatch(/ends before it starts/);
    const both = buildTripUpdate(trip, { clear_timing: true, month: '2031-02' });
    expect(both.ok ? '' : both.errors.join(' ')).toMatch(/not both/);
  });
});

describe('Google lookup after Claude saves an address (owner, Dec 13, 2026)', () => {
  const at = new Date('2030-01-01T00:00:00Z');
  const good = { lookup: { google: '65 Đồng Khởi, Ho Chi Minh City', flag: null, at: at.toISOString(), place_id: 'ChIJabc' }, latitude: 10.77, longitude: 106.7, pin_status: 'verified' as const };
  const failed = { lookup: { google: null, flag: 'failed' as const, at: at.toISOString() }, latitude: null, longitude: null, pin_status: 'missing' as const };
  const flagged = { lookup: { google: 'Đồng Khởi, Ho Chi Minh City', flag: 'imprecise' as const, at: at.toISOString(), place_id: 'ChIJx' }, latitude: 10.77, longitude: 106.7, pin_status: 'approximate' as const };

  it('looks up new and changed addresses, never journeys', () => {
    expect(needsLookup({ type: 'Restaurants', address: '65 Dong Khoi' })).toBe(true);
    expect(needsLookup({ type: 'Restaurants', address: '' })).toBe(false);
    expect(needsLookup({ type: 'Getting around', address: 'SGN' })).toBe(false);
    const existing = { address: '65 Dong Khoi', address_lookup: good.lookup } as never;
    expect(needsLookup({ type: 'Restaurants', address: '65  Dong Khoi' }, existing)).toBe(false);
    expect(needsLookup({ type: 'Restaurants', address: '12 Le Loi' }, existing)).toBe(true);
  });

  it('saves the place ID, pin and Google hours for a trusted place', () => {
    const p = applyLookup({ type: 'Restaurants', address: '65 Dong Khoi', custom_metadata: { meeting_point: 'x' } }, good, [{ day: 1, open: '10:00', close: '22:00' }], at);
    expect(p).toMatchObject({ address_lookup: { place_id: 'ChIJabc', flag: null }, latitude: 10.77, pin_status: 'verified' });
    expect((p.custom_metadata as Record<string, unknown>).meeting_point).toBe('x');
    expect((p.custom_metadata as Record<string, { source: string }>).opening_hours.source).toBe('google');
  });

  it('takes no hours from a flagged place, and a failed lookup changes nothing', () => {
    const p = applyLookup({ type: 'Restaurants', address: 'Dong Khoi', custom_metadata: {} }, flagged, [{ day: 1, open: '10:00', close: '22:00' }], at);
    expect(p.pin_status).toBe('approximate');
    expect((p.custom_metadata as Record<string, unknown>).opening_hours).toBeUndefined();
    const q = { type: 'Restaurants', address: 'x' };
    expect(applyLookup(q, failed, undefined, at)).toBe(q);
  });

  it('tells Claude what Google found', () => {
    expect(lookupNote(good)).toMatch(/Google found it: 65 Đồng Khởi/);
    expect(lookupNote(flagged)).toMatch(/Address to check in the app: Google found only the street/);
    expect(lookupNote(failed)).toMatch(/will look the address up/);
    expect(lookupNote(null)).toBeUndefined();
  });
});

describe('update_guide (change L)', () => {
  const places = [
    { name: 'Hanoi', place_key: 'hanoi', country: 'Vietnam' },
    { name: 'Hoi An', place_key: 'hoi an', country: 'Vietnam' },
  ];
  const now = '2030-01-02T03:04:05Z';
  it('finds a place by name, or names the places', () => {
    expect(findGuidePlace(places, ' hoi  AN ')).toMatchObject({ place_key: 'hoi an' });
    expect(findGuidePlace(places, 'Hue')).toEqual({ error: 'No place called "Hue" in this trip. Its places: Hanoi, Hoi An.' });
  });
  it('fills sections with their source and marks them To check', () => {
    const r = buildGuidePatch(null, { scams: ' Cyclo overcharging.  ', currency_code: 'vnd', source: 'gov.uk' }, now);
    expect(r).toEqual({
      ok: true,
      patch: { scams: 'Cyclo overcharging.', currency_code: 'VND', ai_fields: { scams: now, currency_code: now }, sources: { scams: 'gov.uk' } },
      changed: ['Scams', 'Currency code'],
    });
  });
  it('emptying a section clears its mark, and leaves other sections alone', () => {
    const cur = { place_key: 'hanoi', visa_border_rules: 'e-visa', weather_clothing: null, currency_exchange: null, language: null, ride_apps: 'Grab', health_advisories: null, scams: null, currency_code: null, ai_fields: { ride_apps: 'x', visa_border_rules: 'y' }, sources: { ride_apps: 'grab.com', visa_border_rules: 'gc.ca' } };
    const r = buildGuidePatch(cur, { ride_apps: null }, now);
    expect(r).toEqual({ ok: true, patch: { ride_apps: null, ai_fields: { visa_border_rules: 'y' }, sources: { visa_border_rules: 'gc.ca' } }, changed: ['Ride apps'] });
    expect(summarizeGuide(places[0], cur)).toMatchObject({ place: 'Hanoi', visa_border: 'e-visa', ride_apps: 'Grab', to_check: ['visa_border (source: gc.ca)', 'ride_apps (source: grab.com)'] });
  });
  it('saves budget estimates in the local currency with their source, no checking needed (V1.3)', () => {
    const r = buildGuidePatch(null, { room_rate: 1200000, meal_rate: 350000, rooms: 2, source: 'booking.com' }, now);
    expect(r).toEqual({
      ok: true,
      patch: { room_rate: 1200000, meal_rate: 350000, rooms: 2, ai_fields: {}, sources: { room_rate: 'booking.com', meal_rate: 'booking.com' } },
      changed: ['Room rate', 'Meal rate', 'Rooms'],
    });
    expect(buildGuidePatch(null, { room_rate: 100 }, now)).toMatchObject({ ok: false });
    expect(buildGuidePatch(null, { meal_rate: -5, source: 'x' }, now)).toMatchObject({ ok: false });
    expect(buildGuidePatch(null, { tables: 1.5 }, now)).toMatchObject({ ok: false });
    const cur = { place_key: 'hanoi', visa_border_rules: null, weather_clothing: null, currency_exchange: null, language: null, ride_apps: null, health_advisories: null, scams: null, currency_code: 'VND', ai_fields: { room_rate: 'x' }, sources: { room_rate: 'agoda.com' }, room_rate: 900000, meal_rate: 200000, rooms: 1, tables: 1 };
    expect(summarizeGuide(places[0], cur)).toMatchObject({ budget_estimates: { currency: 'VND', room_rate: 900000, meal_rate: 200000, rooms: 1, tables: 1, sources: { room_rate: 'agoda.com' } } });
  });
  it('needs a source with text, a real currency code, and something to change', () => {
    expect(buildGuidePatch(null, { scams: 'Text' }, now)).toMatchObject({ ok: false });
    expect(buildGuidePatch(null, { currency_code: 'dong' }, now)).toMatchObject({ ok: false });
    expect(buildGuidePatch(null, { source: 'gov.uk' }, now)).toEqual({ ok: false, errors: ['Give at least one section to change.'] });
  });
});

describe('payments and cancellation deadlines (doc 13 §10)', () => {
  // Made-up booking, shaped like a tour confirmation: deposit paid, balance due before the trip.
  const input = {
    trip_id: 'trip-1',
    title: 'Food tour',
    type: 'Tours and tickets',
    booking_status: 'booked' as const,
    booking: { confirmation_number: 'TEST01', booked_through: 'Tour site' },
    payments: [
      { label: 'Deposit', amount: 81.65, currency: 'cad', paid: true },
      { label: 'Balance', amount: 220.22, currency: 'CAD', due_date: '2030-03-27' },
    ],
    deadlines: [{ date: '2030-04-20', time_zone: 'Asia/Ho_Chi_Minh', penalty: 'Deposit kept' }],
  };

  it('saves each payment and deadline as the app stores them, marked To check', () => {
    const r = ok(buildEntryPayload(input, ctx, undefined, NOW));
    const pays = r.payload.payments as { label: string; amount: number; currency: string; due_at: string | null; due_time_zone: string | null; paid_at: string | null }[];
    expect(pays[0]).toEqual({ label: 'Deposit', amount: 81.65, currency: 'CAD', due_at: null, due_time_zone: null, paid_at: NOW.toISOString(), home_amount: null });
    // Due at local midnight in the trip's home zone, like the app's own payments.
    expect(pays[1]).toMatchObject({ label: 'Balance', amount: 220.22, due_at: '2030-03-27T04:00:00.000Z', due_time_zone: 'America/Toronto', paid_at: null });
    const dls = r.payload.deadlines as { deadline_at: string; deadline_time_zone: string; description: string; penalty_text: string }[];
    // Only a date given: 23:59 local in the provider's zone.
    expect(dls).toEqual([{ deadline_at: '2030-04-20T16:59:00.000Z', deadline_time_zone: 'Asia/Ho_Chi_Minh', description: 'Free cancellation until', penalty_text: 'Deposit kept' }]);
    expect(r.marked).toEqual(expect.arrayContaining(['payments', 'deadlines']));
  });

  it('reads them back in local terms', () => {
    const r = ok(buildEntryPayload(input, ctx, undefined, NOW));
    const out = paymentsOut(r.payload.payments as never, 'America/Toronto');
    expect(out.map((p) => [p.label, p.due_date, p.paid])).toEqual([
      ['Deposit', null, true],
      ['Balance', '2030-03-27', false],
    ]);
    expect(deadlinesOut(r.payload.deadlines as never)).toEqual([{ date: '2030-04-20', time: '23:59', time_zone: 'Asia/Ho_Chi_Minh', description: 'Free cancellation until', penalty: 'Deposit kept' }]);
  });

  it('a paid date without a due date shows on that day', () => {
    const r = ok(buildEntryPayload({ ...input, payments: [{ label: 'Deposit', amount: 10, currency: 'CAD', paid_date: '2030-01-15' }] }, ctx, undefined, NOW));
    expect((r.payload.payments as { due_at: string; paid_at: string }[])[0]).toMatchObject({ due_at: '2030-01-15T05:00:00.000Z', paid_at: '2030-01-15T17:00:00.000Z' });
  });

  it('refuses bad amounts, codes, dates and zones; an empty list clears', () => {
    const bad = buildEntryPayload({ ...input, payments: [{ amount: -1, currency: 'dollars', due_date: '27/01/2030' }], deadlines: [{ date: '2030-04-20', time_zone: 'Hanoi' }] }, ctx, undefined, NOW);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.join(' ')).toMatch(/amount.*currency.*due_date.*time_zone/s);
    const cleared = ok(buildEntryPayload({ ...input, payments: [], deadlines: null }, ctx, undefined, NOW));
    expect(cleared.payload.payments).toEqual([]);
    expect(cleared.payload.deadlines).toEqual([]);
  });
});

describe('Missing list and field sources (doc 13 §10)', () => {
  const meta = (r: ReturnType<typeof ok>) => r.payload.custom_metadata as Record<string, unknown>;

  it('saves the Missing list, and [] clears it', () => {
    const r = ok(buildEntryPayload({ trip_id: 'trip-1', title: 'Hotel', type: 'Sites', missing: [' cancellation deadline ', 'phone', 'phone'] }, ctx, undefined, NOW));
    expect(meta(r).missing).toEqual(['cancellation deadline', 'phone']);
    const cleared = ok(buildEntryPayload({ trip_id: 'trip-1', title: 'Hotel', type: 'Sites', missing: [] }, ctx, undefined, NOW));
    expect(meta(cleared).missing).toBeUndefined();
    expect(fail(buildEntryPayload({ trip_id: 'trip-1', title: 'X', type: 'Sites', missing: ['x'.repeat(81)] }, ctx))).toMatch(/missing:/);
  });

  it('saves a fixed or planned time, and null goes back to the default (item 20)', () => {
    const fixed = ok(buildEntryPayload({ trip_id: 'trip-1', title: 'Show', type: 'Sites', time_fixed: true }, ctx, undefined, NOW));
    expect(meta(fixed).time_fixed).toBe(true);
    expect(Object.keys(fixed.payload.ai_fields as object)).toContain('custom_metadata.time_fixed'); // To check until the owner looks
    const planned = ok(buildEntryPayload({ trip_id: 'trip-1', title: 'Park', type: 'Sites', time_fixed: false }, ctx, undefined, NOW));
    expect(meta(planned).time_fixed).toBe(false);
    const reset = ok(buildEntryPayload({ trip_id: 'trip-1', title: 'Park', type: 'Sites', time_fixed: null }, ctx, undefined, NOW));
    expect(meta(reset).time_fixed).toBeUndefined();
  });

  it('gives every field set in the call its source; field_sources wins per field', () => {
    const r = ok(buildEntryPayload(
      { trip_id: 'trip-1', title: 'Museum', type: 'Sites', phone: '+351 1', website: 'https://x.example', opening_hours: 'Mon-Sun: 10:00-18:00', found_in: 'From the booking email', field_sources: { phone: "From the museum's website, checked Apr 1, 2030" } },
      ctx, undefined, NOW,
    ));
    const s = meta(r).field_sources as Record<string, string>;
    expect(s.phone).toBe("From the museum's website, checked Apr 1, 2030");
    expect(s.website).toBe('From the booking email');
    expect(s['custom_metadata.opening_hours']).toBe('From the booking email');
  });

  it('shows sources and missing items in the entry summary', () => {
    const row = {
      id: 'e1', trip_id: 'trip-1', title: 'Museum', type: 'Sites', stage: 'idea', booking_status: 'not_needed', archived_at: null, parent_entry_id: null,
      day_id: null, place_id: null, start_at: null, end_at: null, start_time_zone: null, end_time_zone: null, address: null, address_lookup: null,
      website: null, source_url: null, notes: null, created_via: 'claude', stay: null, transport: null, booking: null, payments: [], deadlines: [],
      ai_fields: { phone: NOW.toISOString(), website: NOW.toISOString() },
      custom_metadata: { missing: ['ticket type'], field_sources: { phone: 'From the booking email', website: 'From the booking email', title: 'old, already checked' } },
    } as unknown as EntryRow;
    const sum = summarizeEntry(row, ctx, 'https://app.example/');
    expect(sum.missing).toEqual(['ticket type']);
    expect(sum.sources).toEqual(['phone, website: From the booking email']);
  });
});
