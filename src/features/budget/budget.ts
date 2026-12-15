// The Budget (V1.3, change set I). Ordinary deterministic arithmetic: every figure comes from the
// entries, their payments and the stored daily rates. Nothing here is guessed by AI.
//
//  * Spent: paid payments, at the rate on the day paid (or what the card charged, when entered).
//  * Planned: the booked or quoted total, less what is paid, at today's rate. With no total, the
//    unpaid payments.
//  * Estimated, per place: rooms × nights (less a tour's nights) × room rate + tables × 2 meals × nights × meal rate,
//    less what is spent and planned on stays and meals there; never below zero.
//  * Total = Spent + Planned + Estimated. Nothing is counted twice: each entry is in one place and
//    one group, Planned leaves out what is paid, Estimated what is spent or planned.
import type { Entry, Place, PlaceGuide, TripDay } from '@/data/models';
import { convert, placeCurrency, type RateBook } from '@/domain/currency';
import { isPlanned } from '@/domain/alerts';
import { utcToLocal } from '@/domain/time';
import type { EntryDraft } from '@/features/entries/draft';

export type GroupKey = 'transport' | 'stay' | 'meals' | 'tours' | 'other';

export const GROUPS: { key: GroupKey; label: string }[] = [
  { key: 'transport', label: 'Transport' },
  { key: 'stay', label: 'Accommodation' },
  { key: 'meals', label: 'Meals' },
  { key: 'tours', label: 'Tours' },
  { key: 'other', label: 'Other' },
];

export type Sums = { spent: number; planned: number; estimated: number; total: number };

export type BudgetRow = Sums & {
  entry: Entry;
  /** The first date of the entry, for the order within a group. */
  date: string | null;
  /** Spent and Planned can be typed into (at most one payment); else the details panel opens. */
  editable: boolean;
  /** An amount here has no rate yet, so it is left out. */
  missingRate: boolean;
};

export type BudgetGroup = Sums & { key: GroupKey; label: string; rows: BudgetRow[] };

export type PlaceEstimate = {
  /** Local currency of the rates (the place's), or null when unknown. */
  currency: string | null;
  room_rate: number | null;
  meal_rate: number | null;
  rooms: number;
  tables: number;
  nights: number;
  /** Nights a tour covers here: no room cost (owner, Dec 14, 2026). */
  tourNights: number;
  /** rooms × nights × room rate + tables × 2 × nights × meal rate, in the home currency. */
  gross: number;
  /** What is spent and planned on stays and meals at the place. */
  covered: number;
  /** Claude's suggestions not yet checked (amber). */
  ai: { room_rate: boolean; meal_rate: boolean };
  missingRate: boolean;
};

export type BudgetPlace = Sums & { place: Place | null; groups: BudgetGroup[]; estimate: PlaceEstimate | null };

export type Budget = Sums & { home: string; places: BudgetPlace[]; missingRates: number };

const zero = (): Sums => ({ spent: 0, planned: 0, estimated: 0, total: 0 });
const add = (a: Sums, b: Sums) => {
  a.spent += b.spent;
  a.planned += b.planned;
  a.estimated += b.estimated;
  a.total += b.total;
};

/** Which group an entry counts in. */
export function groupOf(e: Pick<Entry, 'type' | 'breakfast_of'>): GroupKey {
  if (e.breakfast_of) return 'meals';
  switch (e.type) {
    case 'Getting around':
      return 'transport';
    case 'Stay':
      return 'stay';
    case 'Restaurants':
      return 'meals';
    case 'Tours and tickets':
    case 'Activities':
      return 'tours';
    default:
      return 'other';
  }
}

/** The entry's first local date. */
function firstDate(e: Entry, days: TripDay[]): string | null {
  const t = e.transport;
  if (t?.departure_at && t.departure_time_zone) return utcToLocal(t.departure_at, t.departure_time_zone).date;
  if (e.start_at && e.start_time_zone) return utcToLocal(e.start_at, e.start_time_zone).date;
  return e.stay?.check_in_day ?? (e.day_id ? days.find((d) => d.id === e.day_id)?.date ?? null : null);
}

