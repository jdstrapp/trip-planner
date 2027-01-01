// iPhone travel rules (V3.1, doc 14 and the iPhone mockup). Plain deterministic code, no AI:
// which day the map shows, the panel's order, open or closed now, leave-by times, ride apps,
// nearby searches and the driver phrase. Tested in tests/travel.test.ts.
import type { Entry, Place, TripDay } from '@/data/models';
import { datedOnDay, isPlanned } from '@/domain/alerts';
import { mapGroup } from '@/domain/entryTypes';
import { HOURS_KEY, weekdayOf, type OpeningHours, type Period } from '@/domain/hours';
import { metresBetween } from '@/domain/route';
import { timeFixed } from '@/domain/timing';
import { utcToLocal } from '@/domain/time';
import { addDays } from '@/domain/dates';
import { stayForNight } from '@/features/entries/facts';

export { bufferMinutes } from '@/domain/when';

export type LatLng = { lat: number; lng: number };

/** The day the map shows: today during the trip, else the first day before it, the last after. */
export function pickDay(days: TripDay[], today: string): TripDay | null {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  if (!sorted.length) return null;
  return sorted.find((d) => d.date === today) ?? (today < sorted[0].date ? sorted[0] : sorted[sorted.length - 1]);
}

/** "Day 2 of 23". */
export function dayOfTrip(days: TripDay[], day: TripDay): string {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  return `Day ${sorted.findIndex((d) => d.id === day.id) + 1} of ${sorted.length}`;
}

const pinOf = (e: Entry): LatLng | null => (e.latitude != null && e.longitude != null && e.pin_status !== 'missing' ? { lat: e.latitude, lng: e.longitude } : null);
export { pinOf };

/** Local start of an entry (journeys: departure), as { date, time }. */
export function localStart(e: Entry): { date: string; time: string; zone: string } | null {
  const t = e.transport;
  if (t?.departure_at && t.departure_time_zone)
    return {
      ...utcToLocal(t.departure_at, t.departure_time_zone),
      zone: t.departure_time_zone,
    };
  if (e.start_at && e.start_time_zone)
    return {
      ...utcToLocal(e.start_at, e.start_time_zone),
      zone: e.start_time_zone,
    };
  return null;
}

/** Filter chips under the panel: the trip's own entries. One Food chip for restaurants and cafés
 * (owner, Dec 18, 2026). The chips turn on and off; with none on, everything shows (change
 * request 38, Dec 19, 2026). Icons as in the Itinerary (change request 39). */
export type Chip = 'food' | 'sights' | 'shops';
export const CHIPS: { value: Chip; label: string; icon: string }[] = [
  { value: 'food', label: 'Food', icon: 'fork.knife' },
  { value: 'sights', label: 'Sights', icon: 'building.columns.fill' },
  { value: 'shops', label: 'Shops', icon: 'bag.fill' },
];

/** Whether an entry shows with these chips on (none on: everything). */
export function chipMatches(chips: readonly Chip[], e: Entry): boolean {
  if (chips.length === 0) return true;
  const g = mapGroup(e.type);
  return chips.some((c) => (c === 'food' ? g === 'eat' : c === 'sights' ? g === 'see' : g === 'shop'));
}

/** Turn one chip on or off. */
export function toggleChip(chips: readonly Chip[], chip: Chip): Chip[] {
  return chips.includes(chip) ? chips.filter((c) => c !== chip) : CHIPS.map((c) => c.value).filter((c) => c === chip || chips.includes(c));
}

/** The empty list's message for the chips on: "No food or sights saved for this day". */
export function emptyMessage(chips: readonly Chip[], searching: boolean): string {
  if (searching) return 'Nothing matches.';
  if (chips.length === 0) return 'Nothing saved for this day.';
  const words = CHIPS.filter((c) => chips.includes(c.value)).map((c) => c.label.toLowerCase());
  const list = words.length > 1 ? `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}` : words[0];
  return `No ${list} saved for this day.`;
}

