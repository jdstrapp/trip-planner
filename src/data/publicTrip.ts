// The public page (Phase 6, FR-11) reads one JSON document from get_public_trip. The database
// decides what is in it (an allowlist, see the publishing migration); this file only turns it
// back into the shapes the Itinerary, the map and the Guide already use. Everything private is
// simply absent, so it is filled with empty values here.
import type { Entry, Place, PlaceGuide, Trip, TripDay } from './models';

export const PUBLIC_FORMAT = 'trip-planner.public';

export type PublicTrip = { trip: Trip; places: Place[]; days: TripDay[]; entries: Entry[]; guides: PlaceGuide[] };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

/** Reads the public document; null if it is not one. Ids are made up for the trip itself. */
export function fromPublicJson(raw: unknown, slug: string): PublicTrip | null {
  const doc = obj(raw);
  if (doc.format !== PUBLIC_FORMAT) return null;
  const t = obj(doc.trip);
  const tripId = `public:${slug}`;
  const trip: Trip = {
    id: tripId,
    name: str(t.name) ?? 'Trip',
    exact_start_date: str(t.exact_start_date),
    exact_end_date: str(t.exact_end_date),
    approximate_timing: null,
    interests: [],
    home_time_zone: str(t.home_time_zone) ?? 'UTC',
    default_time_format: t.default_time_format === '12h' ? '12h' : '24h',
    published_at: str(t.published_at),
    archived_at: null,
    created_at: '',
    updated_at: '',
  };
  const places: Place[] = list(doc.places).map((p) => ({
    id: str(p.id) ?? '',
    trip_id: tripId,
    place_key: str(p.place_key) ?? '',
    run_index: num(p.run_index) ?? 0,
    name: str(p.name) ?? '',
    country: str(p.country),
    first_day: str(p.first_day) ?? '',
    last_day: str(p.last_day) ?? '',
    night_count: num(p.night_count) ?? 0,
    sort_order: num(p.sort_order) ?? 0,
  }));
  const days: TripDay[] = list(doc.days).map((d) => ({
    id: str(d.id) ?? '',
    trip_id: tripId,
    date: str(d.date) ?? '',
    place_id: str(d.place_id),
    night_covered: typeof d.night_covered === 'boolean' ? d.night_covered : null,
  }));
  const entries: Entry[] = list(doc.entries).map((e) => {
    const stay = e.stay ? obj(e.stay) : null;
    const tr = e.transport ? obj(e.transport) : null;
    const google = str(e.google_address);
    const placeId = str(e.google_place_id);
    return {
      id: str(e.id) ?? '',
      trip_id: tripId,
      title: str(e.title) ?? '',
      description: str(e.description),
      type: str(e.type) ?? '',
      stage: (str(e.stage) ?? 'idea') as Entry['stage'],
      booking_status: e.booking_status === 'booked' ? 'booked' : 'not_needed',
      place_id: str(e.place_id),
      day_id: str(e.day_id),
      start_at: str(e.start_at),
      end_at: str(e.end_at),
      start_time_zone: str(e.start_time_zone),
      end_time_zone: str(e.end_time_zone),
      address: str(e.address),
      address_lookup: google || placeId ? { google, flag: null, at: '', place_id: placeId } : null,
      local_address: str(e.local_address),
      local_name: str(e.local_name),
      phone: str(e.phone),
      website: str(e.website),
      email: null,
      reserve_url: null,
      notes: null,
      source: null,
      source_url: null,
      checked_at: null,
      pin_status: e.pin_status === 'verified' || e.pin_status === 'approximate' ? e.pin_status : 'missing',
      latitude: num(e.latitude),
      longitude: num(e.longitude),
      ai_fields: {},
      parent_entry_id: str(e.parent_entry_id),
      breakfast_of: str(e.breakfast_of),
      custom_metadata: obj(e.details),
      created_via: 'app',
      created_at: '',
      updated_at: '',
      archived_at: null,
      stay: stay
        ? {
            check_in_day: str(stay.check_in_day) ?? '',
            check_in_time: str(stay.check_in_time),
            nights: num(stay.nights) ?? 1,
            check_out_day: str(stay.check_out_day) ?? undefined,
            check_out_time: str(stay.check_out_time),
            accommodation_name: str(stay.accommodation_name),
            place_name: str(stay.place_name) ?? '',
            country: str(stay.country),
            breakfast_included: stay.breakfast_included === true,
          }
        : null,
      transport: tr
        ? {
            transport_mode: (str(tr.transport_mode) ?? 'ride') as NonNullable<Entry['transport']>['transport_mode'],
            origin: str(tr.origin),
            destination: str(tr.destination),
            departure_at: str(tr.departure_at),
            departure_time_zone: str(tr.departure_time_zone),
            arrival_at: str(tr.arrival_at),
            arrival_time_zone: str(tr.arrival_time_zone),
            provider_number: null,
            seats: null,
            route_reference: null,
          }
        : null,
      booking: null,
      payments: [],
      deadlines: [],
    };
  });
  const guides: PlaceGuide[] = list(doc.guides).map((g) => ({
    trip_id: tripId,
    place_key: str(g.place_key) ?? '',
    visa_border_rules: str(g.visa_border_rules),
    weather_clothing: str(g.weather_clothing),
    currency_exchange: str(g.currency_exchange),
    language: str(g.language),
    ride_apps: str(g.ride_apps),
    health_advisories: str(g.health_advisories),
    scams: str(g.scams),
    currency_code: str(g.currency_code),
    time_zone: str(g.time_zone),
    ai_fields: {},
    sources: {},
    travel_mode: g.travel_mode === 'transit' || g.travel_mode === 'ride' || g.travel_mode === 'drive' ? g.travel_mode : null,
    // Budget estimates are private: never on the public page.
    room_rate: null,
    meal_rate: null,
    rooms: 1,
    tables: 1,
  }));
  return { trip, places, days, entries, guides };
}

/** "vietnam-taiwan-2027-public-2026-12-13.json": a file name from the trip name, kind and date. */
export function exportFileName(name: string, kind: 'private' | 'public', today: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'trip';
  return `${base}-${kind === 'public' ? 'public-' : ''}${today}.json`;
}
