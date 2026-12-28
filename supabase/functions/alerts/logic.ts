// Plain code for the `alerts` function (V3.3): reading the official feeds, matching items to the
// trip by place and date, naming the affected entries, and building push messages. Overlap in
// place and time is worked out here, never by AI (docs/14 §8 "What counts as relevant").
// Tested in tests/alerts.test.ts.
import { addDays, metresBetween, wallClock, type BEntry, type BTrip } from '../../../src/domain/briefing.ts';

export const USGS_FEED = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson';
export const GDACS_FEED = 'https://www.gdacs.org/xml/rss.xml';
export const ADVICE_FEED = 'https://data.international.gc.ca/travel-voyage/index-updated.json';
export const EXPO_PUSH = 'https://exp.host/--/api/v2/push/send';

export type Severity = 'information' | 'advisory' | 'warning';
export type FeedItem = {
  source: 'usgs' | 'gdacs';
  key: string;
  category: 'hazard' | 'weather';
  title: string;
  url: string;
  lat: number;
  lng: number;
  from: string; // ISO
  to: string; // ISO
  /** How far from a planned place it can matter, in metres. */
  radius: number;
  severity: Severity;
  credit: string;
};

// ---------------------------------------------------------------------------------------------
// Feeds
// ---------------------------------------------------------------------------------------------

/** USGS earthquakes of magnitude 4.5 and up in the past day. Public domain. */
export function usgsItems(json: unknown): FeedItem[] {
  const features = (json as { features?: any[] })?.features ?? [];
  const out: FeedItem[] = [];
  for (const f of features) {
    const p = f?.properties ?? {};
    const [lng, lat] = f?.geometry?.coordinates ?? [];
    const mag = Number(p.mag);
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(mag) || typeof p.time !== 'number') continue;
    const at = new Date(p.time).toISOString();
    const tsunami = p.tsunami === 1;
    out.push({
      source: 'usgs',
      key: String(f.id ?? p.code),
      category: 'hazard',
      title: `Magnitude ${mag.toFixed(1)} earthquake: ${p.place ?? 'location not given'}${tsunami ? ' (tsunami possible)' : ''}`,
      url: typeof p.url === 'string' ? p.url : 'https://earthquake.usgs.gov/',
      lat,
      lng,
      from: at,
      to: at,
      radius: tsunami ? 1_000_000 : mag >= 7 ? 500_000 : mag >= 6 ? 300_000 : mag >= 5 ? 150_000 : 75_000,
      severity: tsunami || mag >= 6 ? 'warning' : mag >= 5 ? 'advisory' : 'information',
      credit: 'USGS',
    });
  }
  return out;
}

const tag = (xml: string, name: string) => {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim() : null;
};
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

const GDACS_KIND: Record<string, { category: 'hazard' | 'weather'; word: string }> = {
  EQ: { category: 'hazard', word: 'Earthquake' },
  TC: { category: 'weather', word: 'Tropical cyclone' },
  FL: { category: 'weather', word: 'Flood' },
  VO: { category: 'hazard', word: 'Volcano' },
  DR: { category: 'weather', word: 'Drought' },
  WF: { category: 'hazard', word: 'Wildfire' },
  TS: { category: 'hazard', word: 'Tsunami' },
};

