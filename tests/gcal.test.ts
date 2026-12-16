import { describe, expect, it } from 'vitest';

import {
  changedFields,
  descriptionFor,
  desiredEvents,
  emailFromIdToken,
  eventIdFor,
  googleTime,
  htmlToText,
  inputFromGoogle,
  needsWrite,
  notesFrom,
  sameSecret,
  SEPARATOR,
  snapshotFromGoogle,
  snapshotOf,
  toGoogle,
  type SyncEntry,
} from '../supabase/functions/gcal/logic';
import { buildEntryPayload, type TripContext } from '../supabase/functions/trip-mcp/logic';

// Made-up test trip (not the owner's real plans): May 1–4, 2030, Lisbon then Porto.
const ctx: TripContext = {
  trip: { id: 'trip-1', name: 'Test trip', exact_start_date: '2030-05-01', exact_end_date: '2030-05-04', approximate_timing: null, interests: [], home_time_zone: 'Europe/Lisbon', default_time_format: '24h', archived_at: null },
  places: [{ id: 'pl-lis', name: 'Lisbon', country: 'Portugal', first_day: '2030-05-01', last_day: '2030-05-02', night_count: 2, sort_order: 1 }],
  days: [
    { id: 'd1', date: '2030-05-01', place_id: 'pl-lis', night_covered: true },
    { id: 'd2', date: '2030-05-02', place_id: 'pl-lis', night_covered: true },
    { id: 'd3', date: '2030-05-03', place_id: 'pl-lis', night_covered: true },
    { id: 'd4', date: '2030-05-04', place_id: 'pl-lis', night_covered: null },
  ],
};

let n = 0;
function entry(p: Partial<SyncEntry>): SyncEntry {
  n += 1;
  const id = `0000000${n}-0000-4000-8000-000000000000`.slice(-36);
  return {
    id, trip_id: 'trip-1', title: `Entry ${n}`, description: null, type: 'Sites', stage: 'planned', booking_status: 'not_needed',
    place_id: 'pl-lis', day_id: null, start_at: null, end_at: null, start_time_zone: null, end_time_zone: null,
    address: null, local_address: null, local_name: null, phone: null, website: null, email: null, reserve_url: null,
    notes: null, source: null, source_url: null, checked_at: null, pin_status: 'missing', latitude: null, longitude: null,
    ai_fields: {}, parent_entry_id: null, custom_metadata: {}, archived_at: null, stay: null, transport: null, booking: null,
    payments: [], deadlines: [],
    ...p,
  };
}

