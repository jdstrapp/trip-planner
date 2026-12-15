// Currencies and conversion (V1.3, change set I and J). Ordinary deterministic code: a place's
// currency comes from its guide (the owner's choice) or its country; a conversion uses the stored
// daily rate on or just before the date asked. Nothing here is guessed by AI.
import type { Place, PlaceGuide } from '@/data/models';
import { countryCode } from '@/domain/zones';

/** ISO country code to its everyday currency. */
const BY_COUNTRY: Record<string, string> = Object.fromEntries(
  `AD:EUR AE:AED AF:AFN AG:XCD AL:ALL AM:AMD AO:AOA AR:ARS AT:EUR AU:AUD AW:AWG AZ:AZN BA:BAM BB:BBD
  BD:BDT BE:EUR BF:XOF BG:BGN BH:BHD BI:BIF BJ:XOF BM:BMD BN:BND BO:BOB BR:BRL BS:BSD BT:BTN BW:BWP
  BY:BYN BZ:BZD CA:CAD CD:CDF CF:XAF CG:XAF CH:CHF CI:XOF CK:NZD CL:CLP CM:XAF CN:CNY CO:COP CR:CRC
  CU:CUP CV:CVE CW:ANG CY:EUR CZ:CZK DE:EUR DJ:DJF DK:DKK DM:XCD DO:DOP DZ:DZD EC:USD EE:EUR EG:EGP
  ER:ERN ES:EUR ET:ETB FI:EUR FJ:FJD FM:USD FO:DKK FR:EUR GA:XAF GB:GBP GD:XCD GE:GEL GF:EUR GG:GBP
  GH:GHS GI:GIP GL:DKK GM:GMD GN:GNF GP:EUR GQ:XAF GR:EUR GT:GTQ GU:USD GW:XOF GY:GYD HK:HKD HN:HNL
  HR:EUR HT:HTG HU:HUF ID:IDR IE:EUR IL:ILS IM:GBP IN:INR IQ:IQD IR:IRR IS:ISK IT:EUR JE:GBP JM:JMD
  JO:JOD JP:JPY KE:KES KG:KGS KH:KHR KI:AUD KM:KMF KN:XCD KP:KPW KR:KRW KW:KWD KY:KYD KZ:KZT LA:LAK
  LB:LBP LC:XCD LI:CHF LK:LKR LR:LRD LS:LSL LT:EUR LU:EUR LV:EUR LY:LYD MA:MAD MC:EUR MD:MDL ME:EUR
  MF:EUR MG:MGA MH:USD MK:MKD ML:XOF MM:MMK MN:MNT MO:MOP MQ:EUR MR:MRU MT:EUR MU:MUR MV:MVR MW:MWK
  MX:MXN MY:MYR MZ:MZN NA:NAD NC:XPF NE:XOF NG:NGN NI:NIO NL:EUR NO:NOK NP:NPR NR:AUD NZ:NZD OM:OMR
  PA:PAB PE:PEN PF:XPF PG:PGK PH:PHP PK:PKR PL:PLN PR:USD PS:ILS PT:EUR PW:USD PY:PYG QA:QAR RE:EUR
  RO:RON RS:RSD RU:RUB RW:RWF SA:SAR SB:SBD SC:SCR SD:SDG SE:SEK SG:SGD SI:EUR SK:EUR SL:SLE SM:EUR
  SN:XOF SO:SOS SR:SRD SS:SSP ST:STN SV:USD SX:ANG SY:SYP SZ:SZL TC:USD TD:XAF TG:XOF TH:THB TJ:TJS
  TL:USD TM:TMT TN:TND TO:TOP TR:TRY TT:TTD TV:AUD TW:TWD TZ:TZS UA:UAH UG:UGX US:USD UY:UYU UZ:UZS
  VA:EUR VC:XCD VE:VES VG:USD VI:USD VN:VND VU:VUV WS:WST XK:EUR YE:YER YT:EUR ZA:ZAR ZM:ZMW ZW:ZWG`
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p.split(':') as [string, string]),
);

/** The everyday currency of a country (name or code), or null when unknown. */
export function countryCurrency(country: string | null | undefined): string | null {
  const code = countryCode(country);
  return code ? BY_COUNTRY[code] ?? null : null;
}

/** A place's local currency: the guide's choice, else its country's. */
export function placeCurrency(place: Pick<Place, 'country'>, guide?: Pick<PlaceGuide, 'currency_code'> | null): string | null {
  return guide?.currency_code || countryCurrency(place.country);
}

export type RateSource = 'boc' | 'currency-api';
export type Rate = { rate_date: string; currency: string; cad_per_unit: number; source: RateSource };
/** The rate used for a conversion: date and source are shown beside the amount. */
export type UsedRate = { date: string; source: RateSource | 'home' };

