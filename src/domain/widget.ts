// The Home Screen and Lock Screen widget "Next up" (V3.4): the next thing on the trip, when to
// leave for it, tonight's hotel, and marks for alerts and a new briefing (change request 88). Plain
// code, tested in tests/widget.test.ts. The phone gives iOS the whole coming week at once, so the
// widget moves on by itself at the right times, without the app and without a connection.
import type { Entry, TripDay } from '@/data/models';
import { addDays, daysBetween, formatDate } from './dates';
import { durationText, metresBetween } from './route';
import { formatTime, localToUtc, utcToLocal, type TimeFormat } from './time';
import { stayTimesOf } from './calendar';
import { bufferMinutes, isPlannedStage, localWhen, type WhenEntry } from './when';

export type WidgetProps = {
  /** "TODAY 2:30 PM", "THU, FEB 18 9:00 AM" or "IN 12 DAYS". */
  when: string;
  name: string;
  /** "1.2 km from your hotel". */
  detail: string;
  url: string;
  /** Opens the entry with its directions; empty when it has no place to go to. */
  goUrl: string;
  /** "TONIGHT" or "CHECK OUT BY 11:00 AM". */
  hotelLabel: string;
  hotel: string;
  hotelUrl: string;
  /** "Leave by 1:35 pm · 18 min walk", or '' when the way there is not known. */
  leave: string;
  /** Current urgent alerts. */
  alerts: number;
  /** A briefing you have not opened yet. */
  briefing: boolean;
  /** Opens briefings and alerts, What's here?, and a new journal entry; empty until a trip is loaded. */
  alertsUrl: string;
  hereUrl: string;
  journalUrl: string;
};
export type WidgetEntry = { at: string; props: WidgetProps };

export const EMPTY_WIDGET: WidgetProps = { when: 'TRIP PLANNER', name: 'Open the app to load your trip', detail: '', url: 'tripplanner:///trips', goUrl: '', hotelLabel: '', hotel: '', hotelUrl: '', leave: '', alerts: 0, briefing: false, alertsUrl: '', hereUrl: '', journalUrl: '' };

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

type Point = { lat: number; lng: number };
/** The way to a coming plan, to be looked up with Google. */
export type LegWanted = { id: string; from: Point; to: Point };
export type WidgetLeg = { mode: 'walk' | 'transit' | 'drive'; minutes: number };
const MODE_WORDS = { walk: 'walk', transit: 'by transit', drive: 'by car' } as const;
/** Travel times are looked up only for plans this close, and only a few at once. */
const LEG_HOURS = 36;
const LEG_MAX = 6;
/** Further than this is a journey, not a way across town. */
const LEG_FAR_M = 200_000;

const timedPlans = (entries: Entry[]) =>
  entries
    .filter((e) => !e.archived_at && !e.breakfast_of && isPlannedStage(e) && !e.stay && e.stage !== 'done')
    .map((e) => ({ entry: e, when: localWhen(e) }))
    .filter((x): x is { entry: Entry; when: WhenEntry } => !!x.when)
    .sort((a, b) => a.when.at.localeCompare(b.when.at));

/**
 * The ways worth knowing for "Leave by": from the plan before it that day, else from the hotel you
 * wake up in. After a journey, or a plan with no place on the map, nobody knows where you are: none.
 */
export function legsWanted(entries: Entry[], now: Date): LegWanted[] {
  const plans = timedPlans(entries);
  const stays = entries.filter((e) => !e.archived_at && e.stay && isPlannedStage(e));
  const until = minutesLater(now.toISOString(), LEG_HOURS * 60);
  return plans
    .flatMap((p, i): LegWanted[] => {
      if (p.when.at <= now.toISOString() || p.when.at > until) return [];
      const before = plans.slice(0, i).filter((x) => x.when.date === p.when.date).pop();
      const start = before ? (before.entry.transport ? null : before.entry) : (stays.find((e) => sleeps(e, addDays(p.when.date, -1))) ?? null);
      const from = start && pin(start);
      const to = pin(p.entry);
      return from && to && metresBetween(from, to) <= LEG_FAR_M ? [{ id: p.entry.id, from, to }] : [];
    })
    .slice(0, LEG_MAX);
}

/** The timeline with a mark for a notification that just arrived, before the app is opened. */
export function markTimeline(list: WidgetEntry[], type: string, tripId: string, now: Date): WidgetEntry[] {
  if (type !== 'alert' && type !== 'briefing') return list;
  // A briefing is new for a day; opening the app works both marks out again.
  const until = minutesLater(now.toISOString(), 24 * 60);
  return list.map((e) => {
    if (!e.props.alertsUrl.startsWith(`tripplanner:///trip/${tripId}?`)) return e;
    if (type === 'alert') return { ...e, props: { ...e.props, alerts: (e.props.alerts || 0) + 1 } };
    return e.at < until ? { ...e, props: { ...e.props, briefing: true } } : e;
  });
}

