import { describe, expect, it } from 'vitest';

import type { Booking, Entry, Payment, Place, PlaceGuide, TripDay } from '@/data/models';
import { type Rate, rateBook } from '@/domain/currency';
import { buildBudget, entryAmounts, groupOf, placeEstimated, placeIdOf, withPlanned, withSpent, type Budget } from '@/features/budget/budget';
import { newDraft } from '@/features/entries/draft';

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
  } as Entry;
}
const booking = (total: number, currency: string): Booking =>
  ({ confirmation_number: null, total, currency, unit: null, booked_through: null, booked_on: null, terms: null, book_by: null, booking_phone: null }) as Booking;
const pay = (amount: number, currency: string, paid: string | null, home_amount: number | null = null): Payment =>
  ({ label: null, amount, currency, due_at: null, due_time_zone: null, paid_at: paid ? `${paid}T12:00:00.000Z` : null, home_amount });

// 1 EUR = 1.50 CAD on Nov 2, 1.60 CAD today; 1 VND = 0.00005 CAD.
const rows: Rate[] = [
  { rate_date: '2030-11-02', currency: 'EUR', cad_per_unit: 1.5, source: 'boc' },
  { rate_date: '2030-12-10', currency: 'EUR', cad_per_unit: 1.6, source: 'boc' },
  { rate_date: '2030-12-10', currency: 'VND', cad_per_unit: 0.00005, source: 'currency-api' },
];
const book = rateBook(rows);

const place = (id: string, name: string, sort_order: number, night_count: number, country = 'Italy'): Place =>
  ({ id, trip_id: 't1', place_key: name.toLowerCase(), run_index: 1, name, country, first_day: '', last_day: '', night_count, sort_order });
const rome = place('p1', 'Rome', 0, 3);
const hanoi = place('p2', 'Hanoi', 1, 2, 'Vietnam');
const days: TripDay[] = [
  { id: 'd1', trip_id: 't1', date: '2031-01-01', place_id: 'p1', night_covered: true },
  { id: 'd2', trip_id: 't1', date: '2031-01-04', place_id: 'p2', night_covered: true },
];
const guide = (place_key: string, g: Partial<PlaceGuide>): PlaceGuide =>
  ({ trip_id: 't1', place_key, currency_code: null, time_zone: null, ai_fields: {}, sources: {}, travel_mode: null, room_rate: null, meal_rate: null, rooms: 1, tables: 1, ...g }) as PlaceGuide;

/** Every row and estimate, added up independently of the totals. */
function sumOfRows(b: Budget): number {
  let s = 0;
  for (const p of b.places) {
    for (const g of p.groups) for (const r of g.rows) s += r.spent + r.planned + r.estimated;
    s += placeEstimated(p);
  }
  return Math.round(s * 100) / 100;
}

describe('groups and places', () => {
  it('puts each type in one group', () => {
    expect(groupOf({ type: 'Getting around', breakfast_of: null })).toBe('transport');
    expect(groupOf({ type: 'Stay', breakfast_of: null })).toBe('stay');
    expect(groupOf({ type: 'Restaurants', breakfast_of: null })).toBe('meals');
    expect(groupOf({ type: 'Sites', breakfast_of: 'stay-1' })).toBe('meals');
    expect(groupOf({ type: 'Activities', breakfast_of: null })).toBe('tours');
    expect(groupOf({ type: 'Tours and tickets', breakfast_of: null })).toBe('tours');
    expect(groupOf({ type: 'Markets', breakfast_of: null })).toBe('other');
  });
  it('counts travel at the place it arrives at', () => {
    const f = entry({
      type: 'Getting around',
      place_id: 'p1',
      transport: { transport_mode: 'flight', origin: 'Rome', destination: 'Hanoi', departure_at: '2031-01-03T22:00:00.000Z', departure_time_zone: 'UTC', arrival_at: '2031-01-04T10:00:00.000Z', arrival_time_zone: 'UTC', provider_number: null, seats: null, route_reference: null },
    });
    expect(placeIdOf(f, days)).toBe('p2');
    expect(placeIdOf(entry({ place_id: 'p1' }), days)).toBe('p1');
  });
});

