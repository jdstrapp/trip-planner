// Local amounts in free text get an approximate home-currency value after them (change request 67):
// "50,000 VND" → "50,000 VND (≈ CA$2.70)". Plain code: it reads only amounts it is sure of (a currency
// code or a known symbol right next to the number), uses the stored daily rates, and leaves anything
// else alone. The saved text is never changed; this is for display only.
import { convert, homeMoney, type RateBook } from './currency';

/** Symbols that name one currency for sure. A bare "$" or "¥" is left alone. */
const SYMBOLS: Record<string, string> = { '₫': 'VND', đ: 'VND', NT$: 'TWD', S$: 'SGD', '€': 'EUR', '£': 'GBP', HK$: 'HKD', A$: 'AUD', US$: 'USD', '฿': 'THB', '₩': 'KRW' };
/** Currencies written without decimals, where "50.000" means fifty thousand. */
const NO_DECIMALS = new Set(['VND', 'KRW', 'JPY', 'IDR', 'LAK', 'KHR', 'TWD', 'CLP', 'PYG', 'UGX']);

const NUM = String.raw`\d{1,3}(?:[.,\u202F ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const MULT = String.raw`(?:\s?(k|K|m|M|million|mil)\b)?`;
const RANGE = String.raw`(${NUM})${MULT}(?:\s?[–-]\s?(${NUM})${MULT})?`;
const SYM_BEFORE = String.raw`NT\$|S\$|HK\$|A\$|US\$|€|£|฿|₩`;
const SYM_AFTER = String.raw`₫|đ`;
const CODE = String.raw`[A-Z]{3}`;

/** "50,000" / "50.000" / "12.50" / "1 234" as a number, read for this currency; null when unsure. */
export function readNumber(text: string, currency: string): number | null {
  const t = text.replace(/[\u202F ]/g, ',');
  const groups = /^\d{1,3}([.,]\d{3})+$/.test(t);
  if (NO_DECIMALS.has(currency)) {
    if (groups || /^\d+$/.test(t)) return Number(t.replace(/[.,]/g, ''));
    return null;
  }
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) return Number(t.replace(/,/g, ''));
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  if (/^\d+([.,]\d{1,2})?$/.test(t)) return Number(t.replace(',', '.'));
  return null;
}

function times(m: string | undefined): number {
  if (!m) return 1;
  return /^k$/i.test(m) ? 1_000 : 1_000_000;
}

/** Rounded for "≈": under 10 to the dime, else whole units. */
function approx(v: number, home: string): string {
  const r = v < 10 ? Math.round(v * 10) / 10 : Math.round(v);
  return homeMoney(r, home);
}

type Found = { end: number; text: string };

/**
 * The text with "(≈ CA$…)" after each local amount it can read. Codes count only when the rate book
 * has them (the trip's currencies) so "ABC 12" is never taken for money. Amounts already followed by
 * a bracket are left as they are.
 */
export function withHomeAmounts(text: string, book: RateBook, home: string): string {
  if (!text) return text;
  const known = (c: string) => c !== home && (c === 'CAD' || book.has(c));
  const patterns: { re: RegExp; cur: (m: RegExpExecArray) => string | null; a: number; am: number; b: number; bm: number }[] = [
    // "VND 50,000", "NT$300", "€12.50"
    { re: new RegExp(String.raw`(?<![\w$])(${CODE}|${SYM_BEFORE})\s?${RANGE}`, 'g'), cur: (m) => SYMBOLS[m[1]] ?? m[1], a: 2, am: 3, b: 4, bm: 5 },
    // "50,000 VND", "50k₫", "100,000–200,000 VND"
    {
      re: new RegExp(String.raw`(?<![\w.,])${RANGE}\s?(${CODE}|${SYM_AFTER}|dong)(?![\w])`, 'g'),
      cur: (m) => (m[5] === 'dong' ? 'VND' : (SYMBOLS[m[5]] ?? m[5])),
      a: 1,
      am: 2,
      b: 3,
      bm: 4,
    },
  ];
  const finds: Found[] = [];
  const taken: [number, number][] = [];
  for (const p of patterns) {
    for (let m = p.re.exec(text); m; m = p.re.exec(text)) {
      const start = m.index;
      const end = start + m[0].length;
      if (taken.some(([s, e]) => start < e && end > s)) continue;
      const cur = p.cur(m);
      if (!cur || !/^[A-Z]{3}$/.test(cur) || !known(cur)) continue;
      if (/^\s*\((≈|CA\$|C\$|\$)/.test(text.slice(end))) continue;
      const a = readNumber(m[p.a], cur);
      if (a === null) continue;
      const lo = convert(book, a * times(m[p.am]), cur, home);
      if (!lo) continue;
      let shown = approx(lo.value, home);
      if (m[p.b]) {
        const b = readNumber(m[p.b], cur);
        const hi = b === null ? null : convert(book, b * times(m[p.bm] ?? m[p.am]), cur, home);
        if (!hi) continue;
        shown = `${shown}–${approx(hi.value, home).replace(/^[^\d]+/, '')}`;
      }
      taken.push([start, end]);
      finds.push({ end, text: ` (≈ ${shown})` });
    }
  }
  finds.sort((x, y) => y.end - x.end);
  let out = text;
  for (const f of finds) out = out.slice(0, f.end) + f.text + out.slice(f.end);
  return out;
}
