import { describe, expect, it } from 'vitest';

import type { Entry } from '../src/data/models';
import { judge, needsPin, pinQuery } from '../src/features/maps/findAll';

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
