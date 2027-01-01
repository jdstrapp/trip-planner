// Briefings (V3.3, docs/14 §8, owner decisions Dec 14 and Dec 19, 2026). Everything here is
// ordinary code: when a briefing is due, the day's plan, deadlines and payments, planning gaps,
// how many sources back a news item and what label it gets, and the plain text for Copy and
// Share. Claude only writes the wording of the news, weather and advice sections.
// No imports: the `alerts` Edge Function runs this file as it is (like timing.ts).

// ---------------------------------------------------------------------------------------------
// The parts of a trip a briefing reads (structural subsets of the app's models)
// ---------------------------------------------------------------------------------------------

export type BStay = { check_in_day: string; check_in_time: string | null; nights: number; check_out_time: string | null; accommodation_name: string | null };
export type BTransport = {
  transport_mode: string;
  origin: string | null;
  destination: string | null;
  departure_at: string | null;
  departure_time_zone: string | null;
  arrival_at: string | null;
  arrival_time_zone: string | null;
  provider_number: string | null;
};
export type BEntry = {
  id: string;
  title: string;
  type: string;
  stage: string;
  booking_status: string;
  start_at: string | null;
  start_time_zone: string | null;
  /** A stay: when the owner plans to leave, on the check-out day. */
  end_at?: string | null;
  end_time_zone?: string | null;
  archived_at: string | null;
  parent_entry_id: string | null;
  breakfast_of?: string | null;
  custom_metadata: Record<string, unknown> | null;
  latitude: number | null;
  longitude: number | null;
  stay: BStay | null;
  transport: BTransport | null;
  booking: { confirmation_number: string | null; book_by: string | null } | null;
  payments: { label: string | null; amount: number | null; currency: string | null; due_at: string | null; due_time_zone: string | null; paid_at: string | null }[];
  deadlines: { deadline_at: string; deadline_time_zone: string; description: string | null }[];
};
export type BTrip = { name: string; exact_start_date: string | null; exact_end_date: string | null; home_time_zone: string };

