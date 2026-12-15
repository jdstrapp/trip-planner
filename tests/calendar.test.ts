import { describe, expect, it } from 'vitest';

import type { Entry, Place, TripDay } from '../src/data/models';
import { allDayItems, calEvents, calendarSpan, eventTone, layoutColumns, mondayOf, monthCells, nightOf, snap, snapDelta, stayTime } from '../src/domain/calendar';
import type { Filters } from '../src/domain/filters';
import { canDrag, canResize, movePayloads } from '../src/features/calendar/moves';
import { withNewTimes } from '../src/data/optimistic';

// Made-up test trip (not the owner's real plans): May 1–4, 2030.
const days: TripDay[] = ['2030-05-01', '2030-05-02', '2030-05-03', '2030-05-04'].map((date, i) => ({ id: `d${i + 1}`, trip_id: 't1', date, place_id: 'p', night_covered: i < 3 }));
const places: Place[] = [{ id: 'p', trip_id: 't1', place_key: 'lisbon', run_index: 1, name: 'Lisbon', country: 'Portugal', first_day: '2030-05-01', last_day: '2030-05-04', night_count: 3, sort_order: 1 }];
const ctx = { days, tripStart: '2030-05-01', tripEnd: '2030-05-04', defaultZone: 'UTC' };
const cal: Filters = { stages: ['planned', 'done'], types: null, alert: 'all' };