/** One icon for each way of getting there, used everywhere in the app (change request 42). */
export const MODE_ICON = { walk: 'figure.walk', bike: 'bicycle', transit: 'tram.fill', drive: 'car.fill', ride: 'car.side.fill' } as const;
export type TravelChoice = keyof typeof MODE_ICON;

/** Quick searches for things not in the trip: they open Google Maps near you. Medical offers a
 * choice of three, each its own search, as one search for all three finds mostly pharmacies
 * (change request 52). */
export type NearbySearch = { label: string; query: string; icon: string };
export type NearbyKind = 'medical' | 'cash' | 'washroom';
export const MEDICAL: NearbySearch[] = [
  { label: 'Hospital', query: 'hospital', icon: 'cross.fill' },
  { label: 'Clinic', query: 'medical clinic', icon: 'stethoscope' },
  { label: 'Pharmacy', query: 'pharmacy', icon: 'pills.fill' },
];
export const NEARBY: (NearbySearch & { value: NearbyKind; choices?: NearbySearch[] })[] = [
  { value: 'medical', label: 'Medical', query: 'hospital', icon: 'cross.case.fill', choices: MEDICAL },
  { value: 'cash', label: 'Cash', query: 'ATM', icon: 'banknote.fill' },
  { value: 'washroom', label: 'Washroom', query: 'public toilet', icon: 'toilet.fill' },
];

