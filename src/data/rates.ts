// Exchange rates (V1.3): the rates the app needs, made sure of by the rates server function
// (which fetches any missing ones) and then read from the exchange_rates table.
import type { Rate } from '@/domain/currency';

import { supabase } from './supabase/client';

/** YYYY-MM-DD minus n days. */
function before(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/**
 * Today's rates for these currencies, and the rates on these past dates (payment days).
 * A failed fetch on the server is not an error here: brackets simply do not show.
 */
export async function loadRates(currencies: string[], dates: string[]): Promise<Rate[]> {
  const wanted = [...new Set(currencies)].filter((c) => /^[A-Z]{3}$/.test(c) && c !== 'CAD').sort();
  if (!wanted.length) return [];
  const days = [...new Set(dates.map((d) => d.slice(0, 10)))].sort();
  await supabase.functions.invoke('rates', { body: { action: 'ensure', currencies: wanted, dates: days } }).catch(() => null);
  const today = new Date().toISOString().slice(0, 10);
  const since = before(days[0] && days[0] < today ? days[0] : today, 14);
  const { data, error } = await supabase
    .from('exchange_rates')
    .select('rate_date,currency,cad_per_unit,source')
    .in('currency', wanted)
    .gte('rate_date', since)
    .order('rate_date', { ascending: false })
    .limit(5000);
  if (error) return [];
  return (data ?? []) as Rate[];
}
