// The journal (V3.4, docs/14; owner decisions Dec 26, 2026): what you had, a photo, a note, a rating
// and when, kept with an entry. Plain code, tested in tests/journal.test.ts: which entry a moment
// belongs to, when a library photo was taken, and sending what was saved offline exactly once.
import type { Entry, EntryPayload } from '@/data/models';
import { metresBetween } from './route';
import { isValidTimeZone, localToUtc, utcToLocal } from './time';

type LatLng = { lat: number; lng: number };

/** What Claude said about the place (change request 92), kept beside your own note. Never edited: written by AI. */
export type About = {
  name: string;
  sure: 'sure' | 'likely' | 'unsure';
  text: string;
  sources: { name: string; url: string }[];
  asked_at: string;
};

export type Moment = {
  id: string;
  trip_id: string;
  entry_id: string | null;
  happened_at: string;
  time_zone: string;
  had: string | null;
  note: string | null;
  rating: number | null;
  latitude: number | null;
  longitude: number | null;
  /** Whether a photo was kept: on the iPhone it was added with, never on the server. */
  has_photo: boolean;
  ai_fields: Record<string, string>;
  /** Missing in a copy kept on the phone by an older version. */
  about?: About | null;
};

// ---------------------------------------------------------------------------------------------
// Which entry
// ---------------------------------------------------------------------------------------------

export type Match = { entry: Entry; metres: number | null; why: 'here' | 'plan' };

/** Close enough to be the same place, allowing for GPS between tall buildings. */
export const HERE_M = 150;
/** Shown as another choice up to here. */
export const NEAR_M = 500;
const PLAN_MIN = 90;

const pin = (e: Entry): LatLng | null => (e.latitude != null && e.longitude != null && e.pin_status !== 'missing' ? { lat: e.latitude, lng: e.longitude } : null);
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Minutes between the moment and an entry's planned start on the same local day; null when it has none. */
function minutesFromPlan(e: Entry, at: string): number | null {
  if (!e.start_at || !e.start_time_zone) return null;
  const plan = utcToLocal(e.start_at, e.start_time_zone);
  const now = utcToLocal(at, e.start_time_zone);
  return plan.date === now.date ? Math.abs(minutesOf(plan.time) - minutesOf(now.time)) : null;
}

/**
 * The trip's entries a moment may belong to, best first. Where you are decides; an entry planned
 * around this time counts as a little closer. With no position, only the plan can match. The first
 * is proposed only if it is really here (or on now); the owner always confirms.
 */
export function matches(entries: Entry[], at: LatLng | null, happenedAt: string): { best: Match | null; others: Match[] } {
  const list: (Match & { score: number })[] = [];
  for (const e of entries) {
    if (e.archived_at || e.stay || e.transport || e.breakfast_of) continue;
    const p = pin(e);
    const metres = at && p ? metresBetween(at, p) : null;
    const off = minutesFromPlan(e, happenedAt);
    const onNow = off != null && off <= PLAN_MIN;
    if (metres != null && metres <= NEAR_M) list.push({ entry: e, metres, why: metres <= HERE_M ? 'here' : 'plan', score: metres - (onNow ? 100 : 0) });
    else if (metres == null && onNow) list.push({ entry: e, metres: null, why: 'plan', score: HERE_M + off });
  }
  list.sort((a, b) => a.score - b.score || a.entry.title.localeCompare(b.entry.title));
  const plain = list.map(({ entry, metres, why }): Match => ({ entry, metres, why }));
  const i = plain.findIndex((m) => m.why === 'here' || m.metres == null);
  // Only the closest one is proposed; a farther "here" behind a nearer plan is still a choice.
  const best = i === 0 ? plain[0] : null;
  return { best, others: (best ? plain.slice(1) : plain).slice(0, 5) };
}

// ---------------------------------------------------------------------------------------------
// When and where a library photo was taken (its EXIF data, read on the phone)
// ---------------------------------------------------------------------------------------------

type Exif = Record<string, unknown> | null | undefined;