export function nearbySearchUrl(q: string, near: LatLng | null): string {
  const where = near ? ` near ${near.lat.toFixed(5)},${near.lng.toFixed(5)}` : ' near me';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q + where)}`;
}

/** Where distances are measured from: you, when you are in the day's place; else tonight's hotel. */
export function distanceOrigin(you: LatLng | null, hotel: LatLng | null, placeCentre: LatLng | null): { at: LatLng | null; fromHotel: boolean } {
  const ref = hotel ?? placeCentre;
  if (you && (!ref || metresBetween(you, ref) <= 50_000)) return { at: you, fromHotel: false };
  if (hotel) return { at: hotel, fromHotel: true };
  return { at: you, fromHotel: false };
}

/** The point closest to another; null when there are none. */
export function closestTo(to: LatLng, points: LatLng[]): LatLng | null {
  return points.reduce<LatLng | null>((best, p) => (!best || metresBetween(p, to) < metresBetween(best, to) ? p : best), null);
}

/**
 * Where the distance to one stop is measured from (change request 111): as above, with the day's
 * hotel closest to that stop. On a travel day the stops of the new city count from the new hotel,
 * also while you are still in the city you leave.
 */
export function originFor(to: LatLng | null, you: LatLng | null, hotels: LatLng[], placeCentre: LatLng | null): { at: LatLng | null; fromHotel: boolean } {
  return distanceOrigin(you, (to && closestTo(to, hotels)) ?? hotels[0] ?? null, placeCentre);
}

/**
 * The pins the map frames: those within 25 km of tonight's hotel (else of the middle pin), so one
 * far-off pin (an airport, a wrong address) does not zoom the map out to a whole country.
 */
export function fitPoints(points: LatLng[], hotel: LatLng | null, km = 25): LatLng[] {
  if (points.length < 2) return points;
  const mid = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const ref = hotel ?? {
    lat: mid(points.map((p) => p.lat)),
    lng: mid(points.map((p) => p.lng)),
  };
  const near = points.filter((p) => metresBetween(ref, p) <= km * 1000);
  return near.length ? near : points;
}

/** The middle of the day's pins, to tell whether you are in that place. */
export function centreOf(points: LatLng[]): LatLng | null {
  if (!points.length) return null;
  return {
    lat: points.reduce((s, p) => s + p.lat, 0) / points.length,
    lng: points.reduce((s, p) => s + p.lng, 0) / points.length,
  };
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Open now? "Open until 21:00", "Opens 17:00", "Closed today", or null when hours are not known. */
export function openStatus(hours: OpeningHours | null | undefined, weekday: number, time: string): string | null {
  const ps: Period[] | null | undefined = hours?.periods;
  if (!ps) return null;
  const now = toMin(time);
  const yesterday = (weekday + 6) % 7;
  // A late opening from yesterday that runs past midnight.
  for (const p of ps.filter((x) => x.day === yesterday)) {
    if (toMin(p.close) <= toMin(p.open) && now < toMin(p.close)) return `Open until ${p.close}`;
  }
  const today = ps.filter((p) => p.day === weekday).sort((a, b) => a.open.localeCompare(b.open));
  if (!today.length) return 'Closed today';
  for (const p of today) {
    const open = toMin(p.open);
    const close = p.close === '24:00' ? 1440 : toMin(p.close) <= open ? 1440 + toMin(p.close) : toMin(p.close);
    if (now < open) return `Opens ${p.open}`;
    if (now < close) return open === 0 && close >= 1440 ? 'Open 24 hours' : `Open until ${p.close === '24:00' ? '00:00' : p.close}`;
  }
  return 'Closed now';
}

export function hoursOf(e: Entry): OpeningHours | null {
  return (e.custom_metadata?.[HOURS_KEY] as OpeningHours | undefined) ?? null;
}

/** Leave-by time (HH:MM) = start − travel − buffer. Null when it would be before midnight. */
export function leaveBy(start: string, travelMinutes: number, buffer: number): string | null {
  const m = toMin(start) - Math.ceil(travelMinutes) - buffer;
  if (m < 0) return null;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** One row of the panel. */
export type PanelRow = {
  entry: Entry;
  role: 'checkout' | 'journey' | 'hotel' | 'next' | 'near';
  /** top: always shown (journeys, hotel); starred: Shortlisted, Planned, Done; other: Ideas. */
  group: 'top' | 'starred' | 'other';
  /** Local start time on the shown day, if any. */
  time: string | null;
  fixed: boolean;
  metres: number | null;
};

/** Journeys that put their station at the top of the list (change request 53). */
const TOP_MODES = ['flight', 'train', 'ferry'];

/** The day's flights, trains and ferries, by departure time on that day. */
export function dayJourneys(day: TripDay, entries: Entry[]): { entry: Entry; time: string }[] {
  return entries
    .filter((e) => !e.archived_at && !e.parent_entry_id && isPlanned(e) && e.transport && TOP_MODES.includes(e.transport.transport_mode))
    .map((entry) => ({ entry, s: localStart(entry) }))
    .filter((x): x is { entry: Entry; s: { date: string; time: string; zone: string } } => !!x.s && x.s.date === day.date)
    .map((x) => ({ entry: x.entry, time: x.s.time }))
    .sort((a, b) => a.time.localeCompare(b.time));
}

/**
 * The hotel the list shows (change request 53): tonight's, except on a day with a flight, train or
 * ferry, when it is this morning's hotel until the first one leaves, then tonight's. A later day
 * shows the morning's hotel, an earlier one tonight's.
 */
export function dayHotel(entries: Entry[], day: TripDay, today: string, nowTime: string): Entry | null {
  const live = entries.filter((e) => !e.archived_at);
  const tonight = stayForNight(live, day.date);
  const morning = stayForNight(live, addDays(day.date, -1));
  const first = dayJourneys(day, live)[0];
  if (!first || !morning || !tonight || morning.id === tonight.id) return tonight ?? morning;
  const beforeLeaving = day.date > today || (day.date === today && nowTime < first.time);
  return beforeLeaving ? morning : tonight;
}

/** The day's hotels: the one you wake up in and tonight's (one when they are the same). */
export function dayHotels(entries: Entry[], day: TripDay): Entry[] {
  const live = entries.filter((e) => !e.archived_at);
  const both = [stayForNight(live, addDays(day.date, -1)), stayForNight(live, day.date)].filter((e): e is Entry => !!e);
  return both.filter((e, i) => both.findIndex((x) => x.id === e.id) === i);
}

/**
 * The hotel rows (change request 69, replacing 53's single row): on a day with a flight, train or
 * ferry, this morning's hotel (check-out) before the journeys and tonight's after them; on today the
 * check-out row goes once the first journey has left. Any other day: one hotel, tonight's (else
 * this morning's).
 */
export function dayHotelRows(entries: Entry[], day: TripDay, today: string, nowTime: string): { checkout: Entry | null; tonight: Entry | null } {
  const live = entries.filter((e) => !e.archived_at);
  const tonight = stayForNight(live, day.date);
  const morning = stayForNight(live, addDays(day.date, -1));
  const first = dayJourneys(day, live)[0];
  if (!first || !morning || morning.id === tonight?.id) return { checkout: null, tonight: tonight ?? morning };
  const left = day.date < today || (day.date === today && nowTime >= first.time);
  return { checkout: left ? null : morning, tonight };
}

/** Starred: the star is on for Shortlisted, Planned and Done (change set B). */
export const isStarred = (e: Entry) => e.stage !== 'idea';

/** The date of an entry planned for another day than this one; null when it has no day, or is on this one. */
export function otherDate(e: Entry, day: TripDay, days: TripDay[]): string | null {
  if (datedOnDay(day, e)) return null;
  const date = localStart(e)?.date ?? days.find((d) => d.id === e.day_id)?.date ?? null;
  return date === day.date ? null : date;
}

/**
 * The panel's list (change requests 47, 50, 53, 69 and 112): first, always, the hotels and the day's
 * flights, trains and ferries (check-out, journeys, tonight); then what the chips allow: the day's
 * timed entries in time order, rides too, the other starred entries nearest first, then the rest
 * nearest first. "Next" is the first Planned timed entry on the day that has not started (on today
 * only; on another day, the day's first); it keeps its place in the order.
 */
export function panelRows(opts: { day: TripDay; entries: Entry[]; originOf: (to: LatLng) => LatLng | null; isToday: boolean; nowTime: string; chips: readonly Chip[]; today?: string }): PanelRow[] {
  const { day, originOf, isToday, nowTime, chips } = opts;
  const today = opts.today ?? (isToday ? day.date : '0000-00-00');
  const live = opts.entries.filter((e) => !e.archived_at && !e.parent_entry_id);
  const dist = (e: Entry) => {
    const p = pinOf(e);
    const from = p && originOf(p);
    return from && p ? metresBetween(from, p) : null;
  };
  const startOn = (e: Entry) => {
    const s = localStart(e);
    return s && s.date === day.date ? s.time : null;
  };
  const row = (entry: Entry, role: PanelRow['role'], group: PanelRow['group']): PanelRow => ({
    entry,
    role,
    group,
    time: startOn(entry),
    fixed: timeFixed(entry),
    metres: dist(entry),
  });
  const nearest = (a: PanelRow, b: PanelRow) => (a.metres ?? Infinity) - (b.metres ?? Infinity) || a.entry.title.localeCompare(b.entry.title);

  const journeys = dayJourneys(day, live).map((j) => row(j.entry, 'journey', 'top'));
  const hotels = dayHotelRows(live, day, today, nowTime);
  const topIds = new Set(journeys.map((j) => j.entry.id));
  const timed = live
    .filter((e) => !e.stay && !topIds.has(e.id) && datedOnDay(day, e) && startOn(e))
    .sort((a, b) => startOn(a)!.localeCompare(startOn(b)!) || a.title.localeCompare(b.title));
  const next = timed.find((e) => isPlanned(e) && (!isToday || startOn(e)! >= nowTime)) ?? null;
  // A hotel breakfast shows only while it is next.
  const inOrder = timed.filter((e) => e === next || !e.breakfast_of);

  const seen = new Set<string>(timed.map((e) => e.id));
  const atPlace = live.filter(
    (e) => !seen.has(e.id) && !e.stay && !e.transport && !e.breakfast_of && (datedOnDay(day, e) || (!!day.place_id && e.place_id === day.place_id)) && chipMatches(chips, e),
  );
  const starred = atPlace
    .filter(isStarred)
    .map((e) => row(e, 'near', 'starred'))
    .sort(nearest);
  const other = atPlace
    .filter((e) => !isStarred(e))
    .map((e) => row(e, 'near', 'other'))
    .sort(nearest);

  const out: PanelRow[] = [];
  if (hotels.checkout) out.push(row(hotels.checkout, 'checkout', 'top'));
  out.push(...journeys);
  if (hotels.tonight) out.push(row(hotels.tonight, 'hotel', 'top'));
  out.push(...inOrder.filter((e) => chipMatches(chips, e)).map((e) => row(e, e === next ? 'next' : 'near', isStarred(e) ? 'starred' : 'other')));
  return [...out, ...starred, ...other];
}

/** "320 m", "1.2 km", "14 km"; in miles "0.2 mi", "1.4 mi", "12 mi". */
export function distanceLabel(m: number | null, units: 'km' | 'mi' = 'km'): string {
  if (m == null) return '';
  if (units === 'mi') {
    const mi = m / 1609.344;
    return mi < 10 ? `${mi.toFixed(1)} mi` : `${Math.round(mi)} mi`;
  }
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  if (m < 10_000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m / 1000)} km`;
}

