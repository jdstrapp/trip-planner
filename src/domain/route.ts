// Day route (Phase 5, FR-10): the stops of a day in time order, numbered, between the hotel
// you woke up in and tonight's hotel, and how each leg is travelled. Plain deterministic code:
// travel times come from the maps function, never from AI.
import type { Entry } from '@/data/models';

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

export type Stop = {
  entry: Entry;
  /** "H" for the hotel at the start or end of the day, else 1, 2, 3… */
  mark: string;
  role: 'start' | 'stop' | 'end';
};

/**
 * The day's stops: the hotel you woke up in, then the day's timed entries in time order, then
 * tonight's hotel. Rides and flights are legs themselves, not stops; untimed entries have no
 * place in the order and are left out (the day page lists them).
 */
export function routeStops(opts: {
  entries: Entry[];
  startHotel: Entry | null;
  endHotel: Entry | null;
  /** Minutes after midnight on this day, or null when the entry has no time that day. */
  timeOf: (e: Entry) => number | null;
}): Stop[] {
  const timed = opts.entries
    .filter((e) => !e.transport && !e.archived_at)
    .map((e) => ({ e, t: opts.timeOf(e) }))
    .filter((x): x is { e: Entry; t: number } => x.t !== null)
    .sort((a, b) => a.t - b.t || a.e.title.localeCompare(b.e.title))
    .map((x) => x.e);
  const list: { entry: Entry; role: Stop['role'] }[] = [];
  const push = (entry: Entry, role: Stop['role']) => {
    if (list.length && list[list.length - 1].entry.id === entry.id) return; // no leg from a place to itself
    list.push({ entry, role });
  };
  if (opts.startHotel) push(opts.startHotel, 'start');
  for (const e of timed) push(e, 'stop');
  if (opts.endHotel) push(opts.endHotel, 'end');
  let n = 0;
  return list.map((s) => ({ ...s, mark: s.entry.stay ? 'H' : String(++n) }));
}

export type LegPlan =
  | { kind: 'skip'; reason: string }
  | { kind: 'fetch'; from: Entry; to: Entry; override: LegMode | null };

/** What to do for the leg between two stops: approximate or missing pins give no travel time. */
export function legPlan(from: Entry, to: Entry): LegPlan {
  const a = pinState(from);
  const b = pinState(to);
  if (a === 'missing' || b === 'missing') return { kind: 'skip', reason: 'No travel time: a stop is not on the map yet.' };
  if (a === 'approximate' || b === 'approximate') return { kind: 'skip', reason: 'No travel time: a pin is only approximate.' };
  return { kind: 'fetch', from, to, override: legOverride(to) };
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

export function legText(minutes: number, mode: LegMode): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const time = h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
  const how = { walk: 'walk', transit: 'by transit', ride: 'by ride', drive: 'drive' }[mode];
  return `${time} ${how}`;
}