describe('which entries are in the calendar (docs 15 §4, change K)', () => {
  it('Planned and Done entries with a time or a day; not ideas, shortlisted or archived', () => {
    const list = [
      entry({ title: 'Tram', start_at: '2030-05-02T09:00:00.000Z', start_time_zone: 'Europe/Lisbon' }),
      entry({ title: 'Beach day', day_id: 'd3' }),
      entry({ title: 'Done tour', stage: 'done', start_at: '2030-05-01T14:00:00.000Z', start_time_zone: 'Europe/Lisbon' }),
      entry({ title: 'Idea', stage: 'idea', day_id: 'd1' }),
      entry({ title: 'Starred', stage: 'shortlisted', day_id: 'd1' }),
      entry({ title: 'Archived', day_id: 'd1', archived_at: '2030-01-01T00:00:00Z' }),
      entry({ title: 'No date yet' }),
    ];
    expect(desiredEvents(ctx, list).map((d) => d.title)).toEqual(['Tram', 'Beach day', 'Done tour']);
  });

  it('nothing for an archived trip', () => {
    expect(desiredEvents({ ...ctx, trip: { ...ctx.trip, archived_at: '2030-01-01' } }, [entry({ day_id: 'd1' })])).toEqual([]);
  });

  it('a timed entry without an end ends when it starts; an all-day entry covers its day', () => {
    const [t, a] = desiredEvents(ctx, [entry({ start_at: '2030-05-02T09:00:00.000Z', start_time_zone: 'Europe/Lisbon' }), entry({ day_id: 'd3' })]);
    expect(googleTime(t.start)).toEqual({ dateTime: '2030-05-02T10:00:00', timeZone: 'Europe/Lisbon' });
    expect(t.end).toEqual(t.start);
    expect(googleTime(a.start)).toEqual({ date: '2030-05-03' });
    expect(googleTime(a.end)).toEqual({ date: '2030-05-04' });
  });

  it('a journey uses its departure and arrival zones', () => {
    const flight = entry({
      title: 'Flight', type: 'Getting around', day_id: 'd4',
      transport: { transport_mode: 'flight', origin: 'LIS', destination: 'YYZ', departure_at: '2030-05-04T10:00:00.000Z', departure_time_zone: 'Europe/Lisbon', arrival_at: '2030-05-04T18:00:00.000Z', arrival_time_zone: 'America/Toronto', provider_number: null, seats: null, route_reference: null },
    });
    const [d] = desiredEvents(ctx, [flight]);
    expect(googleTime(d.start)).toEqual({ dateTime: '2030-05-04T11:00:00', timeZone: 'Europe/Lisbon' });
    expect(googleTime(d.end)).toEqual({ dateTime: '2030-05-04T14:00:00', timeZone: 'America/Toronto' });
    expect(d.location).toBe('');
  });

  it('a stay is an all-day bar over its nights, so back-to-back hotels do not overlap; its times go in the text', () => {
    const stay = { check_in_day: '2030-05-01', check_in_time: '14:00:00', nights: 2, check_out_time: null, accommodation_name: null, place_name: 'Lisbon', country: 'Portugal' };
    const next = { ...stay, check_in_day: '2030-05-03', nights: 1 };
    const [a, b] = desiredEvents(ctx, [
      entry({ type: 'Stay', day_id: 'd1', stay, start_at: '2030-05-01T12:30:00.000Z', start_time_zone: 'Europe/Lisbon' }),
      entry({ type: 'Stay', day_id: 'd3', stay: next }),
    ]);
    expect([a.start, a.end]).toEqual([{ date: '2030-05-01' }, { date: '2030-05-03' }]);
    expect([b.start, b.end]).toEqual([{ date: '2030-05-03' }, { date: '2030-05-04' }]);
    expect(a.description).toContain('Arrive 13:30 · Check-in from 14:00 · Check-out by 11:00');
    expect(b.description).toContain('Check-in from 14:00 · Check-out by 11:00');
  });

  it('booked entries add payment and cancellation dates, without amounts', () => {
    const hotel = entry({
      title: 'Hotel Roma', booking_status: 'booked', day_id: 'd1',
      payments: [
        { id: 'aaaaaaaa-0000-4000-8000-000000000001', label: 'Balance', amount: 220.22, currency: 'CAD', due_at: '2030-04-10T04:00:00.000Z', due_time_zone: 'America/Toronto', paid_at: null },
        { id: 'aaaaaaaa-0000-4000-8000-000000000002', label: 'Deposit', amount: 81.65, currency: 'CAD', due_at: '2030-03-01T05:00:00.000Z', due_time_zone: 'America/Toronto', paid_at: '2030-03-01T17:00:00.000Z' },
      ],
      deadlines: [
        { id: 'bbbbbbbb-0000-4000-8000-000000000001', deadline_at: '2030-04-20T16:00:00.000Z', deadline_time_zone: 'Europe/Lisbon', description: null, penalty_text: 'EUR 100' },
        { id: 'bbbbbbbb-0000-4000-8000-000000000002', deadline_at: '2030-04-25T22:59:00.000Z', deadline_time_zone: 'Europe/Lisbon', description: null, penalty_text: null },
      ],
    });
    const out = desiredEvents(ctx, [hotel]);
    expect(out.map((d) => d.title)).toEqual(['Hotel Roma', 'Payment due: Hotel Roma (Balance)', '✓ Paid: Hotel Roma (Deposit)', 'Free cancellation ends: Hotel Roma', 'Free cancellation ends: Hotel Roma']);
    expect(out[1].start).toEqual({ date: '2030-04-10' });
    expect(out[3].start).toEqual({ at: '2030-04-20T16:00:00.000Z', tz: 'Europe/Lisbon' });
    expect(out[4].start).toEqual({ date: '2030-04-25' }); // saved without a time (23:59)
    expect(JSON.stringify(out)).not.toMatch(/220|81\.65|100/);
    expect(out.slice(1).every((d) => !d.twoWay)).toBe(true);
    // Not booked: no money dates.
    expect(desiredEvents(ctx, [{ ...hotel, booking_status: 'to_book' }]).length).toBe(1);
  });
});