/** Travel belongs to the place it arrives at; everything else to its own place. */
export function placeIdOf(e: Entry, days: TripDay[]): string | null {
  const t = e.transport;
  if (t) {
    const at = t.arrival_at && t.arrival_time_zone ? utcToLocal(t.arrival_at, t.arrival_time_zone).date : null;
    const day = at ? days.find((d) => d.date === at) : undefined;
    if (day?.place_id) return day.place_id;
  }
  return e.place_id;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** An entry's Spent and Planned in the home currency. */
export function entryAmounts(e: Entry, book: RateBook, home: string): { spent: number; planned: number; missingRate: boolean } {
  let missing = false;
  const toHome = (amount: number, cur: string | null, date: string | null) => {
    const c = convert(book, amount, cur || home, home, date);
    if (!c) missing = true;
    return c?.value ?? 0;
  };
  const paid = e.payments.filter((p) => p.paid_at && p.amount != null);
  const spent = paid.reduce((s, p) => s + (p.home_amount != null ? Number(p.home_amount) : toHome(Number(p.amount), p.currency, p.paid_at!.slice(0, 10))), 0);

  let planned = 0;
  const b = e.booking;
  if (b?.total != null) {
    const cur = b.currency || home;
    // What is paid, in the booking's currency at today's rate (a payment in another currency).
    let paidLocal = 0;
    for (const p of paid) {
      const pc = p.currency || cur;
      const c = pc === cur ? { value: Number(p.amount) } : convert(book, Number(p.amount), pc, cur);
      if (!c) missing = true;
      paidLocal += c?.value ?? 0;
    }
    const left = Math.max(0, Number(b.total) - paidLocal);
    planned = left ? toHome(left, cur, null) : 0;
  } else {
    planned = e.payments.filter((p) => !p.paid_at && p.amount != null).reduce((s, p) => s + toHome(Number(p.amount), p.currency, null), 0);
  }
  return { spent: round2(spent), planned: round2(planned), missingRate: missing };
}

function estimateFor(place: Place, guide: PlaceGuide | undefined, groups: BudgetGroup[], book: RateBook, home: string): PlaceEstimate {
  const currency = placeCurrency(place, guide);
  const room_rate = guide?.room_rate != null ? Number(guide.room_rate) : null;
  const meal_rate = guide?.meal_rate != null ? Number(guide.meal_rate) : null;
  const rooms = guide?.rooms ?? 1;
  const tables = guide?.tables ?? 1;
  const nights = place.night_count;
  // A tour's included nights cost nothing more: they are in the tour's price (owner, Dec 14, 2026).
  const tourNights = Math.min(
    nights,
    groups.find((g) => g.key === 'stay')!.rows.filter((r) => r.entry.parent_entry_id).reduce((s, r) => s + (r.entry.stay?.nights ?? 0), 0),
  );
  const local = (room_rate ?? 0) * rooms * (nights - tourNights) + (meal_rate ?? 0) * tables * 2 * nights;
  const c = local ? convert(book, local, currency ?? home, home) : { value: 0 };
  const covered = groups.filter((g) => g.key === 'stay' || g.key === 'meals').reduce((s, g) => s + g.spent + g.planned, 0);
  const ai = guide?.ai_fields ?? {};
  return {
    currency,
    room_rate,
    meal_rate,
    rooms,
    tables,
    nights,
    tourNights,
    gross: round2(c?.value ?? 0),
    covered: round2(covered),
    ai: { room_rate: !!ai.room_rate, meal_rate: !!ai.meal_rate },
    missingRate: !c,
  };
}

/** The whole Budget: places in trip order (entries with no place last), groups, rows, totals. */
export function buildBudget(places: Place[], days: TripDay[], entries: Entry[], guides: PlaceGuide[], book: RateBook, home: string): Budget {
  const byKey = new Map(guides.map((g) => [g.place_key, g]));
  const rowsByPlace = new Map<string | null, BudgetRow[]>();
  for (const e of entries) {
    if (!isPlanned(e)) continue;
    const a = entryAmounts(e, book, home);
    const row: BudgetRow = {
      entry: e,
      date: firstDate(e, days),
      spent: a.spent,
      planned: a.planned,
      estimated: 0,
      total: round2(a.spent + a.planned),
      editable: e.payments.length <= 1,
      missingRate: a.missingRate,
    };
    const pid = placeIdOf(e, days);
    const key = pid && places.some((p) => p.id === pid) ? pid : null;
    rowsByPlace.set(key, [...(rowsByPlace.get(key) ?? []), row]);
  }

  const order = [...places].sort((a, b) => a.sort_order - b.sort_order);
  const out: BudgetPlace[] = [];
  const total = zero();
  let missingRates = 0;
  for (const place of [...order, null]) {
    const rows = rowsByPlace.get(place?.id ?? null) ?? [];
    if (!place && !rows.length) continue;
    const groups: BudgetGroup[] = GROUPS.map((g) => {
      const list = rows
        .filter((r) => groupOf(r.entry) === g.key)
        .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.entry.title.localeCompare(b.entry.title));
      const s = zero();
      list.forEach((r) => add(s, r));
      return { ...g, ...s, rows: list };
    });
    const sums = zero();
    groups.forEach((g) => add(sums, g));
    missingRates += rows.filter((r) => r.missingRate).length;
    let estimate: PlaceEstimate | null = null;
    if (place) {
      estimate = estimateFor(place, byKey.get(place.place_key), groups, book, home);
      if (estimate.missingRate) missingRates += 1;
      const est = round2(Math.max(0, estimate.gross - estimate.covered));
      sums.estimated += est;
      sums.total += est;
    }
    out.push({ place, groups, estimate, ...sums });
    add(total, sums);
  }
  return { home, places: out, missingRates, ...total };
}