/** Ride apps that work in a country (Uber only where it operates; Grab in Southeast Asia). */
export function rideApps(country: string | null | undefined, to: LatLng & { name: string }): { name: string; url: string }[] {
  const c = (country ?? '').toLowerCase();
  const uber = {
    name: 'Uber',
    url: `https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[latitude]=${to.lat}&dropoff[longitude]=${to.lng}&dropoff[nickname]=${encodeURIComponent(to.name)}`,
  };
  const grab = { name: 'Grab', url: 'grab://open' };
  if (['vietnam', 'singapore', 'malaysia', 'thailand', 'indonesia', 'philippines', 'cambodia', 'myanmar'].includes(c)) return [grab];
  if (['china'].includes(c)) return [];
  return [uber];
}

export type Dest = {
  query: string;
  placeId?: string | null;
  lat?: number;
  lng?: number;
};
export type TravelMode = 'walking' | 'bicycling' | 'transit' | 'driving';

/** Google Maps directions in the Google Maps app if installed, else the web link the system opens. */
export function directionsLinks(dest: Dest, mode: TravelMode): { app: string; web: string } {
  const q = encodeURIComponent;
  const target = dest.lat != null && dest.lng != null ? `${dest.lat},${dest.lng}` : dest.query;
  return {
    app: `comgooglemaps://?daddr=${q(target)}&directionsmode=${mode}`,
    web: `https://www.google.com/maps/dir/?api=1&destination=${q(dest.query)}${dest.placeId ? `&destination_place_id=${q(dest.placeId)}` : ''}&travelmode=${mode}`,
  };
}

