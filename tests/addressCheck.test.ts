import { describe, expect, it } from 'vitest';

import { chosen, confirmed, disagrees, flagFor, lookUp, noPin, normalize, numbersIn, outcomeOf, townIn, type LookupResult } from '@/domain/addressCheck';

const NOW = new Date('2026-12-12T12:00:00Z');
const hotel = [{ lat: 10.776, lng: 106.698 }]; // District 1, Ho Chi Minh City
const banhXeo: LookupResult = {
  address: '46A Đinh Công Tráng, Tân Định, Quận 1, Hồ Chí Minh, Vietnam',
  lat: 10.789,
  lng: 106.691,
  pin_status: 'verified',
  parts: ['46A', 'Đinh Công Tráng', 'Tân Định', 'Quận 1', 'Hồ Chí Minh', 'Vietnam', 'VN', '700000'],
};

describe('address parts', () => {
  it('normalizes accents and đ', () => {
    expect(normalize('Bến Thành, Đinh Công Tráng')).toBe('ben thanh dinh cong trang');
  });
  it('finds house numbers and postcodes that start with a digit', () => {
    expect(numbersIn('46A Dinh Cong Trang, Tan Dinh, D1')).toEqual(['46a']);
    expect(numbersIn('180-188 Lý Tự Trọng, 700000')).toEqual(['180 188', '700000']);
    expect(numbersIn('Hotel Roma, Via Nazionale')).toEqual([]);
  });
  it('takes the last part without digits as the town, only when there are several parts', () => {
    expect(townIn('46A Dinh Cong Trang, Tan Dinh, D1')).toBe('tan dinh');
    expect(townIn('Colosseum')).toBeNull();
    expect(townIn('Via Nazionale 5, 00184')).toBeNull();
  });
});

describe('flag rules (change G)', () => {
  it('accepts a matching, exact answer near the trip', () => {
    expect(flagFor('46A Dinh Cong Trang, Tan Dinh, D1', banhXeo, hotel)).toBeNull();
  });
  it('1. partial match', () => {
    expect(flagFor('46A Dinh Cong Trang', { ...banhXeo, partial: true }, hotel)).toBe('partial');
  });
  it('2. only the street or area is imprecise', () => {
    expect(flagFor('Dinh Cong Trang', { ...banhXeo, pin_status: 'approximate' }, hotel)).toBe('imprecise');
  });
  it('3. a different house number disagrees', () => {
    expect(flagFor('48 Dinh Cong Trang, Tan Dinh', banhXeo, hotel)).toBe('mismatch');
  });
  it('3. a different town disagrees', () => {
    expect(disagrees('46A Dinh Cong Trang, Hanoi', banhXeo)).toBe(true);
    expect(disagrees('46A Dinh Cong Trang, Tan Dinh', banhXeo)).toBe(false);
  });
  it('4. more than 50 km from the trip is too far', () => {
    expect(flagFor('46A Dinh Cong Trang', banhXeo, [{ lat: 21.03, lng: 105.85 }])).toBe('far');
    expect(flagFor('46A Dinh Cong Trang', banhXeo, [])).toBeNull();
  });
  it('a flagged answer keeps its pin only as approximate', () => {
    const o = outcomeOf('48 Dinh Cong Trang', banhXeo, hotel, NOW);
    expect(o).toMatchObject({ pin_status: 'approximate', lookup: { google: banhXeo.address, flag: 'mismatch' } });
    expect(outcomeOf('46A Dinh Cong Trang', banhXeo, hotel, NOW).pin_status).toBe('verified');
  });
  it('a chosen place and "Looks right" clear the flag', () => {
    expect(chosen(banhXeo, NOW)).toMatchObject({ pin_status: 'verified', lookup: { flag: null } });
    expect(confirmed({ google: 'x', flag: 'far', at: 'old' }, NOW)).toEqual({ google: 'x', flag: null, at: NOW.toISOString() });
    expect(noPin('not_found', NOW)).toMatchObject({ pin_status: 'missing', latitude: null, lookup: { google: null, flag: 'not_found' } });
  });
});

describe('lookUp', () => {
  const far: LookupResult = { ...banhXeo, lat: 10.9, lng: 106.9 };
  it('one place (or several at one spot) is the answer', async () => {
    const r = await lookUp('46A Dinh Cong Trang', hotel, async () => [banhXeo, { ...banhXeo, lat: 10.7891 }], async () => null, NOW);
    expect(r.outcome.lookup.flag).toBeNull();
    expect(r.choices).toEqual([]);
  });
  it('several different places are flagged with the choices', async () => {
    const r = await lookUp('Banh Xeo', hotel, async () => [banhXeo, far], async () => null, NOW);
    expect(r.outcome).toMatchObject({ pin_status: 'missing', lookup: { flag: 'several' } });
    expect(r.choices).toHaveLength(2);
  });
  it('falls back to the address lookup, then "not found"', async () => {
    const g = await lookUp('46A Dinh Cong Trang', hotel, async () => [], async () => banhXeo, NOW);
    expect(g.outcome.lookup.flag).toBeNull();
    const none = await lookUp('nowhere at all', hotel, async () => [], async () => null, NOW);
    expect(none.outcome.lookup.flag).toBe('not_found');
  });
  it('a failed request is "failed", not "not found"', async () => {
    const r = await lookUp('46A Dinh Cong Trang', hotel, async () => {
      throw new Error('offline');
    }, async () => null, NOW);
    expect(r.outcome.lookup.flag).toBe('failed');
  });
});

describe('place ID age (Phase 7)', () => {
  const now = new Date('2028-06-01T00:00:00Z');
  it('is stale after 12 months', async () => {
    const { placeIdStale, withPlaceId } = await import('@/domain/addressCheck');
    const l = { google: 'x', flag: null, at: '2027-05-01T00:00:00Z', place_id: 'ChIJold' };
    expect(placeIdStale(l, now)).toBe(true);
    expect(placeIdStale({ ...l, at: '2027-07-01T00:00:00Z' }, now)).toBe(false);
    expect(placeIdStale({ ...l, place_id: null }, now)).toBe(false);
    expect(placeIdStale({ ...l, at: '' }, now)).toBe(false);
    expect(placeIdStale(null, now)).toBe(false);
    expect(withPlaceId(l, 'ChIJnew', now)).toEqual({ ...l, place_id: 'ChIJnew', at: '2028-06-01T00:00:00.000Z' });
    expect(withPlaceId(l, null, now).place_id).toBeNull();
  });
});
