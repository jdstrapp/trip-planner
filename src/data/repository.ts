// All reads and writes go through here. Writes use the database save functions so each
// change and its derived places/days are committed in one transaction.
import { confirmed } from '@/domain/addressCheck';
import { supabase } from './supabase/client';
import type {
  Entry,
  EntryPayload,
  Place,
  PlaceGuide,
  PlaceGuidePatch,
  Profile,
  Trip,
  TripDay,
  TripPayload,
  TripWithPlaces,
} from './models';

/** Raised for any failed call, with a message safe to show the owner. */
export class DataError extends Error {}

function fail(context: string, error: { message?: string; code?: string } | null): never {
  const msg = error?.message ?? 'Unknown error';
  if (/fetch|network|failed to fetch/i.test(msg)) {
    throw new DataError(`${context}: the server could not be reached. Check your connection and try again.`);
  }
  if (error?.code === '42501' || /permission|row-level security/i.test(msg)) {
    throw new DataError(`${context}: you are not allowed to do this. Try signing in again.`);
  }
  throw new DataError(`${context}: ${msg}`);
}

/** PostgREST returns one-to-one embeds as an object or a one-element array. */
function one<T>(v: T | T[] | null | undefined): T | null {
  if (Array.isArray(v)) return v[0] ?? null;
  return v ?? null;
}

const TRIP_COLUMNS =
  'id,name,exact_start_date,exact_end_date,approximate_timing,interests,home_time_zone,default_time_format,public_slug,published_at,archived_at,created_at,updated_at';

export async function fetchProfile(): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select('id,display_name,time_format,home_currency,ui_preferences').maybeSingle();
  if (error) fail('Loading preferences', error);
  return data as Profile | null;
}

export async function updateProfile(id: string, patch: Partial<Pick<Profile, 'time_format' | 'home_currency' | 'ui_preferences'>>): Promise<void> {
  const { error } = await supabase.from('profiles').update(patch).eq('id', id);
  if (error) fail('Saving preferences', error);
}

export async function fetchTrips(): Promise<TripWithPlaces[]> {
  const [trips, summaries] = await Promise.all([
    supabase.from('trips').select(`${TRIP_COLUMNS},places(id,name,sort_order)`),
    supabase.from('trip_summaries').select('trip_id,to_book_count,missing_nights,entry_count'),
  ]);
  if (trips.error) fail('Loading trips', trips.error);
  if (summaries.error) fail('Loading trip status', summaries.error);
  const byTrip = new Map(summaries.data.map((s) => [s.trip_id as string, s]));
  return (trips.data as unknown as (Trip & { places: TripWithPlaces['places'] })[]).map((t) => {
    const s = byTrip.get(t.id);
    return {
      ...t,
      places: [...(t.places ?? [])].sort((a, b) => a.sort_order - b.sort_order),
      summary: s
        ? { to_book_count: s.to_book_count, missing_nights: s.missing_nights, entry_count: s.entry_count }
        : null,
    };
  });
}

export async function fetchTrip(id: string): Promise<{ trip: Trip; places: Place[]; days: TripDay[] }> {
  const [trip, places, days] = await Promise.all([
    supabase.from('trips').select(TRIP_COLUMNS).eq('id', id).maybeSingle(),
    supabase.from('places').select('*').eq('trip_id', id).order('sort_order'),
    supabase.from('trip_days').select('id,trip_id,date,place_id,night_covered').eq('trip_id', id).order('date'),
  ]);
  if (trip.error) fail('Loading trip', trip.error);
  if (!trip.data) throw new DataError('This trip was not found. It may have been deleted.');
  if (places.error) fail('Loading places', places.error);
  if (days.error) fail('Loading days', days.error);
  return { trip: trip.data as Trip, places: places.data as Place[], days: days.data as TripDay[] };
}

const ENTRY_SELECT =
  '*,stay:entry_stays(*),transport:entry_transports(*),booking:entry_bookings(*),payments(*),deadlines:cancellation_deadlines(*)';

export async function fetchEntries(tripId: string): Promise<Entry[]> {
  const { data, error } = await supabase
    .from('entries')
    .select(ENTRY_SELECT)
    .eq('trip_id', tripId)
    .order('created_at');
  if (error) fail('Loading entries', error);
  return (data as Record<string, unknown>[]).map((r) => ({
    ...(r as unknown as Entry),
    stay: one(r.stay as Entry['stay'] | Entry['stay'][]),
    transport: one(r.transport as Entry['transport'] | Entry['transport'][]),
    booking: one(r.booking as Entry['booking'] | Entry['booking'][]),
    payments: ((r.payments as Entry['payments']) ?? []).sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? '')),
    deadlines: ((r.deadlines as Entry['deadlines']) ?? []).sort((a, b) => a.deadline_at.localeCompare(b.deadline_at)),
  }));
}

