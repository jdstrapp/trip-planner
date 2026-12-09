import { describe, expect, it } from 'vitest';

import { addDays, daysBetween, eachDay, formatDate, formatDateRange, isIsoDate, todayIn } from '@/domain/dates';
import { addBookingLabel, defaultBookingStatus, groupEntries, groupOf } from '@/domain/entryTypes';
import { parseQuickAdd, titleFromUrl } from '@/domain/quickAdd';
import { clearAiField, clearEditedFields, markAiFilled, needsCheck } from '@/domain/review';
import {
  formatTime,
  isValidTimeZone,
  localToUtc,
  parseTypedTime,
  utcToLocal,
  zoneLabel,
  zoneOffsetMinutes,
} from '@/domain/time';
import {
  isPastTrip,
  lengthAndCountdown,
  splitTrips,
  timingLabel,
  tripStatus,
  validateTripForm,
  type TripTiming,
} from '@/domain/trips';

describe('typed times (02-information-architecture §8)', () => {
  it.each([
    ['15:30', '15:30'],
    ['1530', '15:30'],
    ['930', '09:30'],
    ['3:30 pm', '15:30'],
    ['3:30pm', '15:30'],
    ['4pm', '16:00'],
    ['4 p.m.', '16:00'],
    ['12am', '00:00'],
    ['12pm', '12:00'],
    ['15h30', '15:30'],
    ['', ''],
  ])('parses %j as %j', (input, out) => {
    expect(parseTypedTime(input)).toBe(out);
  });
  it.each(['25:00', '13pm', '0am', '7:60', 'noonish', '3:3'])('rejects %j', (input) => {
    expect(parseTypedTime(input)).toBeNull();
  });
  it('formats in the owner preference', () => {
    expect(formatTime('15:30', '24h')).toBe('15:30');
    expect(formatTime('15:30', '12h')).toBe('3:30 pm');
    expect(formatTime('00:05', '12h')).toBe('12:05 am');
    expect(formatTime('12:00', '12h')).toBe('12:00 pm');
  });
});