// ---------------------------------------------------------------------------------------------
// Dates and zones
// ---------------------------------------------------------------------------------------------

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The wall clock in a zone at an instant: date, hour, minute and weekday (0 = Sunday). */
export function wallClock(now: Date, zone: string): { date: string; time: string; hour: number; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  const hour = Number(get('hour'));
  return { date, time: `${get('hour')}:${get('minute')}`, hour, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')) };
}

const local = (iso: string, zone: string) => {
  const w = wallClock(new Date(iso), zone);
  return { date: w.date, time: w.time };
};

const live = (e: BEntry) => !e.archived_at;
const planned = (e: BEntry) => live(e) && (e.stage === 'planned' || e.stage === 'done');
const checkOutDay = (s: BStay) => addDays(s.check_in_day, s.nights);
const coversNight = (s: BStay, date: string) => s.check_in_day <= date && date < checkOutDay(s);

/**
 * Where the owner wakes up on a date: the zone of the stay that covered the night before, else
 * the arrival zone of the last journey that arrived by then, else home.
 */
export function wakeZone(trip: BTrip, entries: BEntry[], date: string): string {
  const night = addDays(date, -1);
  const stay = entries.find((e) => planned(e) && e.stay && coversNight(e.stay, night) && e.start_time_zone);
  if (stay?.start_time_zone) return stay.start_time_zone;
  const arrived = entries
    .filter((e) => planned(e) && e.transport?.arrival_at && e.transport.arrival_time_zone)
    .map((e) => ({ at: e.transport!.arrival_at!, zone: e.transport!.arrival_time_zone! }))
    .filter((a) => local(a.at, a.zone).date <= date)
    .sort((a, b) => b.at.localeCompare(a.at));
  return arrived[0]?.zone ?? trip.home_time_zone;
}

// ---------------------------------------------------------------------------------------------
// When a briefing is due (§8 "Briefings: weekly, then daily")
// ---------------------------------------------------------------------------------------------

export const BRIEFING_HOUR = 7;
/** A missed hourly run can still send the briefing up to this many hours late. */
export const LATE_HOURS = 3;

export type BriefingKind = 'weekly' | 'daily';
export type DueBriefing = { kind: BriefingKind; forDate: string; zone: string; during: boolean };

const inWindow = (hour: number, at: number) => hour >= at && hour < at + LATE_HOURS;

/**
 * The briefing due at this instant, or null. Weekly: Sundays at 07:00 home time from 8 weeks
 * before the trip until the daily briefings start. Daily: 07:00 home time for the 7 days before
 * the trip and the departure day; then 07:00 where the owner wakes up, every day of the trip.
 * The caller skips one already written (one per trip, kind and date).
 */
export function dueBriefing(trip: BTrip, entries: BEntry[], now: Date, hour = BRIEFING_HOUR): DueBriefing | null {
  const start = trip.exact_start_date;
  const end = trip.exact_end_date;
  if (!start || !end) return null;
  const home = wallClock(now, trip.home_time_zone);
  if (inWindow(home.hour, hour)) {
    if (home.date >= addDays(start, -7) && home.date <= start) return { kind: 'daily', forDate: home.date, zone: trip.home_time_zone, during: false };
    if (home.weekday === 0 && home.date >= addDays(start, -56) && home.date < addDays(start, -7)) return { kind: 'weekly', forDate: home.date, zone: trip.home_time_zone, during: false };
  }
  for (let d = addDays(start, 1); d <= end; d = addDays(d, 1)) {
    const zone = wakeZone(trip, entries, d);
    const w = wallClock(now, zone);
    if (w.date === d && inWindow(w.hour, hour)) return { kind: 'daily', forDate: d, zone, during: true };
  }
  return null;
}

/** Whether urgent alerts are being watched: from 2 days before the trip to its last day (home dates). */
export function watchingAlerts(trip: BTrip, now: Date): boolean {
  if (!trip.exact_start_date || !trip.exact_end_date) return false;
  const today = wallClock(now, trip.home_time_zone).date;
  return today >= addDays(trip.exact_start_date, -2) && today <= addDays(trip.exact_end_date, 1);
}

// ---------------------------------------------------------------------------------------------
// Facts written by code
// ---------------------------------------------------------------------------------------------

const MODE: Record<string, string> = { flight: 'Flight', train: 'Train', bus: 'Bus', ferry: 'Ferry', ride: 'Ride', rental_car: 'Rental car' };

/** Fixed or planned, as in timing.ts (kept the same; that file is the reference). */
export function isFixed(e: Pick<BEntry, 'custom_metadata' | 'transport' | 'booking_status'>): boolean {
  const v = e.custom_metadata?.time_fixed;
  if (v === true || v === false) return v;
  return !!e.transport || e.booking_status === 'booked';
}

export type PlanLine = { time: string | null; text: string; fixed: boolean; entryId: string };

/** The day's plan: check-outs, journeys, timed entries and check-ins, in time order. */
export function dayPlan(entries: BEntry[], date: string): PlanLine[] {
  const out: PlanLine[] = [];
  for (const e of entries) {
    if (!planned(e) || e.breakfast_of) continue;
    if (e.stay) {
      const name = e.stay.accommodation_name || e.title;
      // The owner's own leaving and arriving times come before the hotel's rules (change request 110).
      const leave = e.end_at && (e.end_time_zone ?? e.start_time_zone) ? local(e.end_at, (e.end_time_zone ?? e.start_time_zone)!) : null;
      const arrive = e.start_at && e.start_time_zone ? local(e.start_at, e.start_time_zone) : null;
      if (checkOutDay(e.stay) === date) out.push({ time: leave?.date === date ? leave.time : e.stay.check_out_time, text: `${leave?.date === date ? 'Leave' : 'Check out'}: ${name}`, fixed: true, entryId: e.id });
      if (e.stay.check_in_day === date) out.push({ time: arrive?.date === date ? arrive.time : e.stay.check_in_time, text: `Check in: ${name}`, fixed: true, entryId: e.id });
      continue;
    }
    const t = e.transport;
    if (t?.departure_at && t.departure_time_zone) {
      const l = local(t.departure_at, t.departure_time_zone);
      if (l.date !== date) continue;
      const route = [t.origin, t.destination].filter(Boolean).join(' to ');
      const what = [MODE[t.transport_mode] ?? 'Journey', t.provider_number].filter(Boolean).join(' ');
      out.push({ time: l.time, text: route ? `${what}: ${route}` : `${what}: ${e.title}`, fixed: isFixed(e), entryId: e.id });
      continue;
    }
    if (e.start_at && e.start_time_zone) {
      const l = local(e.start_at, e.start_time_zone);
      if (l.date === date) out.push({ time: l.time, text: e.title, fixed: isFixed(e), entryId: e.id });
    }
  }
  return out.sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99') || a.text.localeCompare(b.text));
}

export type DueLine = { date: string; text: string; entryId: string };

const money = (amount: number | null, currency: string | null) => (amount != null ? `${amount.toLocaleString('en-CA', { maximumFractionDigits: 2 })}${currency ? ` ${currency}` : ''}` : null);

/** Cancellation deadlines, unpaid payments and book-by dates from `from` to `from + days`. */
export function deadlinesWithin(entries: BEntry[], from: string, days: number, homeZone: string): DueLine[] {
  const to = addDays(from, days);
  const out: DueLine[] = [];
  const keep = (date: string) => date >= from && date <= to;
  for (const e of entries) {
    if (!live(e) || e.parent_entry_id) continue;
    if (e.booking_status === 'booked') {
      for (const d of e.deadlines) {
        const l = local(d.deadline_at, d.deadline_time_zone);
        if (keep(l.date)) out.push({ date: l.date, text: `${d.description || 'Free cancellation ends'} ${l.time}: ${e.title}`, entryId: e.id });
      }
      for (const p of e.payments) {
        if (!p.due_at || p.paid_at) continue;
        const date = local(p.due_at, p.due_time_zone ?? homeZone).date;
        if (keep(date)) out.push({ date, text: [`${p.label || 'Payment'} due`, money(p.amount, p.currency)].filter(Boolean).join(' ') + `: ${e.title}`, entryId: e.id });
      }
    }
    if (e.booking_status === 'to_book' && e.booking?.book_by) {
      const date = e.booking.book_by.slice(0, 10);
      if (keep(date)) out.push({ date, text: `Book by: ${e.title}`, entryId: e.id });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.text.localeCompare(b.text));
}

/** Planning gaps for the weekly briefing: nights without a stay, entries to book, missing confirmation numbers. */
export function planningGaps(trip: BTrip, entries: BEntry[]): string[] {
  const out: string[] = [];
  const { exact_start_date: start, exact_end_date: end } = trip;
  if (start && end) {
    const nights: string[] = [];
    for (let d = start; d < end; d = addDays(d, 1)) if (!entries.some((e) => planned(e) && e.stay && coversNight(e.stay, d))) nights.push(d);
    if (nights.length) out.push(`${nights.length} ${nights.length === 1 ? 'night' : 'nights'} without a stay: ${nights.map(shortDate).join(', ')}`);
  }
  const toBook = entries.filter((e) => live(e) && !e.parent_entry_id && e.booking_status === 'to_book');
  if (toBook.length) out.push(`${toBook.length} still to book: ${toBook.slice(0, 5).map((e) => e.title).join(', ')}${toBook.length > 5 ? ', …' : ''}`);
  const noRef = entries.filter((e) => live(e) && !e.parent_entry_id && e.booking_status === 'booked' && !e.booking?.confirmation_number);
  if (noRef.length) out.push(`${noRef.length} booked without a confirmation number: ${noRef.slice(0, 5).map((e) => e.title).join(', ')}${noRef.length > 5 ? ', …' : ''}`);
  return out;
}

export function shortDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// ---------------------------------------------------------------------------------------------
// Sources and labels (§8 "Confirmed and unconfirmed")
// ---------------------------------------------------------------------------------------------

export type Source = { name: string; url: string };

const host = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** Official sources count on their own: governments, weather services and official alert feeds. */
const OFFICIAL = /(^|\.)(gov|gouv|gob|govt|go\.(jp|kr|th|id|ke|tz|ug)|gov\.[a-z]{2})(\.[a-z]{2})?$|(^|\.)gc\.ca$|(^|\.)canada\.ca$|(^|\.)gdacs\.org$|(^|\.)usgs\.gov$|(^|\.)meteoalarm\.org$|(^|\.)who\.int$|(^|\.)wmo\.int$/;
export const isOfficial = (url: string) => OFFICIAL.test(host(url));

/** Distinct outlets by web address (a wire story republished on one site counts once per site). */
export function outlets(sources: Source[]): Source[] {
  const seen = new Set<string>();
  return sources.filter((s) => {
    const h = host(s.url);
    if (!h || seen.has(h)) return false;
    seen.add(h);
    return true;
  });
}

export type Backing = { official: boolean; count: number; label: string | null };

/** How a news item is labelled: official, confirmed by N outlets, or one source only. */
export function backing(sources: Source[]): Backing {
  const list = outlets(sources);
  if (list.some((s) => isOfficial(s.url))) return { official: true, count: list.length, label: null };
  if (list.length >= 2) return { official: false, count: list.length, label: `Confirmed by ${list.length} sources` };
  return { official: false, count: list.length, label: list.length === 1 ? `One source: ${list[0].name}` : null };
}

/** Metres between two points (haversine). */
export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** A single-source report counts as impactful within this distance of a stay or a planned entry. */
export const IMPACT_RADIUS_M = 2000;

/** Stays tonight and tomorrow night and entries planned today or tomorrow, with a map position. */
export function impactPoints(entries: BEntry[], date: string): { lat: number; lng: number; title: string }[] {
  const days = [date, addDays(date, 1)];
  return entries
    .filter((e) => planned(e) && e.latitude != null && e.longitude != null)
    .filter((e) => (e.stay ? days.some((d) => coversNight(e.stay!, d)) : dayPlan([e], days[0]).length > 0 || dayPlan([e], days[1]).length > 0))
    .map((e) => ({ lat: e.latitude!, lng: e.longitude!, title: e.stay?.accommodation_name || e.title }));
}

/** The nearest stay or plan within the impact radius of a position, or null. */
export function nearestImpact(points: { lat: number; lng: number; title: string }[], at: { lat: number; lng: number } | null): { title: string; metres: number } | null {
  if (!at) return null;
  let best: { title: string; metres: number } | null = null;
  for (const p of points) {
    const m = metresBetween(p, at);
    if (m <= IMPACT_RADIUS_M && (!best || m < best.metres)) best = { title: p.title, metres: m };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// The briefing as stored and shown
// ---------------------------------------------------------------------------------------------

export type BItem = { text: string; sources?: Source[]; label?: string | null; ai: boolean; time?: string | null; fixed?: boolean };
export type BSection = { key: string; title: string; items: BItem[] };
export type AskHotel = { en: string; local: string; language: string };
export type BriefingBody = { kind: BriefingKind; forDate: string; place: string | null; sections: BSection[]; askHotel: AskHotel | null };

/** What Claude returns for one news, weather or advice line (its wording only). */
export type ClaudeItem = { text: string; sources: Source[]; lat?: number | null; lng?: number | null };
export type ClaudeDaily = { attention: ClaudeItem[]; weather: ClaudeItem[]; news: ClaudeItem[]; else: ClaudeItem[]; standing?: ClaudeItem[]; askHotel: AskHotel | null };
export type ClaudeWeekly = { places: ClaudeItem[]; season: ClaudeItem[]; events: ClaudeItem[]; advice: ClaudeItem[]; else: ClaudeItem[]; standing?: ClaudeItem[] };

const cleanSources = (s: unknown): Source[] =>
  Array.isArray(s) ? s.filter((x): x is Source => !!x && typeof x.name === 'string' && typeof x.url === 'string' && /^https:\/\//.test(x.url)).slice(0, 6) : [];

const aiItem = (c: ClaudeItem, label: string | null): BItem => ({ text: c.text.trim(), sources: cleanSources(c.sources), label, ai: true });

const UNCONFIRMED = /^unconfirmed reports?\b/i;

/**
 * Sort Claude's "needs attention" items by the rules: official or confirmed items stay; a
 * single-source report stays only when it is near a stay or plan today or tomorrow (worded
 * "Unconfirmed reports of …"), otherwise it moves to "Anything else" as "Reported by one source".
 */
export function sortAttention(items: ClaudeItem[], points: { lat: number; lng: number; title: string }[]): { attention: BItem[]; demoted: BItem[] } {
  const attention: BItem[] = [];
  const demoted: BItem[] = [];
  for (const c of items) {
    if (!c?.text?.trim()) continue;
    const b = backing(cleanSources(c.sources));
    if (b.official || b.count >= 2) {
      attention.push(aiItem(c, b.label));
      continue;
    }
    const at = typeof c.lat === 'number' && typeof c.lng === 'number' ? { lat: c.lat, lng: c.lng } : null;
    const near = nearestImpact(points, at);
    if (near && b.count === 1) {
      const text = UNCONFIRMED.test(c.text.trim()) ? c.text.trim() : `Unconfirmed reports: ${c.text.trim()}`;
      attention.push({ ...aiItem(c, b.label), text: `${text} (${(near.metres / 1000).toFixed(1)} km from ${near.title})` });
    } else if (b.count === 1) demoted.push(aiItem(c, 'Reported by one source'));
  }
  return { attention, demoted };
}

/** A section with nothing to say is left out entirely (owner, Dec 14, 2026). */
const section = (key: string, title: string, items: BItem[]): BSection[] => (items.length ? [{ key, title, items }] : []);

const newsItems = (list: ClaudeItem[] | undefined, max: number) =>
  (list ?? [])
    .filter((c) => c?.text?.trim())
    .slice(0, max)
    .map((c) => {
      const b = backing(cleanSources(c.sources));
      return aiItem(c, b.official ? null : b.count >= 2 ? b.label : b.count === 1 ? 'Reported by one source' : null);
    });

const STANDING = /\b(e-?visas?|visas?|passports?|entry requirements?|arrival (card|form)s?|vaccinations?|travel insurance)\b/i;
const CHANGED = /^(changed|new)\b/i;

/**
 * What a traveller needs to know once (visas, entry rules, the standing travel advice) goes to the
 * bottom (change request 108), wherever Claude put it. Only a change stays where it is.
 */
export function splitStanding<K extends string>(lists: Record<K, ClaudeItem[] | undefined>, standing: ClaudeItem[] | undefined): { lists: Record<K, ClaudeItem[]>; standing: ClaudeItem[] } {
  const low = [...(standing ?? [])];
  const out = {} as Record<K, ClaudeItem[]>;
  for (const k of Object.keys(lists) as K[]) {
    out[k] = (lists[k] ?? []).filter((c) => {
      const text = c?.text?.trim() ?? '';
      if (!STANDING.test(text) || CHANGED.test(text)) return true;
      low.push(c);
      return false;
    });
  }
  const seen = new Set<string>();
  return { lists: out, standing: low.filter((c) => c?.text?.trim() && !seen.has(c.text.trim().toLowerCase()) && !!seen.add(c.text.trim().toLowerCase())) };
}

// Air quality (change request 109): the day's forecast index, worded by code. The US index, whose
// levels and advice are the ones most apps show.
export type Air = { place: string; aqi: number };
export const AIR_SOURCE: Source = { name: 'Open-Meteo (CAMS)', url: 'https://open-meteo.com/en/docs/air-quality-api' };

export function airLevel(aqi: number): { word: string; advice: string | null } {
  if (aqi <= 50) return { word: 'good', advice: null };
  if (aqi <= 100) return { word: 'moderate', advice: null };
  if (aqi <= 150) return { word: 'unhealthy for sensitive people', advice: 'Take it easier outdoors if you have asthma, or lung or heart trouble.' };
  if (aqi <= 200) return { word: 'unhealthy', advice: 'Cut down on long or hard effort outdoors; a well-fitting N95 or KF94 mask helps.' };
  if (aqi <= 300) return { word: 'very unhealthy', advice: 'Stay indoors where you can, and wear an N95 or KF94 mask outside.' };
  return { word: 'hazardous', advice: 'Stay indoors with the windows closed, and wear an N95 or KF94 mask if you must go out.' };
}

export const airLine = (a: Air): string => {
  const l = airLevel(a.aqi);
  return [`${a.place}, air quality: up to ${Math.round(a.aqi)} today (US index), ${l.word}.`, l.advice].filter(Boolean).join(' ');
};

/** The highest hourly index between 07:00 and 22:00 of a date, from Open-Meteo's answer. */
export function airPeak(data: unknown, date: string): number | null {
  const h = (data as { hourly?: { time?: unknown; us_aqi?: unknown } } | null)?.hourly;
  if (!Array.isArray(h?.time) || !Array.isArray(h.us_aqi)) return null;
  const values = h.us_aqi as unknown[];
  const day = (h.time as unknown[]).flatMap((t, i) => (typeof t === 'string' && t.slice(0, 10) === date && t.slice(11, 13) >= '07' && t.slice(11, 13) <= '22' && typeof values[i] === 'number' ? [values[i] as number] : []));
  return day.length ? Math.max(...day) : null;
}

export function buildDaily(args: { air?: Air[]; forDate: string; place: string | null; entries: BEntry[]; homeZone: string; claude: ClaudeDaily | null }): BriefingBody {
  const { forDate, entries, claude } = args;
  const plan = dayPlan(entries, forDate).map<BItem>((p) => ({ text: p.text, time: p.time, fixed: p.fixed, ai: false }));
  const due = deadlinesWithin(entries, forDate, 7, args.homeZone).map<BItem>((d) => ({ text: `${shortDate(d.date)}: ${d.text}`, ai: false }));
  const { lists, standing } = splitStanding({ attention: claude?.attention, news: claude?.news, else: claude?.else }, claude?.standing);
  const sorted = sortAttention(lists.attention, impactPoints(entries, forDate));
  const weather = [
    ...(claude?.weather ?? []).filter((c) => c?.text?.trim()).map((c) => aiItem(c, null)),
    ...(args.air ?? []).map<BItem>((a) => ({ text: airLine(a), sources: [AIR_SOURCE], ai: false })),
  ];
  return {
    kind: 'daily',
    forDate,
    place: args.place,
    sections: [
      ...section('attention', 'Needs attention', sorted.attention),
      ...section('plan', "Today's plan", plan),
      ...section('weather', args.air?.length ? 'Weather and air quality' : 'Weather', weather),
      ...section('deadlines', 'Deadlines and payments', due),
      ...section('news', 'Local news', newsItems(lists.news, 3)),
      ...section('else', 'Anything else to know', [...newsItems(lists.else, 5), ...sorted.demoted]),
      ...section('standing', 'Standing reminders', newsItems(standing, 6)),
    ],
    askHotel: sorted.attention.some((i) => i.label?.startsWith('One source')) && claude?.askHotel?.en && claude.askHotel.local ? claude.askHotel : null,
  };
}

export function buildWeekly(args: { forDate: string; trip: BTrip; entries: BEntry[]; claude: ClaudeWeekly | null }): BriefingBody {
  const { forDate, trip, entries, claude } = args;
  const due = deadlinesWithin(entries, forDate, 28, trip.home_time_zone).map<BItem>((d) => ({ text: `${shortDate(d.date)}: ${d.text}`, ai: false }));
  const { lists, standing } = splitStanding({ places: claude?.places, events: claude?.events, advice: claude?.advice, else: claude?.else }, claude?.standing);
  const gaps = planningGaps(trip, entries).map<BItem>((text) => ({ text, ai: false }));
  return {
    kind: 'weekly',
    forDate,
    place: null,
    sections: [
      ...section('places', 'Places on the trip', newsItems(lists.places, 8)),
      ...section('season', 'Weather, air and season', newsItems(claude?.season, 4)),
      ...section('events', 'Holidays, festivals and events', newsItems(lists.events, 6)),
      ...section('advice', 'Official advice', newsItems(lists.advice, 4)),
      ...section('deadlines', 'Deadlines and payments', due),
      ...section('gaps', 'Planning gaps', gaps),
      ...section('else', 'Anything else to know', newsItems(lists.else, 4)),
      ...section('standing', 'Standing reminders', newsItems(standing, 6)),
    ],
    askHotel: null,
  };
}

/** The headline for the notification: the first thing needing attention, else the plan. */
export function headline(body: BriefingBody, tripName: string): { title: string; body: string } {
  const title = body.kind === 'weekly' ? `Weekly briefing: ${tripName}` : `Daily briefing${body.place ? `: ${body.place}` : ''}`;
  const attention = body.sections.find((s) => s.key === 'attention')?.items[0]?.text;
  const plan = body.sections.find((s) => s.key === 'plan')?.items.length ?? 0;
  const text = attention ?? (plan ? `${plan} ${plan === 1 ? 'thing' : 'things'} planned today` : body.kind === 'weekly' ? 'News, weather and planning for the trip' : 'Your day');
  return { title, body: text.length > 170 ? `${text.slice(0, 167)}…` : text };
}

/** Plain text for Copy and Share: everything the briefing shows, deadlines and payments too (owner, Jan 1, 2027). */
export function briefingText(body: BriefingBody, heading: string): string {
  const lines = [heading, ''];
  for (const s of body.sections) {
    lines.push(s.title.toUpperCase());
    for (const i of s.items) {
      const time = i.time ? `${i.fixed === false ? '~' : ''}${i.time} ` : '';
      const label = i.label ? ` (${i.label})` : '';
      const link = i.sources?.[0]?.url ? ` ${i.sources[0].url}` : '';
      lines.push(`• ${time}${i.text}${label}${link}`);
    }
    lines.push('');
  }
  if (body.askHotel) lines.push('ASK THE HOTEL', body.askHotel.en, body.askHotel.local, '');
  if (body.sections.some((s) => s.items.some((i) => i.ai))) lines.push('News, weather and advice summaries are written by AI; check the links.');
  return lines.join('\n').trim();
}
