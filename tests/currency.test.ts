import { describe, expect, it } from 'vitest';

import {
  cadPerUnit,
  convert,
  countryCurrency,
  homeBracket,
  homeMoney,
  placeCurrency,
  type Rate,
  rateBook,
  rateText,
  ruleOfThumb,
} from '@/domain/currency';
import { addDays, cleanRequest, covered, parseBoc, parseCurrencyApi, sourceFor } from '../supabase/functions/rates/logic';

const rows: Rate[] = [
  { rate_date: '2026-12-10', currency: 'EUR', cad_per_unit: 1.5, source: 'boc' },
  { rate_date: '2026-12-11', currency: 'EUR', cad_per_unit: 1.6, source: 'boc' },
  { rate_date: '2026-12-11', currency: 'USD', cad_per_unit: 1.4, source: 'boc' },
  { rate_date: '2026-12-11', currency: 'VND', cad_per_unit: 0.0000549, source: 'currency-api' },
];
const book = rateBook(rows);

describe('place currency', () => {
  it('comes from the country, by name or code', () => {
    expect(countryCurrency('Vietnam')).toBe('VND');
    expect(countryCurrency('Italy')).toBe('EUR');
    expect(countryCurrency('GB')).toBe('GBP');
    expect(countryCurrency('Nowhere')).toBeNull();
    expect(countryCurrency(null)).toBeNull();
  });
  it("prefers the guide's choice", () => {
    expect(placeCurrency({ country: 'Vietnam' }, { currency_code: 'USD' })).toBe('USD');
    expect(placeCurrency({ country: 'Vietnam' }, { currency_code: null })).toBe('VND');
  });
});

describe('rates', () => {
  it('uses the latest rate on or before the date (weekends have none)', () => {
    expect(cadPerUnit(book, 'EUR', '2026-12-13')?.value).toBe(1.6);
    expect(cadPerUnit(book, 'EUR', '2026-12-10')?.value).toBe(1.5);
    expect(cadPerUnit(book, 'EUR', '2026-12-10')?.used).toEqual({ date: '2026-12-10', source: 'boc' });
  });
  it('falls back to the earliest rate for a date before any stored', () => {
    expect(cadPerUnit(book, 'EUR', '2026-01-01')?.value).toBe(1.5);
  });
  it('uses the latest rate when no date is given; CAD is 1; unknown is null', () => {
    expect(cadPerUnit(book, 'EUR')?.value).toBe(1.6);
    expect(cadPerUnit(book, 'CAD')?.value).toBe(1);
    expect(cadPerUnit(book, 'GBP')).toBeNull();
  });
  it('converts through CAD and reports the foreign rate used', () => {
    expect(convert(book, 100, 'EUR', 'CAD')?.value).toBeCloseTo(160);
    expect(convert(book, 100, 'EUR', 'USD')?.value).toBeCloseTo(114.2857, 3);
    expect(convert(book, 140, 'CAD', 'USD')?.value).toBeCloseTo(100);
    expect(convert(book, 140, 'CAD', 'USD')?.used.source).toBe('boc');
    expect(convert(book, 5, 'GBP', 'CAD')).toBeNull();
  });
});

describe('home-currency brackets (J)', () => {
  it('shows the CAD amount after a foreign price', () => {
    expect(homeBracket(book, 240, 'EUR', 'CAD')).toBe(' (CA$384)');
    expect(homeBracket(book, '2400000', 'VND', 'CAD')).toBe(' (CA$132)');
    expect(homeBracket(book, 10, 'EUR', 'CAD')).toBe(' (CA$16)');
  });
  it('shows nothing for the home currency, no currency or a missing rate', () => {
    expect(homeBracket(book, 240, 'CAD', 'CAD')).toBe('');
    expect(homeBracket(book, 240, null, 'CAD')).toBe('');
    expect(homeBracket(book, 240, 'GBP', 'CAD')).toBe('');
    expect(homeBracket(book, null, 'EUR', 'CAD')).toBe('');
  });
  it('formats the home currency', () => {
    expect(homeMoney(1234.5, 'CAD')).toBe('CA$1,235');
    expect(homeMoney(5.494, 'CAD')).toBe('CA$5.49');
    expect(homeMoney(12, 'CAD')).toBe('CA$12');
  });
});

describe('rule of thumb', () => {
  it('picks a round local amount worth a few dollars', () => {
    expect(ruleOfThumb(book, 'VND', 'CAD')?.line).toBe('100,000 VND ≈ CA$5.49 · CA$10 ≈ 182,000 VND');
    expect(ruleOfThumb(book, 'EUR', 'CAD')?.line).toBe('10 EUR ≈ CA$16 · CA$10 ≈ 6.25 EUR');
    expect(ruleOfThumb(book, 'VND', 'CAD')?.used).toEqual({ date: '2026-12-11', source: 'currency-api' });
  });
  it('is not shown for the home currency or without a rate', () => {
    expect(ruleOfThumb(book, 'CAD', 'CAD')).toBeNull();
    expect(ruleOfThumb(book, 'GBP', 'CAD')).toBeNull();
  });
});

describe('rates function logic', () => {
  it('reads Bank of Canada observations', () => {
    const r = parseBoc({ observations: [{ d: '2026-12-10', FXEURCAD: { v: '1.5526' }, FXUSDCAD: { v: '' } }] });
    expect(r).toEqual([{ rate_date: '2026-12-10', currency: 'EUR', cad_per_unit: 1.5526, source: 'boc' }]);
    expect(parseBoc(null)).toEqual([]);
  });
  it('reads currency-api and leaves Bank currencies to the Bank', () => {
    const r = parseCurrencyApi({ date: '2026-12-10', cad: { vnd: 18217.55, eur: 0.64 } }, ['VND', 'EUR', 'CAD'], '2026-12-10');
    expect(r).toHaveLength(1);
    expect(r[0].currency).toBe('VND');
    expect(r[0].cad_per_unit).toBeCloseTo(1 / 18217.55, 12);
    expect(sourceFor('VND')).toBe('currency-api');
    expect(sourceFor('EUR')).toBe('boc');
  });
  it('cleans what the app asks for', () => {
    expect(cleanRequest({ currencies: ['vnd', 'CAD', 'xx', 'EUR', 'VND'], dates: ['2026-12-01T10:00:00Z', '2099-01-01', 'bad'] }, '2026-12-14'))
      .toEqual({ currencies: ['VND', 'EUR'], dates: ['2026-12-01'] });
    expect(cleanRequest(null, '2026-12-14')).toEqual({ currencies: [], dates: [] });
  });
  it('treats a rate in the week before a date as covering it', () => {
    const have = [{ currency: 'EUR', rate_date: '2026-12-11' }];
    expect(covered(have, 'EUR', '2026-12-13')).toBe(true);
    expect(covered(have, 'EUR', '2026-12-19')).toBe(false);
    expect(covered(have, 'EUR', '2026-12-10')).toBe(false);
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('rate text', () => {
  it('reads as a person says it', () => {
    expect(rateText(book, 'EUR', 'CAD')?.text).toBe('1 EUR = CA$1.6');
    expect(rateText(book, 'VND', 'CAD')?.text).toBe('100,000 VND = CA$5.49');
    expect(rateText(book, 'USD', 'CAD', '2026-12-11')?.used).toEqual({ date: '2026-12-11', source: 'boc' });
    expect(rateText(book, 'CAD', 'CAD')).toBeNull();
  });
});