/** Get me there (doc 14 §4): Google Maps, Apple Maps or Waze. Waze has no transit, so it drives. */
export function directionsApps(dest: Dest, mode: TravelMode): { name: string; app: string; web: string }[] {
  const q = encodeURIComponent;
  const hasPin = dest.lat != null && dest.lng != null;
  const target = hasPin ? `${dest.lat},${dest.lng}` : dest.query;
  // Apple Maps has no cycling link, so Bike walks there; Waze always drives.
  const flag = { walking: 'w', bicycling: 'w', transit: 'r', driving: 'd' }[mode];
  const apple = `maps.apple.com/?daddr=${q(target)}&dirflg=${flag}`;
  const waze = hasPin ? `ll=${q(target)}&navigate=yes` : `q=${q(dest.query)}&navigate=yes`;
  return [
    { name: 'Google Maps', ...directionsLinks(dest, mode) },
    {
      name: 'Apple Maps',
      app: `maps://${apple.slice('maps.apple.com/'.length)}`,
      web: `https://${apple}`,
    },
    {
      name: 'Waze',
      app: `waze://?${waze}`,
      web: `https://waze.com/ul?${waze}`,
    },
  ];
}

/** The way to go when no travel time is known yet: walk up to 1.5 km, else transit. */
export function modeForDistance(metres: number | null): TravelMode {
  return metres != null && metres <= 1500 ? 'walking' : 'transit';
}