describe('time zones', () => {
  it('validates IANA zones and explicit offsets', () => {
    expect(isValidTimeZone('Europe/Lisbon')).toBe(true);
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('+07:00')).toBe(true);
    expect(isValidTimeZone('-03:30')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('+15:00')).toBe(false);
  });
  it('converts local time in a zone to UTC and back', () => {
    expect(localToUtc('2030-05-02', '19:30', 'Europe/Lisbon')).toBe('2030-05-02T18:30:00.000Z');
    expect(localToUtc('2030-01-15', '08:00', 'Asia/Kolkata')).toBe('2030-01-15T02:30:00.000Z');
    expect(localToUtc('2030-05-06', '00:30', '+01:00')).toBe('2030-05-05T23:30:00.000Z');
    expect(utcToLocal('2030-05-05T23:30:00.000Z', '+01:00')).toEqual({ date: '2030-05-06', time: '00:30' });
    expect(utcToLocal('2030-05-02T18:30:00.000Z', 'Europe/Lisbon')).toEqual({ date: '2030-05-02', time: '19:30' });
  });
  it('handles daylight-saving changes deterministically (Toronto)', () => {
    // Before and after the March 2030 change (EST -05:00 -> EDT -04:00).
    expect(localToUtc('2030-03-09', '12:00', 'America/Toronto')).toBe('2030-03-09T17:00:00.000Z');
    expect(localToUtc('2030-03-11', '12:00', 'America/Toronto')).toBe('2030-03-11T16:00:00.000Z');
    // 02:30 does not exist on Mar 10, 2030: it moves forward to 03:30 EDT.
    expect(utcToLocal(localToUtc('2030-03-10', '02:30', 'America/Toronto'), 'America/Toronto').time).toBe('03:30');
    // 01:30 happens twice on Nov 3, 2030: the first (EDT) occurrence is used.
    expect(localToUtc('2030-11-03', '01:30', 'America/Toronto')).toBe('2030-11-03T05:30:00.000Z');
    expect(zoneOffsetMinutes('America/Toronto', new Date('2030-07-01T12:00:00Z'))).toBe(-240);
  });
  it('labels zones briefly', () => {
    expect(zoneLabel('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
    expect(zoneLabel('+07:00')).toBe('UTC+07:00');
  });
});

describe('dates', () => {
  it('does calendar arithmetic without the device zone', () => {
    expect(addDays('2030-02-28', 1)).toBe('2030-03-01');
    expect(addDays('2032-02-28', 1)).toBe('2032-02-29');
    expect(daysBetween('2030-05-01', '2030-05-12')).toBe(11);
    expect(eachDay('2030-12-30', '2031-01-02')).toEqual(['2030-12-30', '2030-12-31', '2031-01-01', '2031-01-02']);
  });
  it('validates ISO dates', () => {
    expect(isIsoDate('2030-05-01')).toBe(true);
    expect(isIsoDate('2030-02-30')).toBe(false);
    expect(isIsoDate('2030-5-1')).toBe(false);
  });
  it('formats dates and ranges', () => {
    expect(formatDate('2030-05-04', { weekday: true })).toBe('Sat, May 4');
    expect(formatDateRange('2030-05-01', '2030-05-12')).toBe('May 1 – 12, 2030');
    expect(formatDateRange('2030-04-28', '2030-05-03')).toBe('Apr 28 – May 3, 2030');
    expect(formatDateRange('2030-12-28', '2031-01-04')).toBe('Dec 28, 2030 – Jan 4, 2031');
  });
  it('knows today in a zone', () => {
    const instant = new Date('2030-05-01T02:00:00Z');
    expect(todayIn('America/Toronto', instant)).toBe('2030-04-30');
    expect(todayIn('Asia/Tokyo', instant)).toBe('2030-05-01');
  });
});

describe('entry types, booking defaults and groups', () => {
  it('starts the four bookable types as To book', () => {
    expect(defaultBookingStatus('Stay')).toBe('to_book');
    expect(defaultBookingStatus('Getting around')).toBe('to_book');
    expect(defaultBookingStatus('Restaurants')).toBe('to_book');
    expect(defaultBookingStatus('Tours and tickets')).toBe('to_book');
    expect(defaultBookingStatus('Museums and galleries')).toBe('not_needed');
    expect(defaultBookingStatus('Rooftop bars')).toBe('not_needed');
  });
  it('uses Add ticket for museums and nature', () => {
    expect(addBookingLabel('Museums and galleries')).toBe('Add ticket');
    expect(addBookingLabel('Restaurants')).toBe('Add booking');
  });
  it('puts other types in Do and see', () => {
    expect(groupOf('Stay')).toBe('Stay');
    expect(groupOf('Markets')).toBe('Do and see');
    expect(groupOf('Rooftop bars')).toBe('Do and see');
  });
  it('groups in the fixed order and promotes busy do-and-see types', () => {
    const e = (type: string, n: number) => Array.from({ length: n }, () => ({ type }));
    const small = groupEntries([...e('Sites', 2), ...e('Stay', 1), ...e('Restaurants', 1)]);
    expect(small.map((g) => g.heading)).toEqual(['Stay', 'Restaurants', 'Do and see']);

    const big = groupEntries([...e('Markets', 3), ...e('Sites', 4), ...e('Shopping', 2)]);
    expect(big.map((g) => [g.heading, g.entries.length])).toEqual([
      ['Markets', 3],
      ['Sites', 4],
      ['More to do and see', 2],
    ]);
  });
});

describe('quick add parsing', () => {
  it('starts a link entry from a pasted URL', () => {
    expect(parseQuickAdd('https://example.com/places/plum-rain-dumplings?ref=x')).toEqual({
      kind: 'link',
      url: 'https://example.com/places/plum-rain-dumplings?ref=x',
      title: 'Plum Rain Dumplings',
    });
    expect(titleFromUrl('https://www.example.org/')).toBe('example.org');
  });
  it('reads a simple time and meal', () => {
    expect(parseQuickAdd('Dinner at 7pm')).toMatchObject({ title: 'Dinner', type: 'Restaurants', time: '19:00' });
    expect(parseQuickAdd('Lunch at Cervejaria Ramiro 1:30 pm')).toMatchObject({
      title: 'Cervejaria Ramiro',
      type: 'Restaurants',
      time: '13:30',
      meal: 'lunch',
    });
    expect(parseQuickAdd('Tile museum 10:00')).toMatchObject({ type: 'Museums and galleries', time: '10:00' });
  });
  it('keeps plain text as a title without inventing a time', () => {
    expect(parseQuickAdd('Belém Tower')).toMatchObject({ title: 'Belém Tower', type: 'Sites', time: '' });
    expect(parseQuickAdd('Room 13pm')).toMatchObject({ time: '' });
    expect(parseQuickAdd('   ')).toBeNull();
  });
});

describe('AI review markers', () => {
  it('marks, clears one field when edited, and clears all on check', () => {
    let ai = markAiFilled({}, ['type', 'address'], '2030-01-01T00:00:00Z');
    expect(needsCheck(ai)).toBe(true);
    ai = clearEditedFields(ai, { type: 'Sites', address: 'A' }, { type: 'Markets', address: 'A' });
    expect(Object.keys(ai)).toEqual(['address']);
    expect(clearAiField(ai, 'address')).toEqual({});
    expect(needsCheck({})).toBe(false);
  });
  it('supports nested field paths', () => {
    const ai = markAiFilled({}, ['stay.check_in_time']);
    const out = clearEditedFields(ai, { stay: { check_in_time: '15:00' } }, { stay: { check_in_time: '14:00' } });
    expect(out).toEqual({});
  });
});

describe('trips screen rules', () => {
  const t = (name: string, start: string | null, end: string | null, approx: TripTiming['approximate_timing'] = null) => ({
    name,
    exact_start_date: start,
    exact_end_date: end,
    approximate_timing: approx,
  });
  const today = '2030-06-15';

  it('splits Upcoming (soonest first) and Past (most recent first)', () => {
    const trips = [
      t('Later', '2030-09-01', '2030-09-10'),
      t('Soon', '2030-07-01', '2030-07-05'),
      t('Now', '2030-06-10', '2030-06-20'),
      t('Old', '2029-01-01', '2029-01-10'),
      t('Recent', '2030-05-01', '2030-05-12'),
      t('Someday', null, null, { mode: 'season', season: 'Spring', year: 2031 }),
      t('Undated', null, null),
      t('Last month', null, null, { mode: 'month', month: '2030-05' }),
    ];
    const { upcoming, past } = splitTrips(trips, today);
    expect(upcoming.map((x) => x.name)).toEqual(['Now', 'Soon', 'Later', 'Someday', 'Undated']);
    expect(past.map((x) => x.name)).toEqual(['Recent', 'Last month', 'Old']);
  });
  it('treats a trip ending today as upcoming (still underway)', () => {
    expect(isPastTrip(t('x', '2030-06-01', '2030-06-15'), today)).toBe(false);
  });
  it('labels timing, length and countdown', () => {
    expect(timingLabel(t('x', '2030-05-01', '2030-05-12'))).toBe('May 1 – 12, 2030');
    expect(timingLabel(t('x', null, null, { mode: 'month', month: '2031-04' }))).toBe('April 2031');
    expect(timingLabel(t('x', null, null, { mode: 'season', season: 'Autumn', year: 2031 }))).toBe('Autumn 2031');
    expect(timingLabel(t('x', null, null))).toBe('Dates not set');
    expect(lengthAndCountdown(t('x', '2030-07-01', '2030-07-05'), today)).toBe('5 days · in 16 days');
    expect(lengthAndCountdown(t('x', '2030-06-16', '2030-06-16'), today)).toBe('1 day · tomorrow');
    expect(lengthAndCountdown(t('x', '2030-06-10', '2030-06-20'), today)).toBe('11 days · day 6 of 11');
    expect(lengthAndCountdown(t('x', '2030-05-01', '2030-05-12'), today)).toBe('12 days · ended');
    expect(lengthAndCountdown(t('x', null, null), today)).toBeNull();
  });
  it('summarizes booking tasks and missing nights', () => {
    expect(tripStatus({ to_book_count: 0, missing_nights: 0 })).toEqual({ text: 'All clear', tone: 'clear' });
    expect(tripStatus({ to_book_count: 3, missing_nights: 1 })).toEqual({
      text: '3 to book · 1 night without a stay',
      tone: 'warn',
    });
    expect(tripStatus({ to_book_count: 0, missing_nights: 2 }).text).toBe('2 nights without a stay');
  });
  it('validates the trip form', () => {
    const base = {
      name: 'Trip',
      mode: 'exact' as const,
      start: '2030-05-01',
      end: '2030-05-12',
      month: '',
      year: '',
      home_time_zone: 'America/Toronto',
      home_currency: 'CAD',
    };
    expect(validateTripForm(base, isIsoDate, isValidTimeZone)).toEqual({});
    expect(validateTripForm({ ...base, name: ' ', end: '2030-04-01' }, isIsoDate, isValidTimeZone)).toMatchObject({
      name: expect.any(String),
      end: expect.stringMatching(/on or after/),
    });
    expect(validateTripForm({ ...base, mode: 'month', month: '2030-13' }, isIsoDate, isValidTimeZone)).toHaveProperty('month');
    expect(validateTripForm({ ...base, home_currency: 'cad' }, isIsoDate, isValidTimeZone)).toHaveProperty('home_currency');
  });
});