/** GDACS disaster alerts (EU Joint Research Centre; CC BY 4.0, credit GDACS). Drought is left out. */
export function gdacsItems(xml: string): FeedItem[] {
  const out: FeedItem[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const type = tag(it, 'gdacs:eventtype') ?? '';
    const kind = GDACS_KIND[type];
    if (!kind || type === 'DR' || tag(it, 'gdacs:iscurrent') === 'false') continue;
    const lat = Number(tag(it, 'geo:lat'));
    const lng = Number(tag(it, 'geo:long'));
    const level = tag(it, 'gdacs:alertlevel') ?? 'Green';
    const fromRaw = new Date(tag(it, 'gdacs:fromdate') ?? '');
    const toRaw = new Date(tag(it, 'gdacs:todate') ?? '');
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Number.isNaN(fromRaw.getTime()) || Number.isNaN(toRaw.getTime())) continue;
    const from = fromRaw.toISOString();
    const id = tag(it, 'gdacs:eventid') ?? tag(it, 'guid') ?? '';
    const episode = tag(it, 'gdacs:episodeid') ?? '';
    out.push({
      source: 'gdacs',
      // A new episode with a higher level is a new item; the same episode is not repeated.
      key: `${type}${id}-${level}`,
      category: kind.category,
      title: decode(tag(it, 'title') ?? `${level} ${kind.word.toLowerCase()} alert`),
      url: decode(tag(it, 'link') ?? 'https://www.gdacs.org/'),
      lat,
      lng,
      from,
      to: toRaw.toISOString(),
      radius: level === 'Red' ? 500_000 : level === 'Orange' ? 300_000 : 100_000,
      severity: level === 'Red' ? 'warning' : level === 'Orange' ? 'advisory' : 'information',
      credit: episode ? `GDACS (episode ${episode})` : 'GDACS',
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Matching to the trip
// ---------------------------------------------------------------------------------------------

export type WatchPoint = { entryId: string; title: string; lat: number; lng: number; first: string; last: string };

const planned = (e: BEntry) => !e.archived_at && (e.stage === 'planned' || e.stage === 'done');

/** Planned entries with a map position, and the local dates they cover. */
export function watchPoints(entries: BEntry[]): WatchPoint[] {
  const out: WatchPoint[] = [];
  for (const e of entries) {
    if (!planned(e) || e.latitude == null || e.longitude == null || e.breakfast_of) continue;
    let first: string | null = null;
    let last: string | null = null;
    if (e.stay) {
      first = e.stay.check_in_day;
      last = addDays(e.stay.check_in_day, e.stay.nights);
    } else if (e.transport?.departure_at && e.transport.departure_time_zone) {
      first = last = wallClock(new Date(e.transport.departure_at), e.transport.departure_time_zone).date;
    } else if (e.start_at && e.start_time_zone) {
      first = last = wallClock(new Date(e.start_at), e.start_time_zone).date;
    }
    if (first && last) out.push({ entryId: e.id, title: e.stay?.accommodation_name || e.title, lat: e.latitude, lng: e.longitude, first, last });
  }
  return out;
}

/** Days after an event during which it can still affect plans (aftershocks, flooding, closures). */
export const AFTER_DAYS = 3;

/**
 * The planned entries an item touches: within its radius, on dates from a day before the item
 * starts to a few days after it ends. Watching only looks ahead from today.
 */
export function affected(item: FeedItem, points: WatchPoint[], today: string): WatchPoint[] {
  const start = addDays(item.from.slice(0, 10), -1);
  const end = addDays(item.to.slice(0, 10), AFTER_DAYS);
  return points.filter((p) => p.last >= today && p.last >= start && p.first <= end && metresBetween(p, item) <= item.radius);
}

/** "Hanoi Old Quarter Hotel, Feb 16; Lunch at Bun Cha, Feb 17": names and dates, by code. */
export function affectedText(points: WatchPoint[]): string {
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return points
    .slice(0, 6)
    .map((p) => `${p.title}, ${p.first === p.last ? day(p.first) : `${day(p.first)} to ${day(p.last)}`}`)
    .join('; ')
    .concat(points.length > 6 ? `; and ${points.length - 6} more` : '');
}

/** An official warning or advisory that touches a planned entry sends a push (§8 "Urgent alert"). */
export const pushesFor = (severity: Severity, touched: number) => touched > 0 && severity !== 'information';

// ---------------------------------------------------------------------------------------------
// Canada's travel advice (official open data)
// ---------------------------------------------------------------------------------------------

export type Advice = { iso: string; name: string; level: number; text: string; regional: boolean; updated: string; updateType: string; slug: string };

const ALIASES: Record<string, string> = { 'viet nam': 'vietnam', usa: 'united states', 'u.s.': 'united states', uk: 'united kingdom', 'great britain': 'united kingdom', england: 'united kingdom', scotland: 'united kingdom', korea: 'south korea', czechia: 'czech republic', burma: 'myanmar', holland: 'netherlands' };
const norm = (s: string) => {
  const n = s.trim().toLowerCase().replace(/^the\s+/, '');
  return ALIASES[n] ?? n;
};

/** Canada's advice for each country of the trip (by the places' country names). */
export function adviceFor(json: unknown, countries: string[]): Advice[] {
  const data = (json as { data?: Record<string, any> })?.data ?? {};
  const wanted = new Set(countries.filter(Boolean).map(norm));
  const out: Advice[] = [];
  for (const c of Object.values(data)) {
    const names = [c?.['country-eng'], c?.eng?.name].filter((x): x is string => typeof x === 'string').map(norm);
    if (!names.some((n) => wanted.has(n))) continue;
    out.push({
      iso: String(c['country-iso']),
      name: String(c?.eng?.name ?? c['country-eng']),
      level: Number(c['advisory-state'] ?? 0),
      text: String(c?.eng?.['advisory-text'] ?? ''),
      regional: c['has-regional-advisory'] === 1,
      updated: String(c?.['date-published']?.date ?? ''),
      updateType: String(c['recent-updates-type'] ?? ''),
      slug: String(c?.eng?.['url-slug'] ?? ''),
    });
  }
  return out;
}

export type AdviceChange = { advice: Advice; kind: 'level' | 'update'; before: { level: number; regional: boolean } | null };

/**
 * What changed since the last check. A new level or a new regional advisory is a change to the
 * official advice (pushes); any other new update is listed only. The first check records the
 * current advice without alerting.
 */
export function adviceChanges(now: Advice[], stored: Record<string, { level: number; regional: boolean; updated: string }>): AdviceChange[] {
  const out: AdviceChange[] = [];
  for (const a of now) {
    const before = stored[a.iso];
    if (!before) continue;
    if (before.level !== a.level || before.regional !== a.regional) out.push({ advice: a, kind: 'level', before: { level: before.level, regional: before.regional } });
    else if (before.updated !== a.updated && !/editorial/i.test(a.updateType)) out.push({ advice: a, kind: 'update', before: null });
  }
  return out;
}

export const adviceUrl = (a: Advice) => `https://travel.gc.ca/destinations/${a.slug}`;

// ---------------------------------------------------------------------------------------------
// Push messages (Expo push service)
// ---------------------------------------------------------------------------------------------

export type PushData = { type: 'briefing' | 'alert' | 'test'; trip_id?: string; id?: string };

// _contentAvailable wakes the app for a moment, so its widget gets the mark (change request 88).
export function pushMessages(tokens: string[], title: string, body: string, data: PushData) {
  return tokens.map((to) => ({ to, title, body, data, sound: 'default' as const, priority: 'high' as const, _contentAvailable: true }));
}

/** The push addresses Expo says are gone (the app was removed or notifications turned off). */
export function deadTokens(tokens: string[], response: unknown): string[] {
  const tickets = (response as { data?: { status?: string; details?: { error?: string } }[] })?.data ?? [];
  return tickets.map((t, i) => (t?.status === 'error' && t.details?.error === 'DeviceNotRegistered' ? tokens[i] : null)).filter((t): t is string => !!t);
}

/** Today in the trip's home zone, the date watching looks ahead from. */
export const homeToday = (trip: BTrip, now: Date) => wallClock(now, trip.home_time_zone).date;
