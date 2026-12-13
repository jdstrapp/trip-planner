import { describe, expect, it } from 'vitest';

import type { Entry } from '../src/data/models';
import { judge, keepPin, needsAutoLookup, needsPin, pinQuery } from '../src/features/maps/findAll';

const e = (p: Partial<Entry>) => ({ title: 'Bún chả Hương Liên', address: null, local_address: null, archived_at: null, transport: null, breakfast_of: null, pin_status: 'missing', ...p }) as Entry;
const hanoi = { lat: 21.03, lng: 105.85 };
const at = (lat: number, lng: number, pin_status = 'verified') => ({ lat, lng, pin_status });

describe('find all on the map', () => {
  it('picks the entries that still need a pin', () => {
    expect(needsPin(e({}))).toBe(true);
    expect(needsPin(e({ pin_status: 'approximate' }))).toBe(true);
    expect(needsPin(e({ pin_status: 'verified' }))).toBe(false);
    expect(needsPin(e({ archived_at: '2027-01-01' }))).toBe(false);
    expect(needsPin(e({ transport: {} as Entry['transport'] }))).toBe(false);
  });

  it('searches the address, else the name in its place', () => {
    expect(pinQuery(e({ address: ' 24 Lê Văn Hưu ' }), 'Hanoi')).toEqual({ query: '24 Lê Văn Hưu', byName: false });
    expect(pinQuery(e({ local_address: 'số 24' }), null)).toEqual({ query: 'số 24', byName: false });
    expect(pinQuery(e({}), 'Hanoi')).toEqual({ query: 'Bún chả Hương Liên, Hanoi', byName: true });
    expect(pinQuery(e({}), null)).toBeNull();
  });

  it('pins one clear answer, asks when there are several, trusts names only nearby', () => {
    expect(judge([at(21.02, 105.85)], false, hanoi).kind).toBe('one');
    expect(judge([at(21.02, 105.85), at(21.05, 105.8)], false, hanoi).kind).toBe('choose');
    expect(judge([], false, hanoi).kind).toBe('none');
    // By name: a match in another country, or only a town, does not count.
    expect(judge([at(10.77, 106.7)], true, hanoi).kind).toBe('none');
    expect(judge([at(21.03, 105.85, 'approximate')], true, hanoi).kind).toBe('none');
    expect(judge([at(21.02, 105.85), at(10.77, 106.7)], true, hanoi).kind).toBe('one');
  });
});

describe('automatic lookup of addresses never checked with Google', () => {
  const lookup = { google: 'x', flag: null, at: '2030-01-01T00:00:00Z' };

  it('looks up every live address without a lookup, pinned or not', () => {
    expect(needsAutoLookup(e({ address: '24 Lê Văn Hưu' }))).toBe(true);
    expect(needsAutoLookup(e({ address: '24 Lê Văn Hưu', pin_status: 'verified', latitude: 21, longitude: 105 }))).toBe(true);
    expect(needsAutoLookup(e({ address: '24 Lê Văn Hưu', address_lookup: lookup }))).toBe(false);
    expect(needsAutoLookup(e({ address: '  ' }))).toBe(false);
    expect(needsAutoLookup(e({ address: '24 Lê Văn Hưu', archived_at: '2027-01-01' }))).toBe(false);
    expect(needsAutoLookup(e({ address: 'Airport', transport: {} as Entry['transport'] }))).toBe(false);
  });

  it('keeps an exact pin, and any pin when the lookup found none', () => {
    const found = { latitude: 21.5, longitude: 105.5, pin_status: 'verified' as const };
    const none = { latitude: null, longitude: null, pin_status: 'missing' as const };
    expect(keepPin({ latitude: 21, longitude: 105, pin_status: 'verified' }, found)).toEqual({ latitude: 21, longitude: 105, pin_status: 'verified' });
    expect(keepPin({ latitude: 21, longitude: 105, pin_status: 'approximate' }, none)).toEqual({ latitude: 21, longitude: 105, pin_status: 'approximate' });
    expect(keepPin({ latitude: 21, longitude: 105, pin_status: 'approximate' }, found)).toEqual(found);
    expect(keepPin({ latitude: null, longitude: null, pin_status: 'missing' }, found)).toEqual(found);
  });
});