export async function saveTrip(payload: TripPayload): Promise<string> {
  const { data, error } = await supabase.rpc('save_trip', { p: payload });
  if (error) fail('Saving trip', error);
  return data as string;
}

export async function setTripArchived(id: string, archived: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_trip_archived', { p_trip: id, p_archived: archived });
  if (error) fail(archived ? 'Archiving trip' : 'Restoring trip', error);
}

export async function saveEntry(payload: EntryPayload): Promise<string> {
  const { data, error } = await supabase.rpc('save_entry', { p: payload });
  if (error) fail('Saving entry', error);
  return data as string;
}

export async function setEntryArchived(id: string, archived: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_entry_archived', { p_entry: id, p_archived: archived });
  if (error) fail(archived ? 'Archiving entry' : 'Restoring entry', error);
}

const GUIDE_COLUMNS =
  'trip_id,place_key,visa_border_rules,weather_clothing,currency_exchange,language,ride_apps,health_advisories,scams,currency_code,time_zone,ai_fields,sources,travel_mode,room_rate,meal_rate,rooms,tables';

export async function fetchPlaceGuides(tripId: string): Promise<PlaceGuide[]> {
  const { data, error } = await supabase.from('place_guides').select(GUIDE_COLUMNS).eq('trip_id', tripId);
  if (error) fail('Loading place guides', error);
  return data as unknown as PlaceGuide[];
}

export async function savePlaceGuide(tripId: string, placeKey: string, patch: PlaceGuidePatch): Promise<void> {
  const { error } = await supabase
    .from('place_guides')
    .upsert({ trip_id: tripId, place_key: placeKey, ...patch }, { onConflict: 'trip_id,place_key' });
  if (error) fail('Saving guide', error);
}

/** Takes a "more than 50 km" warning off, only if that same lookup still has it (not after a change elsewhere). */
export async function clearFarFlag(e: Entry): Promise<void> {
  const l = e.address_lookup;
  if (l?.flag !== 'far') return;
  const { error } = await supabase
    .from('entries')
    .update({ address_lookup: confirmed(l), pin_status: 'verified' })
    .eq('id', e.id)
    .eq('address_lookup->>flag', 'far')
    .eq('address_lookup->>at', l.at);
  if (error) fail('Checking an address', error);
}

export async function deleteEntry(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_entry', { p_entry: id });
  if (error) fail('Deleting entry', error);
}

// ---------------------------------------------------------------- publishing and export (Phase 6)

/** Publishes the trip under a new address and returns it (the part after /p/). */
export async function publishTrip(id: string): Promise<string> {
  const { data, error } = await supabase.rpc('publish_trip', { p_trip: id });
  if (error) fail('Publishing the trip', error);
  return data as string;
}

/** Stops the public page at once; the old address never works again. */
export async function unpublishTrip(id: string): Promise<void> {
  const { error } = await supabase.rpc('unpublish_trip', { p_trip: id });
  if (error) fail('Unpublishing the trip', error);
}

/** Everything about the trip, archived entries included: the owner's own copy. */
export async function exportTrip(id: string): Promise<unknown> {
  const { data, error } = await supabase.rpc('export_trip', { p_trip: id });
  if (error) fail('Exporting the trip', error);
  if (!data) throw new DataError('Exporting the trip: the trip was not found.');
  return data;
}

/** Exactly what visitors see on the public page (whether or not it is published yet). */
export async function exportPublicTrip(id: string): Promise<unknown> {
  const { data, error } = await supabase.rpc('public_trip_export', { p_trip: id });
  if (error) fail('Exporting the public version', error);
  return data;
}

/** A published trip for anyone, signed in or not; null when there is none at that address. */
export async function fetchPublicTrip(slug: string): Promise<unknown | null> {
  const { data, error } = await supabase.rpc('get_public_trip', { p_slug: slug });
  if (error) fail('Loading the trip', error);
  return data ?? null;
}

// ---------------------------------------------------------------- error log (Phase 7)

export type ClientError = { id: number; at: string; message: string; location: string | null; version: string | null };

/** The owner's latest app errors, newest first (the Status page). */
export async function fetchClientErrors(): Promise<ClientError[]> {
  const { data, error } = await supabase.from('client_errors').select('id,at,message,location,version').order('at', { ascending: false }).limit(20);
  if (error) fail('Loading the error log', error);
  return (data ?? []) as ClientError[];
}