let n = 0;
function entry(p: Partial<Entry>): Entry {
  n += 1;
  return {
    id: `e${String(n).padStart(2, '0')}`, trip_id: 't1', title: `Entry ${n}`, description: null, type: 'Sites', stage: 'planned',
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
const at = (date: string, time: string) => `${date}T${time}:00.000Z`;
const timed = (title: string, date: string, start: string, end: string | null, p: Partial<Entry> = {}) =>
  entry({ title, start_at: at(date, start), end_at: end ? at(date, end) : null, start_time_zone: 'UTC', end_time_zone: end ? 'UTC' : null, ...p });
const hotel = entry({ title: 'Hotel', type: 'Stay', booking_status: 'booked', stay: { check_in_day: '2030-05-01', check_in_time: '14:00:00', nights: 3, check_out_time: null, accommodation_name: null, place_name: 'Lisbon', country: null, breakfast_included: false } });

describe('stay planned times', () => {
  // Planned arrival and departure are the entry's own start and end (change O), in UTC here.
  const st = (p: Partial<NonNullable<Entry['stay']>> = {}, times: { arrive?: string; leave?: string } = {}) =>
    entry({
      title: 'La Siesta', type: 'Stay', booking_status: 'booked',
      stay: { ...hotel.stay!, check_in_time: '14:00:00', check_out_time: '12:00:00', ...p },
      start_at: times.arrive ? at('2030-05-01', times.arrive) : null, start_time_zone: times.arrive ? 'UTC' : null,
      end_at: times.leave ? at('2030-05-04', times.leave) : null, end_time_zone: times.leave ? 'UTC' : null,
    });
  it('uses the policy time, marked not set, until a planned time is set', () => {
    expect(stayTime(st(), 'arrive')).toEqual({ min: 840, set: false, note: null });
    expect(stayTime(st({ check_in_time: null }), 'arrive')).toMatchObject({ min: 900, set: false });
    expect(stayTime(st({ check_out_time: null }), 'leave')).toMatchObject({ min: 660, set: false });
  });
  it('shows the planned time, with a gentle note when outside the policy', () => {
    expect(stayTime(st({}, { arrive: '13:30' }), 'arrive')).toEqual({
      min: 810, set: true, note: 'before check-in 14:00: ask about early check-in or bag storage',
    });
    expect(stayTime(st({}, { arrive: '16:00' }), 'arrive')?.note).toBeNull();
    expect(stayTime(st({}, { leave: '13:00' }), 'leave')?.note).toBe('after check-out 12:00: ask about late check-out or bag storage');
    const ev = calEvents('2030-05-01', [st({}, { arrive: '13:30' })], cal)[0];
    expect(ev).toMatchObject({ label: 'Arrive', s: 810, movable: true, stay: { role: 'arrive', notSet: false } });
  });
  it('dragging changes only the planned time, never the dates', () => {
    const h = st({}, { leave: '10:00' });
    const r = movePayloads(h, { kind: 'stay', role: 'leave', startMin: 9 * 60 + 15 }, ctx);
    if ('error' in r) throw new Error(r.error);
    expect(r.apply.stay).toMatchObject({ check_in_day: '2030-05-01', nights: 3, check_in_time: '14:00' });
    expect(r.apply).toMatchObject({ start_at: null, end_at: at('2030-05-04', '09:15') });
    expect(r.undo).toMatchObject({ end_at: at('2030-05-04', '10:00') });
    expect(movePayloads(h, { kind: 'stay', role: 'arrive', startMin: 1440 }, ctx)).toHaveProperty('error');
  });
  it('sends the stay zone for new breakfasts when known', () => {
    const r = movePayloads(st({ breakfast_included: true }), { kind: 'stay', role: 'arrive', startMin: 600 }, { ...ctx, stayZone: () => 'Europe/Lisbon' });
    if ('error' in r) throw new Error(r.error);
    expect(r.apply.breakfast_time_zone).toBe('Europe/Lisbon');
    expect(r.apply.stay?.breakfast_included).toBe(true);
  });
});

describe('calendar events', () => {
  it('shows stay check-in and check-out moments and timed entries, honouring the stage filter', () => {
    const dinner = timed('Dinner', '2030-05-01', '19:00', '21:00');
    const idea = timed('Idea', '2030-05-01', '10:00', null, { stage: 'idea' });
    expect(calEvents('2030-05-01', [hotel, dinner, idea], cal).map((e) => `${e.label}|${e.entry.title}|${e.s}-${e.e}|${e.movable}`)).toEqual([
      'Arrive|Hotel|840-870|true',
      '|Dinner|1140-1260|true',
    ]);
    expect(calEvents('2030-05-04', [hotel], cal).map((e) => `${e.label} ${e.s}`)).toEqual(['Leave 660']);
    expect(calEvents('2030-05-01', [idea], { ...cal, stages: ['idea'] })).toHaveLength(1);
  });
  it('shows a multi-day entry starting, then all day, then ending, and never as movable', () => {
    const cruise = entry({ title: 'Cruise', start_at: at('2030-05-01', '18:00'), end_at: at('2030-05-03', '09:00'), start_time_zone: 'UTC', end_time_zone: 'UTC' });
    expect(calEvents('2030-05-01', [cruise], cal)[0]).toMatchObject({ label: 'Starts', movable: false });
    expect(allDayItems('2030-05-02', { days, places, entries: [cruise], today: '2030-04-01', defaultZone: 'UTC' }, cal).map((x) => (x.kind === 'span' ? x.text : x.kind))).toContain('All day, day 2 of 3');
    expect(calEvents('2030-05-03', [cruise], cal)[0]).toMatchObject({ label: 'Ends', s: 480, e: 540 });
  });
});

describe('all-day band and night', () => {
  it('always shows missing travel; shows untimed day entries and deadlines', () => {
    const untimed = entry({ title: 'Museum', day_id: 'd2' });
    const booked = entry({ title: 'Tour', booking_status: 'booked', deadlines: [{ deadline_at: at('2030-05-02', '12:00'), deadline_time_zone: 'UTC', description: null, penalty_text: null }] });
    const items = (d: string, f = cal) => allDayItems(d, { days, places, entries: [untimed, booked], today: '2030-04-01', defaultZone: 'UTC' }, f).map((x) => x.kind);
    expect(items('2030-05-01')).toEqual(['missing']);
    expect(items('2030-05-02')).toEqual(['untimed', 'deadline']);
    expect(items('2030-05-02', { ...cal, alert: 'to_book' })).toEqual([]);
  });
  it('the night shows the stay, a missing bed, or the end of the trip', () => {
    expect(nightOf('2030-05-02', days, [hotel])).toMatchObject({ kind: 'stay' });
    expect(nightOf('2030-05-02', days, [])).toEqual({ kind: 'missing' });
    expect(nightOf('2030-05-04', days, [])).toEqual({ kind: 'trip_ends' });
    expect(nightOf('2030-06-01', days, [])).toEqual({ kind: 'outside' });
  });
});

describe('grids', () => {
  it('weeks start on Monday and months are whole weeks', () => {
    expect(mondayOf('2030-05-01')).toBe('2030-04-29'); // a Wednesday
    expect(mondayOf('2030-05-05')).toBe('2030-04-29'); // a Sunday
    const cells = monthCells('2030-05-17');
    expect(cells[0]).toBe('2030-04-29');
    expect(cells.length % 7).toBe(0);
    expect(cells.at(-1)).toBe('2030-06-02');
  });
  it('places overlapping events side by side', () => {
    const a = timed('A', '2030-05-02', '10:00', '12:00');
    const b = timed('B', '2030-05-02', '11:00', '13:00');
    const c = timed('C', '2030-05-02', '14:00', '15:00');
    expect(layoutColumns(calEvents('2030-05-02', [a, b, c], cal)).map((x) => `${x.ev.entry.title}:${x.col}/${x.cols}`)).toEqual(['A:0/2', 'B:1/2', 'C:0/1']);
  });
  it('snaps to 15 minutes', () => {
    expect([snap(607), snap(608), snap(-20), snap(1500)]).toEqual([600, 615, 0, 1440]);
  });
  it('booked and To book look different', () => {
    expect(eventTone(entry({ booking_status: 'booked' }))).toBe('booked');
    expect(eventTone(entry({ booking_status: 'to_book' }))).toBe('to_book');
    expect(eventTone(hotel)).toBe('stay');
  });
});

describe('dragging', () => {
  it('turns a drag distance into whole 15-minute steps, both up and down', () => {
    const px = 48 / 60; // Day view: 48 pixels an hour
    expect(snapDelta(0, px)).toBe(0);
    expect(snapDelta(5, px)).toBe(0);
    expect(snapDelta(12, px)).toBe(15);
    expect(snapDelta(48, px)).toBe(60);
    expect(snapDelta(-48, px)).toBe(-60);
    expect(snapDelta(-130, px)).toBe(-165);
    expect(snapDelta(48 * 30, px)).toBe(1800); // not capped: the caller keeps the result within the day
  });
  it('moves keeping the length, resizes in place, and moves to another day', () => {
    const e = timed('Walk', '2030-05-02', '10:00', '11:30');
    const m = movePayloads(e, { kind: 'time', startMin: 14 * 60 + 15 }, ctx);
    if ('error' in m) throw new Error(m.error);
    expect(m.apply).toMatchObject({ start_at: at('2030-05-02', '14:15'), end_at: at('2030-05-02', '15:45') });
    expect(m.undo).toMatchObject({ start_at: e.start_at, end_at: e.end_at });
    const r = movePayloads(e, { kind: 'resize', endMin: 12 * 60 }, ctx);
    if ('error' in r) throw new Error(r.error);
    expect(r.apply.end_at).toBe(at('2030-05-02', '12:00'));
    const d = movePayloads(e, { kind: 'day', date: '2030-05-03' }, ctx);
    if ('error' in d) throw new Error(d.error);
    expect(d.apply.start_at).toBe(at('2030-05-03', '10:00'));
  });
  it('shows a dropped entry at its new place before the server answers', () => {
    const e = timed('Walk', '2030-05-02', '10:00', '11:30');
    const d = movePayloads(e, { kind: 'day', date: '2030-05-03' }, ctx);
    if ('error' in d) throw new Error(d.error);
    const shown = withNewTimes(e, d.apply);
    expect(calEvents('2030-05-03', [shown], cal).map((x) => x.entry.title)).toEqual(['Walk']);
    expect(calEvents('2030-05-02', [shown], cal)).toEqual([]);
    expect(shown.title).toBe('Walk');
  });
  it('never drags stays or multi-day entries, and refuses moves past midnight', () => {
    expect(canDrag(hotel)).toBe(false);
    const cruise = entry({ start_at: at('2030-05-01', '18:00'), end_at: at('2030-05-03', '09:00'), start_time_zone: 'UTC', end_time_zone: 'UTC' });
    expect(canDrag(cruise)).toBe(false);
    const late = timed('Late', '2030-05-02', '22:00', '23:00');
    expect(movePayloads(late, { kind: 'time', startMin: 23 * 60 + 30 }, ctx)).toHaveProperty('error');
  });
  it('moves a train by shifting departure and arrival together; its arrival cannot be resized', () => {
    const train = entry({
      type: 'Getting around',
      transport: { transport_mode: 'train', origin: 'A', destination: 'B', departure_at: at('2030-05-02', '08:00'), departure_time_zone: 'UTC', arrival_at: at('2030-05-02', '10:00'), arrival_time_zone: 'UTC', provider_number: null, seats: null, route_reference: null },
    });
    expect(canResize(train)).toBe(false);
    const m = movePayloads(train, { kind: 'time', startMin: 9 * 60 }, ctx);
    if ('error' in m) throw new Error(m.error);
    expect(m.apply.transport).toMatchObject({ departure_at: at('2030-05-02', '09:00'), arrival_at: at('2030-05-02', '11:00') });
  });
});

describe('Month covers upcoming payments (owner, Dec 14, 2026)', () => {
  const tripDays: TripDay[] = ['2030-05-01', '2030-05-02', '2030-05-03'].map((date, i) => ({ id: `d${i}`, trip_id: 't', date, place_id: null, night_covered: null }));
  const pay = (due: string, paid = false) =>
    entry({ title: 'Tour', booking_status: 'booked', payments: [{ label: 'Balance', amount: 220.22, currency: 'CAD', due_at: `${due}T05:00:00Z`, due_time_zone: 'UTC', paid_at: paid ? '2030-01-01T00:00:00Z' : null, home_amount: null }] });
  it('widens to a balance due before the trip', () => {
    expect(calendarSpan(tripDays, [pay('2030-03-27')], '2030-01-10', 'UTC')).toEqual({ first: '2030-03-27', last: '2030-05-03' });
  });
  it('ignores dates already past', () => {
    expect(calendarSpan(tripDays, [pay('2030-01-02')], '2030-01-10', 'UTC')).toEqual({ first: '2030-05-01', last: '2030-05-03' });
  });
  it('is the trip alone without payments, and nothing without days', () => {
    expect(calendarSpan(tripDays, [], '2030-01-10', 'UTC')).toEqual({ first: '2030-05-01', last: '2030-05-03' });
    expect(calendarSpan([], [pay('2030-03-27')], '2030-01-10', 'UTC')).toBeNull();
  });
});