/** The Estimated figure for a place (also in its totals). */
export const placeEstimated = (p: BudgetPlace) => (p.estimate ? round2(Math.max(0, p.estimate.gross - p.estimate.covered)) : 0);

// -------------------------------------------------------------------------------------------
// Editing in the sheet: a typed Spent or Planned (in the home currency) becomes a change to the
// entry, through its usual draft, so the app's checks apply.

const money = (n: number) => (Math.abs(n) >= 1000 ? String(Math.round(n)) : String(round2(n)));

/**
 * Spent typed in: the one payment is paid (a foreign one records what the card charged); with
 * no payment, a paid payment in the home currency is added. Empty or 0 marks it unpaid.
 */
export function withSpent(d: EntryDraft, value: number | null, home: string): EntryDraft {
  if (d.payments.length > 1) return d;
  const p = d.payments[0];
  if (!p) {
    if (!value) return d;
    return { ...d, payments: [{ label: 'Paid', amount: money(value), currency: home, due_date: '', paid: true, paid_at: null, home_amount: '' }] };
  }
  const cur = (p.currency || home).toUpperCase();
  if (!value) return { ...d, payments: [{ ...p, paid: false, paid_at: null, home_amount: '' }] };
  if (cur === home) return { ...d, payments: [{ ...p, amount: money(value), currency: cur, paid: true }] };
  return { ...d, payments: [{ ...p, paid: true, home_amount: money(value) }] };
}

/**
 * Planned typed in (what is still to pay, home currency): the booking total becomes that plus
 * what is paid, in the booking's currency (converted at today's rate when foreign). Null when a
 * rate is missing.
 */
export function withPlanned(d: EntryDraft, value: number | null, book: RateBook, home: string): EntryDraft | null {
  const cur = (d.booking?.currency || home).toUpperCase();
  const left = value ? convert(book, value, home, cur) : { value: 0 };
  if (!left) return null;
  let paid = 0;
  for (const p of d.payments) {
    if (!p.paid || !p.amount.trim()) continue;
    const pc = (p.currency || cur).toUpperCase();
    const c = pc === cur ? { value: Number(p.amount) } : convert(book, Number(p.amount), pc, cur);
    if (!c) return null;
    paid += c.value;
  }
  const base = d.booking ?? { confirmation_number: '', total: '', currency: cur, unit: '', booked_through: '', booked_on: '', terms: '', book_by: '', booking_phone: '' };
  return { ...d, booking: { ...base, total: money(left.value + paid), currency: cur } };
}