describe('Spent and Planned', () => {
  it('converts a paid payment at the rate on the day it was paid', () => {
    const e = entry({ booking: booking(300, 'EUR'), payments: [pay(100, 'EUR', '2030-11-02')] });
    // Spent 100 EUR × 1.50; Planned (300 − 100) EUR × 1.60 today.
    expect(entryAmounts(e, book, 'CAD')).toEqual({ spent: 150, planned: 320, missingRate: false });
  });
  it('uses what the card charged when entered', () => {
    const e = entry({ booking: booking(300, 'EUR'), payments: [pay(100, 'EUR', '2030-11-02', 155.4)] });
    expect(entryAmounts(e, book, 'CAD').spent).toBe(155.4);
  });
  it('with no total, Planned is the unpaid payments', () => {
    const e = entry({ payments: [pay(50, 'EUR', null), pay(20, 'CAD', '2030-12-01')] });
    expect(entryAmounts(e, book, 'CAD')).toEqual({ spent: 20, planned: 80, missingRate: false });
  });
  it('never goes below zero when more is paid than the total', () => {
    const e = entry({ booking: booking(100, 'CAD'), payments: [pay(120, 'CAD', '2030-12-01')] });
    expect(entryAmounts(e, book, 'CAD')).toEqual({ spent: 120, planned: 0, missingRate: false });
  });
  it('flags a missing rate and leaves the amount out', () => {
    const e = entry({ booking: booking(100, 'GBP') });
    expect(entryAmounts(e, book, 'CAD')).toEqual({ spent: 0, planned: 0, missingRate: true });
  });
});

describe('the whole Budget', () => {
  const hotel = entry({ title: 'Hotel Roma', type: 'Stay', place_id: 'p1', booking: booking(600, 'EUR'), payments: [pay(200, 'EUR', '2030-11-02')] });
  const dinner = entry({ title: 'Dinner', type: 'Restaurants', place_id: 'p1', day_id: 'd1', booking: booking(50, 'EUR') });
  const tour = entry({ title: 'Vatican', type: 'Tours and tickets', place_id: 'p1', booking: booking(80, 'CAD') });
  const pho = entry({ title: 'Pho', type: 'Restaurants', place_id: 'p2', payments: [pay(200000, 'VND', null)] });
  const idea = entry({ title: 'Idea', stage: 'idea', place_id: 'p1', booking: booking(999, 'CAD') });
  const gone = entry({ title: 'Archived', place_id: 'p1', archived_at: '2030-12-01', booking: booking(999, 'CAD') });
  const nowhere = entry({ title: 'Insurance', booking: booking(100, 'CAD') });
  const guides = [
    guide('rome', { room_rate: 150, meal_rate: 40, rooms: 1, tables: 1 }),
    guide('hanoi', { room_rate: 1000000, meal_rate: 300000, rooms: 2, tables: 1, ai_fields: { room_rate: 'claude' } as PlaceGuide['ai_fields'] }),
  ];
  const b = buildBudget([hanoi, rome], days, [hotel, dinner, tour, pho, idea, gone, nowhere], guides, book, 'CAD');

  it('keeps the trip order, with entries without a place last', () => {
    expect(b.places.map((p) => p.place?.name ?? 'none')).toEqual(['Rome', 'Hanoi', 'none']);
  });
  it('leaves out ideas, shortlisted and archived entries', () => {
    const titles = b.places.flatMap((p) => p.groups.flatMap((g) => g.rows.map((r) => r.entry.title)));
    expect(titles).not.toContain('Idea');
    expect(titles).not.toContain('Archived');
  });
  it('estimates rooms and meals, less what is spent and planned on them', () => {
    const r = b.places[0];
    // Rooms 1 × 3 × 150 + meals 1 × 2 × 3 × 40 = 690 EUR × 1.60 = 1104 CAD.
    expect(r.estimate?.gross).toBe(1104);
    // Hotel: spent 200 × 1.50 = 300, planned 400 × 1.60 = 640; dinner planned 80.
    expect(r.estimate?.covered).toBe(1020);
    expect(placeEstimated(r)).toBe(84);
    expect(r.estimate?.ai).toEqual({ room_rate: false, meal_rate: false });
    expect(b.places[1].estimate?.ai.room_rate).toBe(true);
  });
  it('gives a tour\'s nights no room cost (meals still count)', () => {
    const tourEntry = entry({ type: 'Tours and tickets', place_id: 'p1', booking: booking(0, 'CAD') });
    const night = entry({ type: 'Stay', place_id: 'p1', parent_entry_id: tourEntry.id, stay: { check_in_day: '2031-01-01', check_in_time: null, nights: 2, check_out_time: null, accommodation_name: null, place_name: 'Rome', country: null, breakfast_included: false } });
    const t = buildBudget([rome], days, [tourEntry, night], [guide('rome', { room_rate: 150, meal_rate: 40 })], book, 'CAD');
    // Rooms 1 × (3 − 2) × 150 + meals 1 × 2 × 3 × 40 = 390 EUR × 1.60 = 624 CAD.
    expect(t.places[0].estimate?.tourNights).toBe(2);
    expect(placeEstimated(t.places[0])).toBe(624);
  });
  it('never estimates below zero', () => {
    const big = buildBudget([rome], days, [entry({ type: 'Stay', place_id: 'p1', booking: booking(5000, 'CAD') })], [guide('rome', { room_rate: 150 })], book, 'CAD');
    expect(placeEstimated(big.places[0])).toBe(0);
  });
  it('adds up: the grand total equals the sum of every row, nothing twice', () => {
    expect(b.total).toBe(sumOfRows(b));
    expect(b.total).toBeCloseTo(b.spent + b.planned + b.estimated, 6);
    for (const p of b.places) {
      expect(p.total).toBeCloseTo(p.groups.reduce((s, g) => s + g.total, 0) + placeEstimated(p), 6);
    }
    // Hanoi: Pho planned 200,000 × 0.00005 = 10; rooms 2 × 2 × 1,000,000 + meals 2 × 2 × 300,000 = 5.2M VND = 260; less 10.
    expect(b.places[1].total).toBe(260);
  });
  it('can type into rows with at most one payment', () => {
    const two = entry({ place_id: 'p1', payments: [pay(1, 'CAD', null), pay(2, 'CAD', null)] });
    const x = buildBudget([rome], days, [two, tour], [], book, 'CAD');
    const rowsOf = x.places[0].groups.flatMap((g) => g.rows);
    expect(rowsOf.find((r) => r.entry.id === two.id)?.editable).toBe(false);
    expect(rowsOf.find((r) => r.entry.id === tour.id)?.editable).toBe(true);
  });
});