/** Everything the widget will show from now on, with the moments it changes. */
export function widgetTimeline(opts: { trip: WidgetTrip; entries: Entry[]; now: Date; format: TimeFormat; units: 'km' | 'mi'; zoneOn: (date: string) => string; days?: TripDay[]; legs?: Record<string, WidgetLeg>; alerts?: number; briefingUntil?: string | null }): WidgetEntry[] {
  const { trip, format, units, zoneOn } = opts;
  const start = trip.exact_start_date!;
  const end = trip.exact_end_date!;
  const live = opts.entries.filter((e) => !e.archived_at && !e.breakfast_of && isPlannedStage(e));
  const stays = live.filter((e) => e.stay);
  const plans = timedPlans(live);
  // Plans with a day but no time: next when nothing with a time comes today or tomorrow.
  const untimed = live
    .filter((e) => !e.stay && e.stage !== 'done' && !localWhen(e) && !e.parent_entry_id)
    .map((entry) => ({ entry, date: opts.days?.find((d) => d.id === entry.day_id)?.date }))
    .filter((x): x is { entry: Entry; date: string } => !!x.date)
    .sort((a, b) => a.date.localeCompare(b.date));

  const now = opts.now.toISOString();
  // Local dates run by the place slept in or visited that day; midnight there starts the new day.
  const midnight = (d: string) => localToUtc(d, '00:00', zoneOn(d));
  // A day early, as it may still be yesterday where you are.
  const first = addDays(utcToLocal(now, zoneOn(start)).date, -1);
  const days = Array.from({ length: Math.max(0, Math.min(400, daysBetween(first, end) + 2)) }, (_, i) => addDays(first, i));
  const dateAt = (at: string) => days.filter((d) => midnight(d) <= at).pop() ?? first;

  // Without a check-out time saved, the hotel shows until noon and no time is given.
  // Your own leaving time comes before the hotel's rule (change request 110).
  const leaveTime = (e: Entry) => stayTimesOf(e)?.planned_departure_time ?? null;
  const outTime = (e: Entry) => leaveTime(e) ?? (e.stay?.check_out_time ? e.stay.check_out_time.slice(0, 5) : null);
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
    const timed = plans.find((p) => minutesLater(p.when.at, KEEP_MIN) > at) ?? null;
    const loose = untimed.find((x) => x.date >= today) ?? null;
    const useLoose = !!loose && (!timed || (timed.when.date > addDays(today, 1) && loose.date < timed.when.date));
    const next = useLoose ? null : timed;
    const nextDate = useLoose ? loose!.date : (timed?.when.date ?? null);
    const word = (d: string) => (d === today ? 'TODAY' : d === addDays(today, 1) ? 'TOMORROW' : formatDate(d, { weekday: true }).toUpperCase());

    const out = leaving(today);
    const morning = out && at < outAt(out, today) ? out : null;
    const tonight = stays.find((e) => sleeps(e, today)) ?? null;
    const hotel = morning ?? tonight;

    const until = daysBetween(today, start);
    const base = useLoose ? loose!.entry : (timed?.entry ?? null);
    // Distances only on the day itself, from the closer of the hotel you wake up in and tonight's
    // (change request 111).
    const a = base ? pin(base) : null;
    const hotels = next && next.when.date === today ? [stays.find((e) => sleeps(e, addDays(today, -1))), tonight].flatMap((e) => (e && pin(e)) || []) : [];
    const metres = a && hotels.length && base && !base.transport ? Math.min(...hotels.map((h) => metresBetween(h, a))) : null;
    const leg = next && until <= 1 ? opts.legs?.[next.entry.id] : undefined;
    const leaveAt = leg && next ? minutesLater(next.when.at, -(Math.ceil(leg.minutes) + bufferMinutes(next.entry))) : null;
    const route = base?.transport ? [base.transport.origin, base.transport.destination].filter(Boolean).join(' to ') : '';
    return {
      when: until > 1 ? `IN ${until} DAYS` : base ? [word(nextDate!), next && formatTime(next.when.time, format).toUpperCase()].filter(Boolean).join(' ') : trip.name.toUpperCase(),
      name: until > 1 ? trip.name : (base?.title ?? 'Nothing more planned'),
      detail: until > 1 ? (base ? `First: ${base.title}` : '') : metres != null ? `${km(metres)} from your hotel` : route,
      url: link(until > 1 ? null : base),
      goUrl: until <= 1 && base && (a || base.address) ? link(base, true) : '',
      hotelLabel: hotel ? (morning ? (outTime(morning) ? `${leaveTime(morning) ? 'LEAVE' : 'CHECK OUT BY'} ${formatTime(outTime(morning)!, format).toUpperCase()}` : 'CHECK OUT TODAY') : 'TONIGHT') : '',
      hotel: hotel ? hotel.stay!.accommodation_name || hotel.title : '',
      hotelUrl: hotel ? link(hotel) : '',
      leave: leg && leaveAt ? `Leave by ${formatTime(utcToLocal(leaveAt, next!.when.zone).time, format)} · ${durationText(Math.ceil(leg.minutes))} ${MODE_WORDS[leg.mode]}` : '',
      alerts: opts.alerts ?? 0,
      briefing: !!opts.briefingUntil && today <= opts.briefingUntil,
      alertsUrl: `${link(null)}?open=alerts`,
      hereUrl: `${link(null)}?open=here`,
      journalUrl: `${link(null)}?open=journal`,
    };
  };

  const list: WidgetEntry[] = [];
  for (const at of moments) {
    const props = show(at);
    if (!list.length || JSON.stringify(list[list.length - 1].props) !== JSON.stringify(props)) list.push({ at, props });
  }
  return list.slice(0, MAX);
}