describe('colours by type (owner, Dec 14, 2026)', () => {
  it('stays, journeys, tours, restaurants and money dates get their colour; other types the calendar colour', () => {
    const types = ['Stay', 'Getting around', 'Tours and tickets', 'Restaurants', 'Cafés and treats', 'Sites'];
    const out = desiredEvents(ctx, types.map((type) => entry({ type, day_id: 'd1', stay: type === 'Stay' ? ({ check_in_day: '2030-05-01', nights: 1 } as never) : null })));
    expect(out.map((d) => toGoogle(d).colorId ?? null)).toEqual(['3', '7', '10', '6', '6', null]);
    const hotel = entry({ booking_status: 'booked', day_id: 'd1', payments: [{ id: 'aaaaaaaa-0000-4000-8000-000000000009', label: null, amount: 1, currency: 'EUR', due_at: '2030-04-10T00:00:00.000Z', due_time_zone: 'UTC', paid_at: null }] });
    expect(desiredEvents(ctx, [hotel])[1].color).toBe('11');
  });

  it('a new colour alone makes the app write the event again', () => {
    const [d] = desiredEvents(ctx, [entry({ type: 'Stay', day_id: 'd1', stay: { check_in_day: '2030-05-01', nights: 1 } as never })]);
    const snap = snapshotOf(d);
    expect(needsWrite(snap, snap)).toBe(false);
    expect(needsWrite({ ...snap, color: undefined }, snap)).toBe(true);
  });
});

describe("an event's text", () => {
  it('notes, then the footer: type, booking state, provider link and the app link; no references or prices', () => {
    const e = entry({ title: 'Cooking class', type: 'Activities', booking_status: 'booked', notes: 'Bring an apron', reserve_url: 'https://example.invalid/book', booking: { confirmation_number: 'ABC123', total: 90, currency: 'EUR' } as never });
    const d = descriptionFor(e, 'trip-1', 'https://app.invalid/');
    expect(d).toBe(`Bring an apron\n\n${SEPARATOR}\nActivities · Booked\nhttps://example.invalid/book\nOpen in Trip Planner: https://app.invalid/trip/trip-1?e=${e.id}`);
    expect(d).not.toMatch(/ABC123|90/);
    expect(notesFrom(d)).toBe('Bring an apron');
  });

  it('says whether a timed entry is a fixed or flexible time (item 20)', () => {
    const at = { start_at: '2030-05-02T10:00:00Z', start_time_zone: 'Europe/Lisbon' };
    expect(descriptionFor(entry({ type: 'Sites', ...at }), 'trip-1')).toMatch(/Sites · Flexible time/);
    expect(descriptionFor(entry({ type: 'Restaurants', booking_status: 'booked', ...at }), 'trip-1')).toMatch(/Restaurants · Booked · Fixed time/);
    expect(descriptionFor(entry({ type: 'Sites', custom_metadata: { time_fixed: true }, ...at }), 'trip-1')).toMatch(/Sites · Fixed time/);
  });

  it('event IDs use only the characters Google allows', () => {
    expect(eventIdFor('entry', 'AAAAAAAA-0000-4000-8000-000000000001')).toMatch(/^[a-v0-9]{5,1024}$/);
  });

  it('marks each event with its source and leaves money dates as free time', () => {
    const [d] = desiredEvents(ctx, [entry({ day_id: 'd1' })]);
    expect(toGoogle(d)).toMatchObject({ id: d.eventId, extendedProperties: { private: { tp_kind: 'entry', tp_id: d.sourceId } }, reminders: { useDefault: true } });
    expect(toGoogle(d)).not.toHaveProperty('transparency');
  });

  it('reads back descriptions Google turned into HTML', () => {
    expect(htmlToText('Bring&nbsp;cash<br>and &amp; tickets<br/><br>' + SEPARATOR)).toBe(`Bring cash\nand & tickets\n\n${SEPARATOR}`);
  });
});

