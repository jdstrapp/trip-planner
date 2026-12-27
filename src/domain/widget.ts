// The Home Screen widget "Next up" (V3.4): the next thing on the trip and tonight's hotel. Plain
// code, tested in tests/widget.test.ts. The phone gives iOS the whole coming week at once, so the
// widget moves on by itself at the right times, without the app and without a connection.
import type { Entry } from '@/data/models';
import { addDays, daysBetween, formatDate } from './dates';
import { metresBetween } from './route';
import { formatTime, localToUtc, utcToLocal, type TimeFormat } from './time';
import { isPlannedStage, localWhen, type WhenEntry } from './when';

export type WidgetProps = {
  /** "TODAY 14:30", "THU, FEB 18 09:00" or "IN 12 DAYS". */
  when: string;
  name: string;
  /** "1.2 km from your hotel". */
  detail: string;
  url: string;
  /** Opens the entry with its directions; empty when it has no place to go to. */
  goUrl: string;
  /** "TONIGHT" or "CHECK OUT BY 11:00". */
  hotelLabel: string;
  hotel: string;
  hotelUrl: string;
};
export type WidgetEntry = { at: string; props: WidgetProps };

export const EMPTY_WIDGET: WidgetProps = { when: 'TRIP PLANNER', name: 'Open the app to load your trip', detail: '', url: 'tripplanner:///trips', goUrl: '', hotelLabel: '', hotel: '', hotelUrl: '' };

/** A plan stays on the widget this long after its start, in case you are late. */
const KEEP_MIN = 15;
const WEEK = 8;
const MAX = 90;

type WidgetTrip = { id: string; name: string; exact_start_date: string | null; exact_end_date: string | null; archived_at?: string | null };

/** The trip the widget shows: the one running, else the next to start. */
export function widgetTrip<T extends WidgetTrip>(trips: T[], today: string): T | null {
  return (
    trips
      .filter((t) => !t.archived_at && t.exact_start_date && t.exact_end_date && t.exact_end_date >= today)
      .sort((a, b) => a.exact_start_date!.localeCompare(b.exact_start_date!))[0] ?? null
  );
}

const minutesLater = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();
const pin = (e: Entry) => (e.latitude != null && e.longitude != null && e.pin_status !== 'missing' ? { lat: e.latitude, lng: e.longitude } : null);
const sleeps = (e: Entry, night: string) => !!e.stay && e.stay.check_in_day <= night && night < addDays(e.stay.check_in_day, e.stay.nights);

/** Everything the widget will show from now on, with the moments it changes. */
export function widgetTimeline(opts: { trip: WidgetTrip; entries: Entry[]; now: Date; format: TimeFormat; units: 'km' | 'mi'; zoneOn: (date: string) => string }): WidgetEntry[] {
  const { trip, format, units, zoneOn } = opts;
  const start = trip.exact_start_date!;
  const end = trip.exact_end_date!;
  const live = opts.entries.filter((e) => !e.archived_at && !e.breakfast_of && isPlannedStage(e));
  const stays = live.filter((e) => e.stay);
  const plans = live
    .filter((e) => !e.stay)
    .map((e) => ({ entry: e, when: localWhen(e) }))
    .filter((x): x is { entry: Entry; when: WhenEntry } => !!x.when && x.entry.stage !== 'done')
    .sort((a, b) => a.when.at.localeCompare(b.when.at));

  const now = opts.now.toISOString();
  // Local dates run by the place slept in or visited that day; midnight there starts the new day.
  const midnight = (d: string) => localToUtc(d, '00:00', zoneOn(d));
  // A day early, as it may still be yesterday where you are.
  const first = addDays(utcToLocal(now, zoneOn(start)).date, -1);
  const days = Array.from({ length: Math.max(0, Math.min(400, daysBetween(first, end) + 2)) }, (_, i) => addDays(first, i));
  const dateAt = (at: string) => days.filter((d) => midnight(d) <= at).pop() ?? first;

  // Without a check-out time saved, the hotel shows until noon and no time is given.
  const outTime = (e: Entry) => (e.stay?.check_out_time ? e.stay.check_out_time.slice(0, 5) : null);
  const leaving = (d: string) => stays.find((e) => sleeps(e, addDays(d, -1)) && !sleeps(e, d)) ?? null;
  const outAt = (e: Entry, d: string) => localToUtc(d, outTime(e) ?? '12:00', e.start_time_zone ?? zoneOn(addDays(d, -1)));

  const times = new Set<string>([now]);
  for (const p of plans) times.add(minutesLater(p.when.at, KEEP_MIN));
  for (const d of days) {
    times.add(midnight(d));
    const out = leaving(d);
    if (out) times.add(outAt(out, d));
  }
  const until = minutesLater(now, WEEK * 24 * 60);
  const moments = [...times].filter((t) => t >= now && (t <= until || t <= midnight(addDays(start, 2)))).sort();

  const link = (e: Entry | null, go = false) => `tripplanner:///trip/${trip.id}${e ? `?entry=${e.id}${go ? '&go=1' : ''}` : ''}`;
  const km = (m: number) => (units === 'mi' ? `${(m / 1609.344).toFixed(1)} mi` : m < 1000 ? `${Math.round(m / 10) * 10} m` : m < 10_000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`);

  const show = (at: string): WidgetProps => {
    const today = dateAt(at);
    if (today > end) return { ...EMPTY_WIDGET, when: trip.name.toUpperCase(), name: 'Trip finished', url: link(null) };
    const next = plans.find((p) => minutesLater(p.when.at, KEEP_MIN) > at) ?? null;
    const word = (d: string) => (d === today ? 'TODAY' : d === addDays(today, 1) ? 'TOMORROW' : formatDate(d, { weekday: true }).toUpperCase());

    const out = leaving(today);
    const morning = out && at < outAt(out, today) ? out : null;
    const tonight = stays.find((e) => sleeps(e, today)) ?? null;
    const hotel = morning ?? tonight;

    const until = daysBetween(today, start);
    const base = next?.entry ?? null;
    // Distances only on the day itself, from where you wake up.
    const from = next && next.when.date === today ? (stays.find((e) => sleeps(e, addDays(today, -1))) ?? tonight) : null;
    const a = base ? pin(base) : null;
    const b = from ? pin(from) : null;
    const metres = a && b && base && !base.transport ? metresBetween(b, a) : null;
    const route = base?.transport ? [base.transport.origin, base.transport.destination].filter(Boolean).join(' to ') : '';
    return {
      when: until > 1 ? `IN ${until} DAYS` : base ? `${word(next!.when.date)} ${formatTime(next!.when.time, format)}` : trip.name.toUpperCase(),
      name: until > 1 ? trip.name : (base?.title ?? 'Nothing more with a time'),
      detail: until > 1 ? (base ? `First: ${base.title}` : '') : metres != null ? `${km(metres)} from your hotel` : route,
      url: link(until > 1 ? null : base),
      goUrl: until <= 1 && base && (a || base.address) ? link(base, true) : '',
      hotelLabel: hotel ? (morning ? (outTime(morning) ? `CHECK OUT BY ${formatTime(outTime(morning)!, format)}` : 'CHECK OUT TODAY') : 'TONIGHT') : '',
      hotel: hotel ? hotel.stay!.accommodation_name || hotel.title : '',
      hotelUrl: hotel ? link(hotel) : '',
    };
  };

  const list: WidgetEntry[] = [];
  for (const at of moments) {
    const props = show(at);
    if (!list.length || JSON.stringify(list[list.length - 1].props) !== JSON.stringify(props)) list.push({ at, props });
  }
  return list.slice(0, MAX);
}
