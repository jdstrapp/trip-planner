// Which entries belong to a place, and the Overview's location table. Deterministic only.
import type { Entry, Place, TripDay } from '@/data/models';
import { isLive, isPlanned, plannedOnDay, stayCoversNight } from './alerts';
import { utcToLocal } from './time';

const placeDates = (p: Place, days: TripDay[]) => days.filter((d) => d.place_id === p.id).map((d) => d.date);

/** Everything at a place: its entries, entries on its days, and stays covering its nights. */
export function entriesAtPlace(p: Place, days: TripDay[], entries: Entry[]): Entry[] {
  const dates = placeDates(p, days);
  const dayIds = new Set(days.filter((d) => d.place_id === p.id).map((d) => d.id));
  return entries.filter(
    (e) =>
      e.place_id === p.id ||
      (!!e.day_id && dayIds.has(e.day_id)) ||
      (!!e.stay && isPlanned(e) && dates.some((d) => stayCoversNight(e, d))),
  );
}

/** Entries for a day page or a day-scoped List: planned items on the day plus ideas filed on it. */
export function entriesOnDay(day: TripDay, entries: Entry[]): Entry[] {
  const planned = new Set(plannedOnDay(day, entries).map((e) => e.id));
  return entries.filter((e) => planned.has(e.id) || (e.day_id === day.id && !isPlanned(e)));
}

export type LocationRow = {
  place: Place;
  /** Country shown only when it differs from the previous place's. */
  newCountry: string | null;
  stays: { title: string; toBook: boolean }[];
  arrive: Entry | null;
  toBook: number;
  ideas: number;
};

const MODE_PRIORITY: Record<string, number> = { flight: 0, train: 1, ferry: 2, bus: 3, rental_car: 4, ride: 5 };

function arrivalDate(e: Entry): string | null {
  const t = e.transport;
  if (t?.arrival_at && t.arrival_time_zone) return utcToLocal(t.arrival_at, t.arrival_time_zone).date;
  if (t?.departure_at && t.departure_time_zone) return utcToLocal(t.departure_at, t.departure_time_zone).date;
  return null;
}

export function locationRows(places: Place[], days: TripDay[], entries: Entry[]): LocationRow[] {
  return places.map((p, i) => {
    const here = entriesAtPlace(p, days, entries);
    const dates = placeDates(p, days);
    const stayEntries = entries.filter((e) => isPlanned(e) && e.stay && dates.some((d) => stayCoversNight(e, d)));
    const tours = [...new Set(stayEntries.filter((e) => e.parent_entry_id).map((e) => e.parent_entry_id!))]
      .map((id) => entries.find((e) => e.id === id))
      .filter((e): e is Entry => !!e);
    const stays = [...tours, ...stayEntries.filter((e) => !e.parent_entry_id)].map((e) => ({ title: e.title, toBook: e.booking_status === 'to_book' }));
    const arrive =
      entries
        .filter((e) => isPlanned(e) && e.transport && arrivalDate(e) === p.first_day)
        .sort((a, b) => (MODE_PRIORITY[a.transport!.transport_mode] ?? 9) - (MODE_PRIORITY[b.transport!.transport_mode] ?? 9))[0] ?? null;
    const prev = places[i - 1];
    return {
      place: p,
      newCountry: p.country && p.country !== prev?.country ? p.country : null,
      stays,
      arrive,
      toBook: here.filter((e) => isPlanned(e) && e.booking_status === 'to_book' && !e.parent_entry_id).length,
      ideas: here.filter((e) => isLive(e) && (e.stage === 'idea' || e.stage === 'shortlisted') && !e.parent_entry_id).length,
    };
  });
}

/**
 * Where visa and border rules for this place are shown: the place where the trip crossed into
 * its country (data-catalogue: "first place in a country where the trip crosses that border").
 * Returning to a country later is a new crossing.
 */
export function borderPlace(p: Place, places: Place[]): Place | null {
  if (!p.country) return null;
  let i = places.findIndex((x) => x.id === p.id);
  if (i < 0) return null;
  while (i > 0 && places[i - 1].country === p.country) i -= 1;
  return places[i];
}