describe('changes made in Google', () => {
  const tram = entry({ title: 'Tram', start_at: '2030-05-02T09:00:00.000Z', start_time_zone: 'Europe/Lisbon', end_at: '2030-05-02T10:00:00.000Z', end_time_zone: 'Europe/Lisbon', notes: 'Line 28' });
  const [want] = desiredEvents(ctx, [tram]);
  const pushed = snapshotOf(want);
  const asGoogle = (over: Record<string, unknown> = {}) => ({ id: want.eventId, summary: want.title, location: want.location, description: want.description, start: { dateTime: '2030-05-02T10:00:00+01:00', timeZone: 'Europe/Lisbon' }, end: { dateTime: '2030-05-02T11:00:00+01:00', timeZone: 'Europe/Lisbon' }, ...over });

  it('an unchanged event reads back as unchanged (no loop)', () => {
    expect(changedFields(pushed, snapshotFromGoogle(asGoogle(), 'Europe/Lisbon')!)).toEqual([]);
  });

  it('a move becomes the new local time, same length, through the usual checks', () => {
    const now = snapshotFromGoogle(asGoogle({ start: { dateTime: '2030-05-03T15:30:00+01:00', timeZone: 'Europe/Lisbon' }, end: { dateTime: '2030-05-03T16:30:00+01:00', timeZone: 'Europe/Lisbon' } }), 'Europe/Lisbon')!;
    const fields = changedFields(pushed, now);
    expect(fields).toEqual(['time']);
    const r = inputFromGoogle(tram, fields, now);
    if ('refused' in r) throw new Error(r.refused);
    expect(r.input).toEqual({ date: '2030-05-03', start_time: '15:30', end_time: '16:30', end_date: null, time_zone: 'Europe/Lisbon' });
    const built = buildEntryPayload(r.input, ctx, tram as never, new Date('2030-04-01T00:00:00Z'));
    if (!built.ok) throw new Error(built.errors.join());
    expect(built.payload).toMatchObject({ start_at: '2030-05-03T14:30:00.000Z', end_at: '2030-05-03T15:30:00.000Z', notes: 'Line 28' });
    expect(Object.keys(built.payload.ai_fields as object)).toEqual(expect.arrayContaining(['date', 'start_time']));
  });

  it('moved to all day: the times go, the day stays', () => {
    const now = snapshotFromGoogle(asGoogle({ start: { date: '2030-05-02' }, end: { date: '2030-05-03' } }), 'Europe/Lisbon')!;
    const r = inputFromGoogle(tram, changedFields(pushed, now), now);
    expect(r).toEqual({ input: { date: '2030-05-02', start_time: null, end_time: null, end_date: null } });
  });

  it('a move outside the trip is refused by the usual checks', () => {
    const now = snapshotFromGoogle(asGoogle({ start: { dateTime: '2030-06-01T10:00:00+01:00' }, end: { dateTime: '2030-06-01T11:00:00+01:00' } }), 'Europe/Lisbon')!;
    const r = inputFromGoogle(tram, changedFields(pushed, now), now);
    if ('refused' in r) throw new Error('expected input');
    expect(buildEntryPayload(r.input, ctx, tram as never).ok).toBe(false);
  });

  it('title, address and notes edits carry over; the footer is not copied into the notes', () => {
    const now = snapshotFromGoogle(asGoogle({ summary: 'Tram 28', location: 'Praça Martim Moniz', description: `Line 28, sit on the right<br><br>${SEPARATOR}<br>whatever` }), 'Europe/Lisbon')!;
    const fields = changedFields(pushed, now);
    expect(fields).toEqual(['title', 'location', 'description']);
    expect(inputFromGoogle(tram, fields, now)).toEqual({ input: { title: 'Tram 28', address: 'Praça Martim Moniz', notes: 'Line 28, sit on the right' } });
  });

  it('times of stays and journeys are refused; a blank title too', () => {
    const now = snapshotFromGoogle(asGoogle({ start: { dateTime: '2030-05-03T10:00:00+01:00' } }), 'Europe/Lisbon')!;
    expect(inputFromGoogle({ ...tram, stay: { check_in_day: '2030-05-01', nights: 1 } as never }, ['time'], now)).toHaveProperty('refused');
    expect(inputFromGoogle(tram, ['title'], { ...now, title: '  ' })).toHaveProperty('refused');
  });
});

describe('sign-in helpers', () => {
  it('reads the email from an ID token and compares secrets fully', () => {
    const payload = btoa(JSON.stringify({ email: 'owner@example.invalid' })).replace(/=+$/, '');
    expect(emailFromIdToken(`x.${payload}.y`)).toBe('owner@example.invalid');
    expect(emailFromIdToken('garbage')).toBeNull();
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abc', 'abd')).toBe(false);
    expect(sameSecret('', '')).toBe(false);
    expect(sameSecret(null, 'abc')).toBe(false);
  });
});