export const SOURCE_LABEL: Record<UsedRate['source'], string> = {
  boc: 'Bank of Canada',
  'currency-api': 'currency-api',
  home: 'no conversion',
};

/** Stored rates indexed by currency, newest first. */
export type RateBook = Map<string, Rate[]>;

export function rateBook(rows: Rate[]): RateBook {
  const book: RateBook = new Map();
  for (const r of rows) {
    const list = book.get(r.currency) ?? [];
    list.push({ ...r, cad_per_unit: Number(r.cad_per_unit) });
    book.set(r.currency, list);
  }
  for (const list of book.values()) list.sort((a, b) => (a.rate_date < b.rate_date ? 1 : -1));
  return book;
}

/**
 * CAD per unit on a date (YYYY-MM-DD): the latest rate on or before it (weekends and holidays
 * have none), else the earliest after it. No date: the latest rate. CAD is 1.
 */
export function cadPerUnit(book: RateBook, currency: string, date?: string | null): { value: number; used: UsedRate } | null {
  if (currency === 'CAD') return { value: 1, used: { date: date ?? '', source: 'home' } };
  const list = book.get(currency);
  if (!list?.length) return null;
  const r = date ? list.find((x) => x.rate_date <= date) ?? list[list.length - 1] : list[0];
  return { value: r.cad_per_unit, used: { date: r.rate_date, source: r.source } };
}

/** An amount in another currency on a date, through CAD. Null when a rate is missing. */
export function convert(
  book: RateBook,
  amount: number,
  from: string,
  to: string,
  date?: string | null,
): { value: number; used: UsedRate } | null {
  if (from === to) return { value: amount, used: { date: date ?? '', source: 'home' } };
  const a = cadPerUnit(book, from, date);
  const b = cadPerUnit(book, to, date);
  if (!a || !b) return null;
  // The non-CAD side's rate is the one worth showing.
  const used = a.used.source === 'home' ? b.used : a.used;
  return { value: (amount * a.value) / b.value, used };
}

/** Money in the home currency for brackets: whole units from 100 or when whole, else cents. */
export function homeMoney(value: number, home: string): string {
  const digits = Math.abs(value) >= 100 || Math.abs(value - Math.round(value)) < 0.005 ? 0 : 2;
  try {
    return new Intl.NumberFormat('en-CA', { style: 'currency', currency: home, currencyDisplay: 'symbol', minimumFractionDigits: digits, maximumFractionDigits: digits })
      .format(value)
      .replace(/^\$/, home === 'CAD' ? 'CA$' : '$');
  } catch {
    return `${value.toFixed(digits)} ${home}`;
  }
}

/** " (CA$356)" after a price in another currency; '' for the home currency or a missing rate. */
export function homeBracket(book: RateBook, amount: number | string | null | undefined, currency: string | null | undefined, home: string, date?: string | null): string {
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (n == null || !Number.isFinite(n) || !currency || currency === home) return '';
  const c = convert(book, n, currency, home, date);
  return c ? ` (${homeMoney(c.value, home)})` : '';
}


function plain(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 });
}

/**
 * A rule of thumb for the Guide, worked out from today's rate: e.g. for VND
 * { line: "100,000 VND ≈ CA$5.49 · CA$10 ≈ 182,000 VND", used }.
 */
export function ruleOfThumb(book: RateBook, currency: string, home: string): { line: string; used: UsedRate } | null {
  if (!currency || currency === home) return null;
  const one = convert(book, 1, currency, home);
  if (!one || one.value <= 0) return null;
  // The power of ten worth at least about 5 home units (100,000 VND, 1,000 JPY, 10 EUR).
  const local = 10 ** Math.max(0, Math.ceil(Math.log10(5 / one.value)));
  const back = convert(book, 10, home, currency);
  if (!back) return null;
  const backRounded = Number(back.value.toPrecision(3));
  return {
    line: `${plain(local)} ${currency} ≈ ${homeMoney(local * one.value, home)} · ${homeMoney(10, home)} ≈ ${plain(backRounded)} ${currency}`,
    used: one.used,
  };
}

/** The rate as a person reads it: "1 EUR = CA$1.55", "100,000 VND = CA$5.49". Null without a rate. */
export function rateText(book: RateBook, currency: string, home: string, date?: string | null): { text: string; used: UsedRate } | null {
  if (!currency || currency === home) return null;
  const one = convert(book, 1, currency, home, date);
  if (!one || one.value <= 0) return null;
  const unit = 10 ** Math.max(0, Math.ceil(Math.log10(1 / one.value)));
  const v = unit * one.value;
  const shown = v >= 100 ? homeMoney(v, home) : `${homeMoney(0, home).replace(/[\d.,\s]+$/, '')}${Number(v.toPrecision(3)).toString()}`;
  return { text: `${plain(unit)} ${currency} = ${shown}`, used: one.used };
}