/** "Please take me to" in the local language, for the driver card and its spoken version. */
const TAKE_ME: Record<string, { text: string; voice: string }> = {
  vi: { text: 'Xin vui lòng đưa tôi đến', voice: 'vi-VN' },
  'zh-TW': { text: '請帶我去', voice: 'zh-TW' },
  'zh-HK': { text: '請帶我去', voice: 'zh-HK' },
  zh: { text: '请带我去', voice: 'zh-CN' },
  ja: { text: 'ここまでお願いします', voice: 'ja-JP' },
  ko: { text: '여기로 가 주세요', voice: 'ko-KR' },
  th: { text: 'กรุณาพาฉันไปที่', voice: 'th-TH' },
  fr: { text: "Pouvez-vous m'emmener à", voice: 'fr-FR' },
  es: { text: '¿Me puede llevar a', voice: 'es-ES' },
  pt: { text: 'Pode levar-me a', voice: 'pt-PT' },
  it: { text: 'Mi può portare a', voice: 'it-IT' },
  de: { text: 'Bitte bringen Sie mich zu', voice: 'de-DE' },
  en: { text: 'Please take me to', voice: 'en-US' },
};

/**
 * The phrase and voice for a language; English where addresses are in English (no local language),
 * or null when we have no phrase for it (show the address only).
 */
export function takeMePhrase(language: string | null): { text: string; voice: string } | null {
  if (!language) return TAKE_ME.en;
  return TAKE_ME[language] ?? TAKE_ME[language.split('-')[0]] ?? null;
}

/** The place's country (for ride apps and the driver phrase). */
export function countryOf(places: Place[], placeId: string | null): string | null {
  return places.find((p) => p.id === placeId)?.country ?? null;
}

/** All bookings (Menu, V3.2): Booked entries in date and time order; stays by check-in day. */
export function bookingList(entries: Entry[]): { entry: Entry; date: string | null; time: string | null }[] {
  return entries
    .filter((e) => !e.archived_at && e.booking_status === 'booked')
    .map((entry) => {
      const s = localStart(entry);
      return {
        entry,
        date: s?.date ?? entry.stay?.check_in_day ?? null,
        time: s?.time ?? null,
      };
    })
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || (a.time ?? '').localeCompare(b.time ?? '') || a.entry.title.localeCompare(b.entry.title));
}

/**
 * Closing time for the directions box (change request 31), at the time you would arrive (now plus
 * the travel time): "Open until 21:00", amber when it closes within an hour of arriving, red when
 * it is closed by then. Null when the hours are not known.
 */
export function closingAlert(
  hours: OpeningHours | null | undefined,
  weekday: number,
  now: string,
  travelMinutes: number | null,
): { text: string; level: 'ok' | 'soon' | 'closed' } | null {
  const arrive = toMin(now) + Math.ceil(travelMinutes ?? 0);
  if (arrive >= 1440) return null;
  const at = `${String(Math.floor(arrive / 60)).padStart(2, '0')}:${String(arrive % 60).padStart(2, '0')}`;
  const s = openStatus(hours, weekday, at);
  if (!s) return null;
  const by = travelMinutes ? ' by the time you arrive' : '';
  if (s === 'Open 24 hours') return { text: s, level: 'ok' };
  const until = /^Open until (\d\d:\d\d)$/.exec(s);
  if (until) {
    const close = until[1] === '00:00' ? 1440 : toMin(until[1]) < arrive ? toMin(until[1]) + 1440 : toMin(until[1]);
    const left = close - arrive;
    if (left <= 60) return { text: `Closes ${until[1]} · ${left} min after you arrive`, level: 'soon' };
    return { text: s, level: 'ok' };
  }
  const opens = /^Opens (\d\d:\d\d)$/.exec(s);
  if (opens) return { text: `Closed${by} · opens ${opens[1]}`, level: 'closed' };
  return { text: s === 'Closed today' ? 'Closed today' : `Closed${by}`, level: 'closed' };
}

