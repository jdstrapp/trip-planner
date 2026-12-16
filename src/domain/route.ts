// Day route (Phase 5, FR-10): the stops of a day in time order, numbered, between the hotel
// you woke up in and tonight's hotel, and how each leg is travelled. Plain deterministic code:
// travel times and distances come from the maps function (or a straight line for a booked
// ride, train or flight), never from AI.
import type { Entry } from '@/data/models';
import { metresBetween, SAME_SPOT_M } from './addressCheck';

export type LegMode = 'walk' | 'transit' | 'ride' | 'drive';
/** A place's way of getting around when a walk is too long (owner can change it per place). */
export type PlaceMode = Exclude<LegMode, 'walk'>;

export const LEG_MODES: { value: LegMode; label: string }[] = [
  { value: 'walk', label: 'Walk' },
  { value: 'transit', label: 'Transit' },
  { value: 'ride', label: 'Ride' },
  { value: 'drive', label: 'Drive' },
];
export const PLACE_MODES = LEG_MODES.filter((m) => m.value !== 'walk') as { value: PlaceMode; label: string }[];
export const DEFAULT_PLACE_MODE: PlaceMode = 'transit';
/** Walk a leg of this many minutes or less (05-feature-specification §6). */
export const WALK_LIMIT_MIN = 60;

export type PinState = 'exact' | 'approximate' | 'missing';
export const pinState = (e: Pick<Entry, 'pin_status' | 'latitude' | 'longitude'>): PinState =>
  e.latitude == null || e.longitude == null || e.pin_status === 'missing' ? 'missing' : e.pin_status === 'approximate' ? 'approximate' : 'exact';

/** Where a stop is on the map: from the entry's own pin, or a looked-up airport or station. */
export type StopPin = { lat: number; lng: number; pin: PinState } | null;

export type Stop = {
  /** Unique within the day: the entry id, plus ":from" / ":to" for the two ends of a ride or flight. */
  key: string;
  entry: Entry;
  /** "H" for a hotel, "✈" for an airport, "▸" for another station or pick-up, else 1, 2, 3… */
  mark: string;
  role: 'start' | 'stop' | 'end';
  kind: 'hotel' | 'stop' | 'from' | 'to';
  title: string;
  at: StopPin;
  /** A booked ride with no From or To of its own that takes you to this stop (an airport transfer). */
  via?: Entry;
};

const pinOfEntry = (e: Entry): StopPin => {
  const s = pinState(e);
  return s === 'missing' ? null : { lat: e.latitude!, lng: e.longitude!, pin: s };
};

/** What to look up on the map for one end of a ride, train or flight ("TPE" becomes "TPE airport"). */
export function transportQuery(text: string | null | undefined, mode: string): string | null {
  const q = (text ?? '').trim();
  if (!q) return null;
  if (mode === 'flight') {
    // "Taipei (TPE)" is searched as "TPE Taipei airport": the code picks the right one of a city's airports.
    const code = /\(([A-Z]{3})\)/.exec(q)?.[1];
    const rest = q.replace(/\(([A-Z]{3})\)/, '').trim();
    const text = code ? `${code} ${rest}`.trim() : q;
    return /airport/i.test(text) ? text : `${text} airport`;
  }
  if (mode === 'train') return /station|\bga\b/i.test(q) ? q : `${q} station`;
  if (mode === 'bus') return /station|terminal|stop|bến xe/i.test(q) ? q : `${q} bus station`;
  if (mode === 'ferry') return /terminal|pier|port|harbou?r|jetty|wharf|bến/i.test(q) ? q : `${q} ferry terminal`;
  return q;
}

/**
 * The day's stops: the hotel you woke up in, then the day's timed entries in time order, then
 * tonight's hotel. A ride, train or flight adds its two ends (departure and arrival) at their
 * times. Untimed entries have no place in the order and are left out (the day page lists them).
 */
