import { describe, expect, it } from 'vitest';

import { readNumber, withHomeAmounts } from '../src/domain/amounts';
import { rateBook } from '../src/domain/currency';

const book = rateBook([
  { rate_date: '2026-12-18', currency: 'VND', cad_per_unit: 0.0000549, source: 'currency-api' },
  { rate_date: '2026-12-18', currency: 'TWD', cad_per_unit: 0.0433, source: 'boc' },
  { rate_date: '2026-12-18', currency: 'SGD', cad_per_unit: 1.05, source: 'boc' },
]);
const w = (s: string) => withHomeAmounts(s, book, 'CAD');

describe('local amounts with an approximate CAD value (change request 67)', () => {
  it('reads numbers the local way', () => {
    expect(readNumber('50.000', 'VND')).toBe(50000);
    expect(readNumber('50,000', 'VND')).toBe(50000);
    expect(readNumber('12.50', 'SGD')).toBe(12.5);
    expect(readNumber('1,234.5', 'SGD')).toBe(1234.5);
    expect(readNumber('12.5', 'VND')).toBeNull();
  });
  it('adds CAD after codes and symbols, before or after the number', () => {
    expect(w('Pho is 50,000 VND a bowl')).toBe('Pho is 50,000 VND (≈ CA$2.70) a bowl');
    expect(w('Entry VND 120,000.')).toBe('Entry VND 120,000 (≈ CA$6.60).');
    expect(w('About 50.000đ')).toBe('About 50.000đ (≈ CA$2.70)');
    expect(w('Coffee 45k₫')).toBe('Coffee 45k₫ (≈ CA$2.50)');
    expect(w('Taxi NT$300 to the hotel')).toBe('Taxi NT$300 (≈ CA$13) to the hotel');
    expect(w('TWD 300')).toBe('TWD 300 (≈ CA$13)');
    expect(w('Ticket S$12.50')).toBe('Ticket S$12.50 (≈ CA$13)');
    expect(w('Fare 30,000 dong')).toBe('Fare 30,000 dong (≈ CA$1.60)');
  });
  it('handles ranges', () => {
    expect(w('Rooms 1,000,000–2,000,000 VND a night')).toBe('Rooms 1,000,000–2,000,000 VND (≈ CA$55–110) a night');
  });
  it('leaves alone what it cannot read for sure', () => {
    expect(w('Gate B12 opens at 10:30')).toBe('Gate B12 opens at 10:30');
    expect(w('Tip $5')).toBe('Tip $5');
    expect(w('Costs 20 EUR')).toBe('Costs 20 EUR'); // no rate in the book
    expect(w('Room 300 ABC')).toBe('Room 300 ABC');
    expect(w('50,000 VND (≈ CA$2.70)')).toBe('50,000 VND (≈ CA$2.70)');
    expect(w('Paid 120 CAD')).toBe('Paid 120 CAD');
  });
});