/** A day's opening hours, "10:00–21:00", or "Closed". Null when not known. */
export function hoursText(hours: OpeningHours | null | undefined, weekday: number): string | null {
  const ps = hours?.periods;
  if (!ps) return null;
  const today = ps.filter((p) => p.day === weekday).sort((a, b) => a.open.localeCompare(b.open));
  if (!today.length) return 'Closed';
  return today.map((p) => `${p.open}–${p.close === '24:00' ? '00:00' : p.close}`).join(', ');
}

/** A travel time short enough for one line on a mode button: "36m", "3h 18m", "2h". */
export function shortDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}

/** Search the whole trip (change request 43): entries whose name, local name or address holds the
 * words, with their day, earliest first (no day last). */
export function tripMatches(entries: Entry[], query: string): { entry: Entry; date: string | null }[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return entries
    .filter((e) => !e.archived_at && !e.parent_entry_id && !e.breakfast_of)
    .filter((e) => [e.title, e.local_name, e.address, e.local_address].some((v) => (v ?? '').toLowerCase().includes(q)))
    .map((entry) => ({ entry, date: localStart(entry)?.date ?? entry.stay?.check_in_day ?? null }))
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.entry.title.localeCompare(b.entry.title));
}

const COUNTRIES = ['canada', 'vietnam', 'viet nam', 'việt nam', 'taiwan', 'taiwan (roc)', 'republic of china', 'singapore'];
const PROVINCES = [
  'ab',
  'bc',
  'mb',
  'nb',
  'nl',
  'ns',
  'nt',
  'nu',
  'on',
  'pe',
  'qc',
  'sk',
  'yt',
  'alberta',
  'british columbia',
  'manitoba',
  'new brunswick',
  'newfoundland and labrador',
  'nova scotia',
  'ontario',
  'prince edward island',
  'quebec',
  'québec',
  'saskatchewan',
  'yukon',
];
const CA_POSTAL = /^[a-z]\d[a-z] ?\d[a-z]\d$/i;

/** The address Ask the way speaks (change request 44): it stops at the city or town, without
 * the province or state, postal code or country. Only parts it recognises are dropped, so an
 * address it cannot read is spoken whole. */
export function spokenAddress(address: string): string {
  // One-line Chinese addresses (Taiwan) start with the postal code and maybe the country.
  const s = address
    .trim()
    .replace(/^\d{3,6}\s*(?=\p{Script=Han})/u, '')
    .replace(/^(台灣|臺灣|中華民國)\s*/u, '');
  const parts = s
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  for (;;) {
    if (parts.length < 2) break;
    const last = parts[parts.length - 1];
    const low = last.toLowerCase();
    const withPostal = low.match(/^(.*?)\s+(\d{3,6}|[a-z]\d[a-z] ?\d[a-z]\d)$/i);
    if (COUNTRIES.includes(low) && low !== 'singapore') parts.pop();
    else if (/^\d{3,6}$/.test(low) || CA_POSTAL.test(low) || PROVINCES.includes(low)) parts.pop();
    else if (withPostal && COUNTRIES.includes(withPostal[1]) && withPostal[1] !== 'singapore') parts.pop();
    else if (withPostal && PROVINCES.includes(withPostal[1])) parts.pop();
    else if (withPostal) {
      // "Hà Nội 100000", "Singapore 049145": the city stays, the postal code goes.
      parts[parts.length - 1] = last.slice(0, withPostal[1].length);
      break;
    } else break;
  }
  return parts.join(', ');
}

/** The entry a swipe goes to on the details (change request 71): the next (+1) or previous (-1) on the list; null at either end or off the list. */
export function neighbourId(ids: readonly string[], current: string | null, by: 1 | -1): string | null {
  const i = current ? ids.indexOf(current) : -1;
  if (i < 0) return null;
  return ids[i + by] ?? null;
}

/** The trip's days in calendar weeks, Monday to Sunday (change request 103). */
export function weeksOf(days: TripDay[]): TripDay[][] {
  const monday = (date: string) => addDays(date, -((weekdayOf(date) + 6) % 7));
  const weeks: TripDay[][] = [];
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    const last = weeks[weeks.length - 1];
    if (last && monday(last[0].date) === monday(d.date)) last.push(d);
    else weeks.push([d]);
  }
  return weeks;
}