export function routeStops(opts: {
  entries: Entry[];
  startHotel: Entry | null;
  endHotel: Entry | null;
  /** Minutes after midnight on this day, or null when the entry has no time that day. */
  timeOf: (e: Entry) => number | null;
  /** For a ride, train or flight: departure and arrival minutes on this day (null if not this day). */
  transportTimes?: (e: Entry) => { dep: number | null; arr: number | null };
  /** Looked-up pins for the two ends of a ride, train or flight. */
  endpoint?: (e: Entry, end: 'from' | 'to') => StopPin;
}): Stop[] {
  type Item = { t: number; stop: Omit<Stop, 'mark' | 'role'> };
  const items: Item[] = [];
  const rides: { t: number; entry: Entry }[] = [];
  for (const e of opts.entries) {
    if (e.archived_at) continue;
    if (e.transport) {
      const times = opts.transportTimes?.(e) ?? { dep: null, arr: null };
      const tr = e.transport;
      // No From or To (e.g. "Airport transfer"): it is the booked way to the next stop.
      if (!tr.origin?.trim() && !tr.destination?.trim()) {
        if (times.dep !== null) rides.push({ t: times.dep, entry: e });
        continue;
      }
      if (times.dep !== null)
        items.push({ t: times.dep, stop: { key: `${e.id}:from`, entry: e, kind: 'from', title: tr.origin || `${e.title} (departure)`, at: opts.endpoint?.(e, 'from') ?? null } });
      if (times.arr !== null)
        items.push({ t: times.arr, stop: { key: `${e.id}:to`, entry: e, kind: 'to', title: tr.destination || `${e.title} (arrival)`, at: opts.endpoint?.(e, 'to') ?? null } });
      continue;
    }
    const t = opts.timeOf(e);
    if (t !== null) items.push({ t, stop: { key: e.id, entry: e, kind: e.stay ? 'hotel' : 'stop', title: e.title, at: pinOfEntry(e) } });
  }
  items.sort((a, b) => a.t - b.t || a.stop.title.localeCompare(b.stop.title));
  let endVia: Entry | undefined;
  for (const r of rides) {
    const next = items.find((x) => x.t >= r.t);
    if (next) next.stop = { ...next.stop, via: r.entry };
    else if (opts.endHotel) endVia = r.entry;
  }
  const list: { stop: Omit<Stop, 'mark' | 'role'>; role: Stop['role'] }[] = [];
  const push = (stop: Omit<Stop, 'mark' | 'role'>, role: Stop['role']) => {
    if (list.length && list[list.length - 1].stop.key === stop.key) return; // no leg from a place to itself
    list.push({ stop, role });
  };
  const hotel = (e: Entry) => ({ key: e.id, entry: e, kind: 'hotel' as const, title: e.title, at: pinOfEntry(e) });
  if (opts.startHotel) push(hotel(opts.startHotel), 'start');
  for (const x of items) push(x.stop, 'stop');
  if (opts.endHotel) push(hotel(opts.endHotel), 'end');
  if (endVia && list.length && list[list.length - 1].role === 'end') list[list.length - 1].stop = { ...list[list.length - 1].stop, via: endVia };
  let n = 0;
  return list.map(({ stop, role }) => ({
    ...stop,
    role,
    mark:
      stop.kind === 'hotel'
        ? 'H'
        : stop.kind === 'stop'
          ? String(++n)
          : stop.entry.transport?.transport_mode === 'flight'
            ? '✈'
            : '▸',
  }));
}

/**
 * Where a day starts: last night's hotel. With none (the first day), tonight's hotel, unless a
 * journey brings you there today: then the day starts with that journey (item 19). The day ends at
 * tonight's hotel, or, with no hotel tonight, at the last stop (an overnight train's station).
 */
export function dayStartHotel<T>(lastNight: T | null, tonight: T | null, journeyToday: boolean): T | null {
  return lastNight ?? (journeyToday ? null : tonight);
}

export type LegPlan =
  | { kind: 'skip'; reason: string }
  /** The booked ride, train or flight itself: its own times, no lookup. */
  | { kind: 'booked'; minutes: number | null }
  /** No travel: a ride, train or flight ends (or starts) where the next (or last) stop is. */
  | { kind: 'same' }
  /** `approx`: a pin is only approximate, so the time is an estimate and says so (owner, Dec 15, 2026). */
  | { kind: 'fetch'; override: LegMode | null; approx?: true };

const plainName = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Whether one end of a ride, train or flight is the same place as the stop beside it: the airport
 * transfer that ends at the hotel, then the hotel itself. Same name, or pins within SAME_SPOT_M.
 */
export function sameSpot(a: Stop, b: Stop): boolean {
  const end = (s: Stop) => s.kind === 'from' || s.kind === 'to';
  if (!end(a) && !end(b)) return false;
  if (plainName(a.title) && plainName(a.title) === plainName(b.title)) return true;
  return !!a.at && !!b.at && a.at.pin === 'exact' && b.at.pin === 'exact' && metresBetween(a.at, b.at) <= SAME_SPOT_M;
}

/** What to do for the leg between two stops: approximate or missing pins give no travel time. */
export function legPlan(from: Stop, to: Stop, bookedMinutes?: number | null): LegPlan {
  if (to.via || (from.kind === 'from' && to.kind === 'to' && from.entry.id === to.entry.id)) return { kind: 'booked', minutes: bookedMinutes ?? null };
  if (sameSpot(from, to)) return { kind: 'same' };
  if (!from.at || !to.at) return { kind: 'skip', reason: 'No travel time: a stop is not on the map yet.' };
  if (from.at.pin === 'approximate' || to.at.pin === 'approximate') return { kind: 'fetch', override: legOverride(to.entry), approx: true };
  return { kind: 'fetch', override: legOverride(to.entry) };
}

