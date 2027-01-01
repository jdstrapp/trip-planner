// The iPhone Itinerary (V3.2, change request 24): everything scheduled, day by day, like a
// printed itinerary. Stays show on their check-in and check-out days, journeys with both ends.
// Plain code, tested in tests/itinerary.test.ts.
import type { Entry, TripDay } from '@/data/models';
import { checkOutDay, isPlanned } from '@/domain/alerts';
import { stayTimesOf } from '@/domain/calendar';
import { entriesOnDay } from '@/domain/places';
import { timeFixed } from '@/domain/timing';
import { utcToLocal } from '@/domain/time';
import { localStart } from './travel';

export type ItineraryRow = {
  key: string;
  entry: Entry;
  kind: 'event' | 'journey' | 'check-in' | 'check-out';
  /** Local HH:MM on this day, or null (all day). */
  time: string | null;
  /** The zone of that time, when known. */
  zone: string | null;
  /** A journey's arrival: local time, zone and date (when it differs from the day). */
  arrive: { time: string; zone: string; date: string } | null;
  fixed: boolean;
  booked: boolean;
  /** A stay: the hotel's own check-in or check-out time, when the row shows yours (change request 110). */
  policy?: string | null;
};

export type ItineraryDay = { day: TripDay; rows: ItineraryRow[] };

export function itineraryDays(days: TripDay[], entries: Entry[]): ItineraryDay[] {
  const live = entries.filter((e) => !e.archived_at && !e.breakfast_of && !e.parent_entry_id);
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const stays = live.filter((e) => e.stay && isPlanned(e));
  return sorted.map((day) => {
    const rows: ItineraryRow[] = [];
    for (const e of stays) {
      const s = e.stay!;
      const out = checkOutDay(e);
      const own = stayTimesOf(e);
      const base = {
        entry: e,
        zone: e.start_time_zone ?? null,
        arrive: null,
        fixed: true,
        booked: e.booking_status === 'booked',
      };
      if (s.check_in_day === day.date)
        rows.push({
          ...base,
          key: `${e.id}-in`,
          kind: 'check-in',
          time: own?.planned_arrival_time ?? s.check_in_time,
          policy: own?.planned_arrival_time ? s.check_in_time : null,
        });
      if (out === day.date)
        rows.push({
          ...base,
          key: `${e.id}-out`,
          kind: 'check-out',
          time: own?.planned_departure_time ?? s.check_out_time,
          policy: own?.planned_departure_time ? s.check_out_time : null,
        });
    }
    for (const e of entriesOnDay(day, live)) {
      if (e.stay) continue;
      const start = localStart(e);
      const onDay = start && start.date === day.date;
      // A journey or event that started the day before shows only on its start day.
      if (start && !onDay) continue;
      const t = e.transport;
      const arrive =
        t?.arrival_at && t.arrival_time_zone
          ? {
              ...utcToLocal(t.arrival_at, t.arrival_time_zone),
              zone: t.arrival_time_zone,
            }
          : null;
      rows.push({
        key: e.id,
        entry: e,
        kind: t ? 'journey' : 'event',
        time: start?.time ?? null,
        zone: start?.zone ?? null,
        arrive,
        fixed: timeFixed(e),
        booked: e.booking_status === 'booked',
      });
    }
    // All-day first, then by local time; check-out before check-in at the same time.
    const order = { 'check-out': 0, journey: 1, event: 1, 'check-in': 2 };
    rows.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '') || order[a.kind] - order[b.kind] || a.entry.title.localeCompare(b.entry.title));
    return { day, rows };
  });
}

/** The day the Itinerary opens on: today during the trip, else the first day. */
export function itineraryStart(days: TripDay[], today: string): number {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const i = sorted.findIndex((d) => d.date >= today);
  return i < 0 ? 0 : i;
}

/** An iPhone symbol for each entry type. */
export function typeSymbol(e: Entry): string {
  const mode = e.transport?.transport_mode;
  if (mode === 'flight') return 'airplane';
  if (mode === 'train') return 'tram.fill';
  if (mode === 'bus') return 'bus.fill';
  if (mode === 'ferry') return 'ferry.fill';
  if (mode === 'ride') return 'car.side.fill';
  if (mode === 'rental_car') return 'car.fill';
  return typeIcon(e.type);
}

/** The same symbols by the type's name alone. */
export function typeIcon(type: string): string {
  switch (type) {
    case 'Stay':
      return 'bed.double.fill';
    case 'Restaurants':
      return 'fork.knife';
    case 'Cafés and treats':
      return 'cup.and.saucer.fill';
    case 'Tours and tickets':
      return 'ticket.fill';
    case 'Activities':
      return 'figure.walk';
    case 'Sites':
      return 'building.columns.fill';
    case 'Museums and galleries':
      return 'paintpalette.fill';
    case 'Nature and walks':
      return 'leaf.fill';
    case 'Markets':
      return 'basket.fill';
    case 'Shopping':
    case 'To buy or try':
      return 'bag.fill';
    default:
      return 'mappin';
  }
}
