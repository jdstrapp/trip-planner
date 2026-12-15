// Exchange rates (V1.3, change set I). Pure helpers for the rates function; tested in
// tests/rates.test.ts. Rates are stored as CAD per one unit of the currency.
//
// Sources (owner decision Dec 14, 2026):
//  * Bank of Canada Valet, group FX_RATES_DAILY, for the currencies the Bank publishes;
//  * the free, no-key currency-api (fawazahmed0) for every other currency (VND, KHR, LAK ...).

import { BOC_CURRENCIES } from '../../../src/domain/bocCurrencies.ts';

export const BOC_GROUP_URL = 'https://www.bankofcanada.ca/valet/observations/group/FX_RATES_DAILY/json';

export { BOC_CURRENCIES };

export type Source = 'boc' | 'currency-api';
export type RateRow = { rate_date: string; currency: string; cad_per_unit: number; source: Source };

export const CODE_RE = /^[A-Z]{3}$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const sourceFor = (currency: string): Source => (BOC_CURRENCIES.includes(currency) ? 'boc' : 'currency-api');

/** YYYY-MM-DD plus n days (n may be negative). */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Valet group observations to rows. Missing or non-positive values are skipped. */
export function parseBoc(body: unknown): RateRow[] {
  const obs = (body as { observations?: Record<string, unknown>[] } | null)?.observations;
  if (!Array.isArray(obs)) return [];
  const rows: RateRow[] = [];
  for (const o of obs) {
    const date = o.d;
    if (typeof date !== 'string' || !DATE_RE.test(date)) continue;
    for (const [key, val] of Object.entries(o)) {
      const m = /^FX([A-Z]{3})CAD$/.exec(key);
      const v = Number((val as { v?: string } | null)?.v);
      if (m && Number.isFinite(v) && v > 0) rows.push({ rate_date: date, currency: m[1], cad_per_unit: v, source: 'boc' });
    }
  }
  return rows;
}

/**
 * currency-api's cad.json ("1 CAD = n units") to rows for the wanted currencies, dated as asked.
 * Currencies the Bank publishes are skipped: the Bank is the source for those.
 */
export function parseCurrencyApi(body: unknown, wanted: string[], date: string): RateRow[] {
  const table = (body as { cad?: Record<string, unknown> } | null)?.cad;
  if (!table || typeof table !== 'object') return [];
  const rows: RateRow[] = [];
  for (const c of wanted) {
    if (c === 'CAD' || sourceFor(c) === 'boc') continue;
    const perCad = Number(table[c.toLowerCase()]);
    if (Number.isFinite(perCad) && perCad > 0) {
      rows.push({ rate_date: date, currency: c, cad_per_unit: Number((1 / perCad).toPrecision(10)), source: 'currency-api' });
    }
  }
  return rows;
}

/** currency-api addresses for a date ('latest' for today), main and fallback. */
export function currencyApiUrls(date: string | 'latest'): string[] {
  return [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${date}/v1/currencies/cad.json`,
    `https://${date}.currency-api.pages.dev/v1/currencies/cad.json`,
  ];
}

/** A request from the app: the currencies and dates it needs. Bad or excess input is dropped. */
export function cleanRequest(body: unknown, today: string): { currencies: string[]; dates: string[] } {
  const b = (body ?? {}) as { currencies?: unknown; dates?: unknown };
  const currencies = [...new Set((Array.isArray(b.currencies) ? b.currencies : [])
    .map((c) => String(c).trim().toUpperCase())
    .filter((c) => CODE_RE.test(c) && c !== 'CAD'))].slice(0, 20);
  const dates = [...new Set((Array.isArray(b.dates) ? b.dates : [])
    .map((d) => String(d).slice(0, 10))
    .filter((d) => DATE_RE.test(d) && d >= '2017-01-01' && d <= today))].sort().slice(-60);
  return { currencies, dates };
}

/** True when a stored rate for this currency falls in the 7 days up to the date (weekends, holidays). */
export function covered(have: { currency: string; rate_date: string }[], currency: string, date: string): boolean {
  const from = addDays(date, -7);
  return have.some((r) => r.currency === currency && r.rate_date <= date && r.rate_date >= from);
}
