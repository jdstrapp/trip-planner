import { describe, expect, it } from 'vitest';

import type { Entry, TripDay } from '../src/data/models';
import { movePayloads } from '../src/features/calendar/moves';
import { canReorder, canUnschedule, lengthOf, reorderPayloads, suggestStart, unschedulePayloads } from '../src/features/plan/reorder';

// Made-up test trip (not the owner's real plans): May 1–4, 2030, Lisbon then Porto.
const days: TripDay[] = ['2030-05-01', '2030-05-02', '2030-05-03', '2030-05-04'].map((date, i) => ({ id: `d${i + 1}`, trip_id: 't1', date, place_id: i < 2 ? 'lis' : 'opo', night_covered: i < 3 }));
const ctx = { days, tripStart: '2030-05-01', tripEnd: '2030-05-04', defaultZone: 'UTC', zoneOn: (d: string) => (d >= '2030-05-03' ? 'Europe/Lisbon' : 'UTC') };

let n = 0;
function entry(p: Partial<Entry>): Entry {
  n += 1;
  return {
    id: `e${n}`, trip_id: 't1', title: `Entry ${n}`, description: null, type: 'Sites', stage: 'planned',
    booking_status: 'not_needed', place_id: 'lis', day_id: null, created_via: 'app',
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
const timed = (date: string, start: string, end: string | null, p: Partial<Entry> = {}) =>
  entry({ start_at: at(date, start), end_at: end ? at(date, end) : null, start_time_zone: 'UTC', end_time_zone: end ? 'UTC' : null, ...p });

describe('drag to reorder', () => {
  it('suggests just after the row above, else an hour before the row below, else 9:00', () => {
    expect(suggestStart({ prevEnd: 10 * 60 + 40, nextStart: null })).toBe(10 * 60 + 45);
    expect(suggestStart({ prevEnd: 12 * 60, nextStart: 14 * 60 })).toBe(12 * 60);
    expect(suggestStart({ prevEnd: null, nextStart: 13 * 60 + 10 })).toBe(12 * 60);
    expect(suggestStart({ prevEnd: null, nextStart: 30 })).toBe(0);
    expect(suggestStart({ prevEnd: 1439, nextStart: null })).toBe(1425);
    expect(suggestStart({ prevEnd: null, nextStart: null })).toBe(9 * 60);
  });

  it('moves only plain entries', () => {
    expect(canReorder(timed('2030-05-01', '10:00', '11:00'))).toBe(true);
    expect(canReorder(entry({}))).toBe(true);
    expect(canReorder(timed('2030-05-01', '10:00', '11:00', { parent_entry_id: 'tour' }))).toBe(false);
    expect(canReorder(timed('2030-05-01', '10:00', '11:00', { archived_at: '2030-01-01' }))).toBe(false);
    expect(canReorder(entry({ start_at: at('2030-05-01', '18:00'), end_at: at('2030-05-02', '09:00'), start_time_zone: 'UTC', end_time_zone: 'UTC' }))).toBe(false);
  });

  it('keeps the length when the start changes', () => {
    const e = timed('2030-05-01', '10:00', '11:30');
    expect(lengthOf(e)).toBe(90);
    const r = reorderPayloads(e, { date: '2030-05-02', placeId: 'lis' }, '14:15', ctx);
    if ('error' in r) throw new Error(r.error);
    expect(r.apply).toMatchObject({ start_at: at('2030-05-02', '14:15'), end_at: at('2030-05-02', '15:45'), place_id: 'lis' });
    expect(r.undo).toMatchObject({ start_at: e.start_at, end_at: e.end_at });
  });

  it('plans a Not scheduled entry on the day it is dropped, in that place and its time zone', () => {
    const idea = entry({ stage: 'shortlisted' });
    const r = reorderPayloads(idea, { date: '2030-05-03', placeId: 'opo' }, '3 pm', ctx);
    if ('error' in r) throw new Error(r.error);
    // 15:00 in Lisbon in May is 14:00 UTC.
    expect(r.apply).toMatchObject({ stage: 'planned', place_id: 'opo', start_at: at('2030-05-03', '14:00'), start_time_zone: 'Europe/Lisbon', end_at: null });
    expect(r.undo).toMatchObject({ stage: 'shortlisted', start_at: null, place_id: 'lis' });
  });

  it('with no time, gives the entry only the day', () => {
    const r = reorderPayloads(entry({ stage: 'idea' }), { date: '2030-05-02', placeId: 'lis' }, '', ctx);
    if ('error' in r) throw new Error(r.error);
    expect(r.apply).toMatchObject({ stage: 'planned', start_at: null, day_id: 'd2' });
  });

  it('refuses a bad time, a time that runs past midnight, and stays or tour items', () => {
    const e = timed('2030-05-01', '10:00', '12:00');
    expect(reorderPayloads(e, { date: '2030-05-01', placeId: 'lis' }, 'soon', ctx)).toHaveProperty('error');
    expect(reorderPayloads(e, { date: '2030-05-01', placeId: 'lis' }, '23:00', ctx)).toHaveProperty('error');
    expect(reorderPayloads(timed('2030-05-01', '10:00', null, { parent_entry_id: 'x' }), { date: '2030-05-01', placeId: 'lis' }, '9:00', ctx)).toHaveProperty('error');
  });
});

describe('unschedule in one step (V1.2, owner Dec 14, 2026)', () => {
  it('only a plain entry with a date can be unscheduled', () => {
    expect(canUnschedule(timed('2030-05-01', '10:00', '11:00'))).toBe(true);
    expect(canUnschedule(entry({ day_id: 'd1' }))).toBe(true);
    expect(canUnschedule(entry({}))).toBe(false);
    expect(canUnschedule(timed('2030-05-01', '10:00', '11:00', { parent_entry_id: 'tour' }))).toBe(false);
  });

  it('clears the date, both times and the day; keeps the place; Planned and not booked becomes Shortlisted', () => {
    const e = timed('2030-05-01', '10:00', '11:30', { address: 'Rua Augusta 1', notes: 'Bring cash' });
    const r = unschedulePayloads(e, ctx);
    if ('error' in r) throw new Error(r.error);
    expect(r.apply).toMatchObject({ start_at: null, end_at: null, day_id: null, place_id: 'lis', stage: 'shortlisted', address: 'Rua Augusta 1', notes: 'Bring cash' });
    expect(r.undo).toMatchObject({ start_at: e.start_at, end_at: e.end_at, stage: 'planned' });
  });

  it('a booked entry stays Planned; an all-day entry loses its day', () => {
    const booked = timed('2030-05-02', '19:00', null, { booking_status: 'booked' });
    const r = unschedulePayloads(booked, ctx);
    if ('error' in r) throw new Error(r.error);
    expect(r.apply).toMatchObject({ start_at: null, stage: 'planned' });
    const allDay = unschedulePayloads(entry({ day_id: 'd2' }), ctx);
    if ('error' in allDay) throw new Error(allDay.error);
    expect(allDay.apply).toMatchObject({ day_id: null, start_at: null });
  });

  it('refuses stays and journeys', () => {
    expect('error' in unschedulePayloads(timed('2030-05-01', '10:00', null, { type: 'Getting around', transport: {} as Entry['transport'] }), ctx)).toBe(true);
  });

  it('dropped on All day: the times go, the entry stays on that day', () => {
    const e = timed('2030-05-01', '10:00', '11:00');
    const r = movePayloads(e, { kind: 'allDay', date: '2030-05-02', placeId: 'lis' }, ctx);
    if ('error' in r) throw new Error(r.error);
    expect(r.apply).toMatchObject({ start_at: null, end_at: null, day_id: 'd2', stage: 'planned' });
    expect('error' in movePayloads(e, { kind: 'unschedule' }, ctx)).toBe(false);
  });
});