/** The instant a photo was taken: its own offset when it has one, else the zone given. */
export function takenAt(exif: Exif, zone: string): string | null {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/.exec(String(exif?.DateTimeOriginal ?? ''));
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  const time = `${m[4]}:${m[5]}`;
  const offset = /^[+-]\d{2}:\d{2}$/.exec(String(exif?.OffsetTimeOriginal ?? ''))?.[0];
  if (offset) {
    const at = new Date(`${date}T${time}:00${offset}`);
    return Number.isNaN(at.getTime()) ? null : at.toISOString();
  }
  if (Number.isNaN(Date.parse(`${date}T${time}:00Z`)) || !isValidTimeZone(zone)) return null;
  return localToUtc(date, time, zone);
}

/** Where a photo was taken, when it says so. */
export function takenWhere(exif: Exif): LatLng | null {
  const lat = Number(exif?.GPSLatitude ?? NaN);
  const lng = Number(exif?.GPSLongitude ?? NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  const sign = (ref: unknown, negative: string) => (String(ref ?? '').toUpperCase().startsWith(negative) ? -1 : 1);
  const at = { lat: lat < 0 ? lat : lat * sign(exif?.GPSLatitudeRef, 'S'), lng: lng < 0 ? lng : lng * sign(exif?.GPSLongitudeRef, 'W') };
  return Math.abs(at.lat) <= 90 && Math.abs(at.lng) <= 180 ? at : null;
}

// ---------------------------------------------------------------------------------------------
// Sending: saved on the phone first, then to the trip when there is a connection
// ---------------------------------------------------------------------------------------------

/** What marking an entry Done changes; the time only for an entry that had none. */
export type Finish = { when: { start_at: string; start_time_zone: string; day_id: string | null } | null };
export type Queued = {
  owner_id: string;
  moment: Moment;
  /** A place that was not on the trip: made first. Its custom_metadata carries the moment's id. */
  newEntry: EntryPayload | null;
  finish: Finish | null;
};

/** custom_metadata key on an entry made from the journal: the moment's id, so a retry finds it. */
export const JOURNAL_KEY = 'journal_id';

/** Done, and the time and day when the entry had none. Null when it is already Done. */
export function finishFor(e: Entry, m: Pick<Moment, 'happened_at' | 'time_zone'>, days: { id: string; date: string }[]): Finish | null {
  if (e.stage === 'done') return null;
  if (e.start_at || e.day_id) return { when: null };
  const date = utcToLocal(m.happened_at, m.time_zone).date;
  return { when: { start_at: m.happened_at, start_time_zone: m.time_zone, day_id: days.find((d) => d.date === date)?.id ?? null } };
}

export type SendApi = {
  entryFor: (momentId: string) => Promise<string | null>;
  createEntry: (p: EntryPayload) => Promise<string>;
  finish: (entryId: string, f: Finish) => Promise<void>;
  save: (m: Moment) => Promise<void>;
};

/**
 * Sends one moment. Each finished step is kept (`keep`), so a dropped connection carries on where
 * it stopped and nothing is made twice.
 */
export async function sendMoment(q: Queued, api: SendApi, keep: (q: Queued) => Promise<void>): Promise<void> {
  let now = q;
  if (now.newEntry && !now.moment.entry_id) {
    const id = (await api.entryFor(now.moment.id)) ?? (await api.createEntry(now.newEntry));
    now = { ...now, newEntry: null, moment: { ...now.moment, entry_id: id } };
    await keep(now);
  }
  await api.save(now.moment);
  if (now.finish && now.moment.entry_id) await api.finish(now.moment.entry_id, now.finish);
}

/** Saved moments with those still on the phone over them, newest first. */
export function withQueued(saved: Moment[], queued: Queued[], tripId: string): (Moment & { waiting: boolean; newTitle: string | null })[] {
  const mine = queued.filter((q) => q.moment.trip_id === tripId);
  const ids = new Set(mine.map((q) => q.moment.id));
  return [
    ...mine.map((q) => ({ ...q.moment, waiting: true, newTitle: q.newEntry?.title ?? null })),
    ...saved.filter((m) => !ids.has(m.id)).map((m) => ({ ...m, waiting: false, newTitle: null })),
  ].sort((a, b) => b.happened_at.localeCompare(a.happened_at));
}

export const stars = (n: number | null) => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '');

/** The iPhone photo album of a trip (change to its name starts a new album). */
export const albumName = (tripName: string) => `Trip Planner · ${tripName.trim() || 'Trip'}`.slice(0, 80);
