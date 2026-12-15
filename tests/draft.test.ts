import { describe, expect, it } from 'vitest';

import type { Entry, TripDay } from '@/data/models';
import {
  changeBooking,
  changeType,
  draftToPayload,
  emptyBooking,
  entryToDraft,
  newDraft,
  type DraftContext,
} from '@/features/entries/draft';

const days: TripDay[] = ['2030-05-01', '2030-05-02', '2030-05-03'].map((date, i) => ({
  id: `day-${i + 1}`,
  trip_id: 't1',
  date,
  place_id: null,
  night_covered: null,
}));
const ctx: DraftContext = { days, tripStart: '2030-05-01', tripEnd: '2030-05-03', defaultZone: 'Europe/Lisbon' };

function ok(r: ReturnType<typeof draftToPayload>) {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.errors)}`);
  return r.payload;
}
function errs(r: ReturnType<typeof draftToPayload>) {
  if (r.ok) throw new Error('expected errors');
  return r.errors;
}

describe('entry draft -> payload', () => {
  it('requires a title', () => {
    expect(errs(draftToPayload(newDraft('t1', 'Europe/Lisbon'), ctx))).toHaveProperty('title');
  });

  it('stores a timed entry as UTC with its zone and no manual day', () => {
    const d = newDraft('t1', 'Europe/Lisbon', { title: 'Dinner', type: 'Restaurants', date: '2030-05-02', start_time: '7:30 pm', end_time: '21:00' });
    const p = ok(draftToPayload(d, ctx));
    expect(p.start_at).toBe('2030-05-02T18:30:00.000Z');
    expect(p.end_at).toBe('2030-05-02T20:00:00.000Z');
    expect(p.start_time_zone).toBe('Europe/Lisbon');
    expect(p.day_id).toBeNull();
  });

  it('puts an untimed dated entry on the trip day', () => {
    const d = newDraft('t1', 'Europe/Lisbon', { title: 'Belém', date: '2030-05-03' });
    expect(ok(draftToPayload(d, ctx)).day_id).toBe('day-3');
  });

  it('rejects an untimed date outside the trip, and invalid typed times', () => {
    expect(errs(draftToPayload(newDraft('t1', 'UTC', { title: 'x', date: '2030-06-01' }), ctx)).date).toMatch(/May 1 – 3, 2030/);
    expect(errs(draftToPayload(newDraft('t1', 'UTC', { title: 'x', date: '2030-05-01', start_time: '25:00' }), ctx))).toHaveProperty('start_time');
    expect(errs(draftToPayload(newDraft('t1', 'UTC', { title: 'x', start_time: '10:00' }), ctx)).date).toMatch(/Add a date/);
    expect(errs(draftToPayload(newDraft('t1', 'UTC', { title: 'x', date: '2030-05-01', start_time: '10:00', end_time: '09:00' }), ctx)).end_time).toMatch(/before/);
  });

  it('builds a stay and validates its fields', () => {
    const d = newDraft('t1', 'Europe/Lisbon', { title: 'Hotel', type: 'Stay' });
    expect(Object.keys(errs(draftToPayload(d, ctx)))).toEqual(expect.arrayContaining(['stay.place_name', 'stay.check_in_day']));
    const good = { ...d, stay: { ...d.stay!, place_name: ' Lisbon ', check_in_day: '2030-05-01', nights: '2', check_in_time: '3pm', check_out_time: '11:00' } };
    const p = ok(draftToPayload(good, ctx));
    expect(p.stay).toMatchObject({ place_name: 'Lisbon', nights: 2, check_in_time: '15:00', check_out_time: '11:00' });
    expect(p.booking_status).toBe('to_book');
    expect(p.start_at).toBeNull();
  });

  it('builds transport with departure and arrival in their own zones', () => {
    const d = newDraft('t1', 'Europe/Lisbon', { title: 'Flight to Madrid', type: 'Getting around' });
    const t = { ...d.transport!, dep_date: '2030-05-03', dep_time: '08:45', dep_zone: 'Europe/Lisbon', arr_date: '2030-05-03', arr_time: '11:00', arr_zone: 'Europe/Madrid' };
    const p = ok(draftToPayload({ ...d, transport: t }, ctx));
    expect(p.transport).toMatchObject({ departure_at: '2030-05-03T07:45:00.000Z', arrival_at: '2030-05-03T09:00:00.000Z', arrival_time_zone: 'Europe/Madrid' });
    const bad = { ...t, arr_time: '07:00', arr_zone: 'Europe/Lisbon' };
    expect(errs(draftToPayload({ ...d, transport: bad }, ctx))['transport.arr_time']).toMatch(/before departure/);
  });

  it('validates booking amounts and currencies, and upper-cases currency', () => {
    const d = newDraft('t1', 'UTC', { title: 'Tour', type: 'Tours and tickets', booking: { ...emptyBooking('eur'), total: '480.5' } });
    expect(ok(draftToPayload(d, ctx)).booking).toMatchObject({ total: 480.5, currency: 'EUR' });
    expect(errs(draftToPayload({ ...d, booking: { ...d.booking!, total: '4,80' } }, ctx))).toHaveProperty('booking.total');
  });

  it('keeps tour nights without a booking state of their own', () => {
    const d = newDraft('t1', 'UTC', { title: 'Night', type: 'Stay', parent_entry_id: 'tour', booking_status: 'to_book' });
    const p = ok(draftToPayload({ ...d, stay: { ...d.stay!, place_name: 'Valley', check_in_day: '2030-05-01' } }, ctx));
    expect(p.booking_status).toBe('not_needed');
  });

  it('converts payments and deadlines with dates in the trip zone', () => {
    const now = new Date('2030-04-01T12:00:00Z');
    const d = newDraft('t1', 'Europe/Lisbon', {
      title: 'Tour',
      payments: [{ label: 'Deposit', amount: '100', currency: 'eur', due_date: '2030-03-01', paid: true, paid_at: null, home_amount: '' }],
      deadlines: [{ date: '2030-04-20', time: '', description: 'Free cancellation', penalty_text: '' }],
    });
    const p = ok(draftToPayload(d, ctx, undefined, now));
    expect(p.payments![0]).toMatchObject({ amount: 100, currency: 'EUR', due_at: '2030-03-01T00:00:00.000Z', paid_at: now.toISOString() });
    expect(p.deadlines![0]).toMatchObject({ deadline_at: '2030-04-20T22:59:00.000Z', deadline_time_zone: 'Europe/Lisbon' });
  });

  it('clears AI markers only for fields the owner changed', () => {
    const original = newDraft('t1', 'UTC', { title: 'Guess', type: 'Sites', ai_fields: { type: 'x', title: 'x' } });
    const edited = { ...original, type: 'Markets' };
    expect(ok(draftToPayload(edited, ctx, original)).ai_fields).toEqual({ title: 'x' });
  });

  it('changing type keeps the booking and booking state', () => {
    const d = newDraft('t1', 'UTC', { title: 'Tour', type: 'Tours and tickets', booking_status: 'booked', booking: emptyBooking('EUR') });
    const c = changeType(d, 'Activities', 'UTC');
    expect(c.booking_status).toBe('booked');
    expect(c.booking).not.toBeNull();
    expect(ok(draftToPayload(c, ctx)).booking).not.toBeNull();
  });
});

describe('entry -> draft round trip', () => {
  const entry: Entry = {
    id: 'e1', trip_id: 't1', title: 'Dinner', description: null, type: 'Restaurants', stage: 'planned',
    booking_status: 'to_book', place_id: null, day_id: 'day-2', created_via: 'app',
    start_at: '2030-05-02T18:30:00.000Z', end_at: '2030-05-02T20:00:00.000Z',
    start_time_zone: 'Europe/Lisbon', end_time_zone: 'Europe/Lisbon',
    address: null, address_lookup: null, local_address: null, local_name: null, phone: null, website: null, email: null,
    reserve_url: null, notes: 'private', source: null, source_url: null, checked_at: null,
    pin_status: 'missing', latitude: null, longitude: null, ai_fields: {}, parent_entry_id: null, breakfast_of: null,
    custom_metadata: {}, created_at: '', updated_at: '', archived_at: null,
    stay: null, transport: null, booking: null, payments: [], deadlines: [],
  };
  it('shows local times and saves them back unchanged', () => {
    const d = entryToDraft(entry, ctx);
    expect(d).toMatchObject({ date: '2030-05-02', start_time: '19:30', end_time: '21:00', zone: 'Europe/Lisbon', notes: 'private' });
    const p = ok(draftToPayload(d, ctx, d));
    expect(p.start_at).toBe(entry.start_at);
    expect(p.end_at).toBe(entry.end_at);
    expect(p.id).toBe('e1');
  });
});

describe('changeBooking', () => {
  const base = newDraft('t1', 'UTC');
  it('moves an Idea or Shortlisted entry to Planned when it becomes Booked', () => {
    expect(changeBooking({ ...base, stage: 'idea' }, 'booked').stage).toBe('planned');
    expect(changeBooking({ ...base, stage: 'shortlisted' }, 'booked').stage).toBe('planned');
  });
  it('leaves Done alone and does not promote for other statuses', () => {
    expect(changeBooking({ ...base, stage: 'done' }, 'booked').stage).toBe('done');
    expect(changeBooking({ ...base, stage: 'idea' }, 'to_book').stage).toBe('idea');
  });
  it('does not undo a deliberate stage choice on an already-booked entry', () => {
    expect(changeBooking({ ...base, stage: 'idea', booking_status: 'booked' }, 'booked').stage).toBe('idea');
  });
});

describe('a new journey guesses its mode from its name', () => {
  it('reads transfers as rides, trains, rentals and flights', async () => {
    const { guessMode } = await import('../src/domain/entryTypes');
    expect(guessMode('Private transfer: Pù Luông to Hanoi')).toBe('ride');
    expect(guessMode('Grab to the airport')).toBe('ride');
    expect(guessMode('Train to Hue')).toBe('train');
    expect(guessMode('Car rental in Da Lat')).toBe('rental_car');
    expect(guessMode('Flight VN 571')).toBe('flight');
    expect(guessMode('Sleeper bus to Sapa')).toBe('bus');
    expect(guessMode('Coach Hanoi to Ninh Binh')).toBe('bus');
    expect(guessMode('Ferry to Cat Ba')).toBe('ferry');
    expect(guessMode('Speedboat to Phu Quoc')).toBe('ferry');
    expect(guessMode('Airport shuttle')).toBe('ride');
    expect(guessMode('Hanoi to Singapore')).toBe('flight');
  });
});