describe('editing in the sheet', () => {
  const base = newDraft('t1', 'UTC');
  const p0 = { label: 'Deposit', amount: '100', currency: 'EUR', due_date: '', paid: false, paid_at: null, home_amount: '' };
  it('Spent with no payment adds a paid one in the home currency', () => {
    expect(withSpent(base, 45.5, 'CAD').payments).toEqual([{ label: 'Paid', amount: '45.5', currency: 'CAD', due_date: '', paid: true, paid_at: null, home_amount: '' }]);
    expect(withSpent(base, null, 'CAD').payments).toEqual([]);
  });
  it('Spent on a foreign payment records what the card charged', () => {
    expect(withSpent({ ...base, payments: [p0] }, 160, 'CAD').payments[0]).toMatchObject({ paid: true, amount: '100', home_amount: '160' });
    expect(withSpent({ ...base, payments: [{ ...p0, paid: true, home_amount: '160' }] }, null, 'CAD').payments[0]).toMatchObject({ paid: false, home_amount: '' });
  });
  it('Planned sets the booking total to what is left plus what is paid', () => {
    const d = { ...base, booking: { ...withPlanned(base, 1, book, 'CAD')!.booking!, currency: 'EUR', total: '300' }, payments: [{ ...p0, paid: true }] };
    // 160 CAD left = 100 EUR today; paid 100 EUR: total 200 EUR.
    expect(withPlanned(d, 160, book, 'CAD')?.booking).toMatchObject({ total: '200', currency: 'EUR' });
    expect(withPlanned(base, 80, book, 'CAD')?.booking).toMatchObject({ total: '80', currency: 'CAD' });
    expect(withPlanned({ ...d, booking: { ...d.booking, currency: 'GBP' } }, 10, book, 'CAD')).toBeNull();
  });
});
