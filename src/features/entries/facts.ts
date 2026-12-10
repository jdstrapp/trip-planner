// Pure helpers for the details panel's row actions (tested in tests/facts.test.ts).
// The panel never books, pays or cancels: links only open the provider's own page.
import type { Entry } from '@/data/models';
import { isPlanned, stayCoversNight } from '@/domain/alerts';
import { addDays } from '@/domain/dates';

export type MapApp = 'google' | 'apple';

/** Directions link in the owner's map app; without an origin the map starts from where you are. */
export function directionsUrl(app: MapApp, destination: string, origin?: string | null): string {
  const q = encodeURIComponent;
  if (app === 'apple') return `https://maps.apple.com/?daddr=${q(destination)}${origin ? `&saddr=${q(origin)}` : ''}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${q(destination)}${origin ? `&origin=${q(origin)}` : ''}`;
}

/** A phone number as a tel: link (spaces, dots and brackets dropped). */
export function telUrl(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

/** Where to send the map: the address, else the local address, else the name. */
export function placeQuery(e: Pick<Entry, 'title' | 'address' | 'local_address'>): string {
  return (e.address || e.local_address || e.title).trim();
}

/** The Planned stay you sleep at on a night (latest check-in wins, as in the calendar). */
export function stayForNight(entries: Entry[], date: string): Entry | null {
  return (
    entries
      .filter((e) => isPlanned(e) && e.stay && stayCoversNight(e, date))
      .sort((a, b) => b.stay!.check_in_day.localeCompare(a.stay!.check_in_day) || a.id.localeCompare(b.id))[0] ?? null
  );
}

/**
 * Where directions start. For a stay: the stay of the night before check-in (the previous stop).
 * For anything else on a date: that night's hotel, else the previous night's.
 */
export function directionsOrigin(entries: Entry[], date: string | null, self: { id?: string; isStay: boolean }): Entry | null {
  if (!date) return null;
  const pick = (d: string) => {
    const s = stayForNight(entries, d);
    return s && s.id !== self.id ? s : null;
  };
  if (self.isStay) return pick(addDays(date, -1));
  return pick(date) ?? pick(addDays(date, -1));
}

/** Money as the owner reads it, e.g. "₫2,400,000" or "US$38.50". */
export function money(amount: number | string | null | undefined, currency: string | null | undefined): string {
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (n == null || Number.isNaN(n)) return '';
  if (!currency) return n.toLocaleString('en-US');
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
  } catch {
    return `${n.toLocaleString('en-US')} ${currency}`;
  }
}
