// Money in the home currency (V1.3, change set I and J). The trip screen and its pop-outs load
// the rates they need once and share them here; prices then show their home-currency amount in
// brackets, e.g. "€240 (CA$356)".
import { useQuery } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useMemo } from 'react';

import type { Entry, Place, PlaceGuide } from '@/data/models';
import { loadRates } from '@/data/rates';
import { useProfile } from '@/data/hooks';
import { withHomeAmounts } from '@/domain/amounts';
import { homeBracket, placeCurrency, type RateBook, rateBook } from '@/domain/currency';

export type Money = {
  home: string;
  book: RateBook;
  /** " (CA$356)" after a price in another currency, at today's rate (or the date's). */
  bracket: (amount: number | string | null | undefined, currency: string | null | undefined, date?: string | null) => string;
  /** Free text with "(≈ CA$…)" after each local amount it can read (change request 67). */
  text: (s: string) => string;
};

const empty = rateBook([]);
const Ctx = createContext<Money>({ home: 'CAD', book: empty, bracket: () => '', text: (s) => s });

export const useMoney = () => useContext(Ctx);

export function MoneyProvider({ value, children }: { value: Money; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The currencies a trip uses: places, bookings and payments. And the days payments were made. */
export function tripCurrencyNeeds(entries: Entry[], places: Place[], guides: PlaceGuide[]): { currencies: string[]; dates: string[] } {
  const byKey = new Map(guides.map((g) => [g.place_key, g]));
  const currencies = new Set<string>();
  const dates = new Set<string>();
  for (const p of places) {
    const c = placeCurrency(p, byKey.get(p.place_key));
    if (c) currencies.add(c);
  }
  for (const e of entries) {
    if (e.booking?.currency) currencies.add(e.booking.currency);
    for (const pay of e.payments) {
      if (pay.currency) currencies.add(pay.currency);
      if (pay.paid_at) dates.add(pay.paid_at.slice(0, 10));
    }
  }
  return { currencies: [...currencies].sort(), dates: [...dates].sort() };
}

/** Loads the rates for a trip and gives the value for MoneyProvider. */
export function useTripMoney(tripId: string, entries: Entry[] | undefined, places: Place[] | undefined, guides: PlaceGuide[] | undefined): Money {
  const home = useProfile().data?.home_currency ?? 'CAD';
  const needs = useMemo(() => tripCurrencyNeeds(entries ?? [], places ?? [], guides ?? []), [entries, places, guides]);
  const wanted = useMemo(() => [...needs.currencies, home], [needs.currencies, home]);
  const rates = useQuery({
    queryKey: ['rates', tripId, wanted.join(','), needs.dates.join(',')],
    queryFn: () => loadRates(wanted, needs.dates),
    enabled: !!entries,
    staleTime: 60 * 60_000,
    placeholderData: (prev) => prev,
  });
  return useMemo(() => {
    const book = rateBook(rates.data ?? []);
    return { home, book, bracket: (amount, currency, date) => homeBracket(book, amount, currency, home, date), text: (s: string) => withHomeAmounts(s, book, home) };
  }, [rates.data, home]);
}