/** How a day's distance is grouped: the leg modes, then booked trains, buses, ferries and flights. */
export type DistanceKind = LegMode | 'train' | 'bus' | 'ferry' | 'flight';
const DISTANCE_ORDER: { kind: DistanceKind; label: string }[] = [
  ...LEG_MODES.map((m) => ({ kind: m.value as DistanceKind, label: m.label })),
  { kind: 'train', label: 'Train' },
  { kind: 'bus', label: 'Bus' },
  { kind: 'ferry', label: 'Ferry' },
  { kind: 'flight', label: 'Flight' },
];

/** The distance group of a booked ride, train or flight (a rental car counts as driving). */
export function bookedKind(mode: string | null | undefined): DistanceKind {
  return mode === 'flight' || mode === 'train' || mode === 'bus' || mode === 'ferry' ? mode : mode === 'rental_car' ? 'drive' : 'ride';
}

/** A day's distance by mode, in a fixed order, leaving out modes with nothing. */
export function distanceTotals(parts: { kind: DistanceKind; meters: number }[]): { kind: DistanceKind; label: string; meters: number }[] {
  return DISTANCE_ORDER.map((d) => ({ ...d, meters: parts.filter((p) => p.kind === d.kind).reduce((s, p) => s + p.meters, 0) })).filter((d) => d.meters > 0);
}

/**
 * The distance of each of a day's legs: the route's own distance, or for a booked ride, train or
 * flight the straight line between its two ends (so every total is approximate).
 */
export function dayDistanceParts(
  legs: { from: Stop; to: Stop; same?: boolean; booked: unknown; leg: { meters: number } | null; mode: LegMode | null }[],
): { kind: DistanceKind; meters: number }[] {
  const out: { kind: DistanceKind; meters: number }[] = [];
  for (const l of legs) {
    if (l.same) continue;
    if (l.booked) {
      if (l.from.at && l.to.at) out.push({ kind: bookedKind((l.to.via ?? l.to.entry).transport?.transport_mode), meters: metresBetween(l.from.at, l.to.at) });
    } else if (l.leg && l.mode) out.push({ kind: l.mode, meters: l.leg.meters });
  }
  return out;
}

/** "0.4 km", "3.2 km", "14 km", "1,180 km". */
export function kmText(meters: number): string {
  const km = meters / 1000;
  if (km < 10) return `${Math.max(0.1, Math.round(km * 10) / 10)} km`;
  return `${Math.round(km).toLocaleString('en-US')} km`;
}

/** The owner's choice for the leg arriving at this entry (kept in its extra details). */
export function legOverride(e: Entry): LegMode | null {
  const v = (e.custom_metadata as Record<string, unknown> | null)?.leg_mode;
  return v === 'walk' || v === 'transit' || v === 'ride' || v === 'drive' ? v : null;
}

/**
 * The mode for a leg: the owner's choice, else walking when it takes an hour or less, else the
 * place's mode. `walkMinutes` is null until the walking time is known (or when there is none).
 */
export function chooseMode(override: LegMode | null, walkMinutes: number | null, placeMode: PlaceMode | null): LegMode | null {
  if (override) return override;
  if (walkMinutes === null) return null;
  return walkMinutes <= WALK_LIMIT_MIN ? 'walk' : placeMode ?? DEFAULT_PLACE_MODE;
}

/** "45 min", "2 h", "3 h 05 min". */
export function durationText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? ` ${String(m).padStart(2, '0')} min` : ''}` : `${m} min`;
}

/** The text for a booked ride, train or flight leg: "Flight · 3 h 05 min". */
export function bookedText(mode: string | null | undefined, minutes: number | null): string {
  const what = mode === 'flight' ? 'Flight' : mode === 'train' ? 'Train' : mode === 'ferry' ? 'Ferry' : mode === 'bus' ? 'Bus' : 'Booked ride';
  return minutes ? `${what} · ${durationText(minutes)}` : what;
}

export function legText(minutes: number, mode: LegMode): string {
  const time = durationText(minutes);
  const how = { walk: 'walk', transit: 'by transit', ride: 'by ride', drive: 'drive' }[mode];
  return `${time} ${how}`;
}

// The distance helpers live with the address check, which the Claude connector also runs.
export { metresBetween, onePlace, SAME_SPOT_M } from './addressCheck';
