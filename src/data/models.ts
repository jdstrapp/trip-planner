// Row shapes returned by the data layer (mirrors supabase/migrations).
import type { AddressLookup } from '@/domain/addressCheck';
import type { BookingStatus, Stage } from '@/domain/entryTypes';
import type { AiFields } from '@/domain/review';
import type { TimeFormat } from '@/domain/time';
import type { ApproximateTiming } from '@/domain/trips';

export type Profile = {
  id: string;
  display_name: string | null;
  time_format: TimeFormat;
  /** Home currency for every trip (change I): prices show their amount in it. */
  home_currency: string;
  /** Free-form owner preferences: the meal times ('07:00', '12:00', '19:00'). */
  ui_preferences: UiPreferences;
};

export type UiPreferences = {
  breakfast_time?: string;
  lunch_time?: string;
  dinner_time?: string;
  /** The website's Google photos on entries (change request 57): on unless turned off. */
  google_photos?: 'on' | 'off';
} & Record<string, unknown>;

/** Start of generated breakfasts when the owner has not chosen one. */
export const DEFAULT_BREAKFAST_TIME = '07:00';
/** The owner's usual lunch and dinner times (owner, Dec 14, 2026); for one-click times later. */
export const DEFAULT_LUNCH_TIME = '12:00';
export const DEFAULT_DINNER_TIME = '19:00';

/** The owner's lunch and dinner times as one-click picks (HH:MM). */
export function mealPicks(prefs: UiPreferences | undefined): { label: string; value: string }[] {
  const ok = (v: unknown, d: string) => (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? v : d);
  return [
    { label: 'Lunch', value: ok(prefs?.lunch_time, DEFAULT_LUNCH_TIME) },
    { label: 'Dinner', value: ok(prefs?.dinner_time, DEFAULT_DINNER_TIME) },
  ];
}

export type Place = {
  id: string;
  trip_id: string;
  place_key: string;
  run_index: number;
  name: string;
  country: string | null;
  first_day: string;
  last_day: string;
  night_count: number;
  sort_order: number;
};

/** Owner-entered guide for a derived place, keyed by place_key so it survives re-derivation. */
export type PlaceGuide = {
  trip_id: string;
  place_key: string;
  // Seven plain-text sections (change L).
  visa_border_rules: string | null;
  weather_clothing: string | null;
  currency_exchange: string | null;
  language: string | null;
  ride_apps: string | null;
  health_advisories: string | null;
  scams: string | null;
  /** Three-letter code of the local currency (change I). */
  currency_code: string | null;
  /** Local time zone for entries at this place; null = worked out automatically. */
  time_zone: string | null;
  ai_fields: AiFields;
  /** Where Claude found each section's text, by field ("gov.uk"); shown until checked. */
  sources: Record<string, string>;
  /** Way of getting around when a walk takes over an hour; null = Transit. */
  travel_mode: 'transit' | 'ride' | 'drive' | null;
  /** Budget estimates (V1.3), in the local currency: nightly room rate and one meal for one table. */
  room_rate: number | null;
  meal_rate: number | null;
  /** Rooms per night and tables per meal; default 1. */
  rooms: number;
  tables: number;
};

export type PlaceGuidePatch = Partial<Omit<PlaceGuide, 'trip_id' | 'place_key'>>;

export type TripDay = {
  id: string;
  trip_id: string;
  date: string;
  place_id: string | null;
  night_covered: boolean | null;
};

export type Trip = {
  id: string;
  name: string;
  exact_start_date: string | null;
  exact_end_date: string | null;
  approximate_timing: ApproximateTiming | null;
  interests: string[];
  home_time_zone: string;
  default_time_format: TimeFormat;
  /** The public address while published (Phase 6); a new one each time it is published. */
  public_slug?: string | null;
  /** Set while the trip is published; null = private. */
  published_at?: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type TripWithPlaces = Trip & {
  places: Pick<Place, 'id' | 'name' | 'sort_order'>[];
  summary: { to_book_count: number; missing_nights: number; entry_count: number } | null;
};

export type Stay = {
  check_in_day: string;
  check_in_time: string | null;
  nights: number;
  check_out_day?: string;
  check_out_time: string | null;
  accommodation_name: string | null;
  place_name: string;
  country: string | null;
  breakfast_included: boolean;
};

export type TransportMode = 'flight' | 'train' | 'bus' | 'ferry' | 'ride' | 'rental_car';
export const TRANSPORT_MODES: { value: TransportMode; label: string }[] = [
  { value: 'flight', label: 'Flight' },
  { value: 'train', label: 'Train' },
  { value: 'bus', label: 'Bus' },
  { value: 'ferry', label: 'Ferry' },
  { value: 'ride', label: 'Ride' },
  { value: 'rental_car', label: 'Rental car' },
];

export type Transport = {
  transport_mode: TransportMode;
  origin: string | null;
  destination: string | null;
  departure_at: string | null;
  departure_time_zone: string | null;
  arrival_at: string | null;
  arrival_time_zone: string | null;
  provider_number: string | null;
  seats: string | null;
  route_reference: string | null;
};

export type Booking = {
  confirmation_number: string | null;
  total: number | null;
  currency: string | null;
  unit: string | null;
  booked_through: string | null;
  booked_on: string | null;
  terms: string | null;
  book_by: string | null;
  booking_phone: string | null;
};

export type Payment = {
  label: string | null;
  amount: number | null;
  currency: string | null;
  due_at: string | null;
  due_time_zone: string | null;
  paid_at: string | null;
  /** What the card charged in the home currency, when known (wins over a converted amount). */
  home_amount: number | null;
};

export type Deadline = {
  deadline_at: string;
  deadline_time_zone: string;
  description: string | null;
  penalty_text: string | null;
};

export type Entry = {
  id: string;
  trip_id: string;
  title: string;
  description: string | null;
  type: string;
  stage: Stage;
  booking_status: BookingStatus;
  place_id: string | null;
  day_id: string | null;
  start_at: string | null;
  end_at: string | null;
  start_time_zone: string | null;
  end_time_zone: string | null;
  /** The original address, as entered (change G). */
  address: string | null;
  /** Google's lookup of the original address and its Check flag; null until looked up. */
  address_lookup: AddressLookup | null;
  local_address: string | null;
  local_name: string | null;
  phone: string | null;
  website: string | null;
  email: string | null;
  reserve_url: string | null;
  notes: string | null;
  source: string | null;
  source_url: string | null;
  checked_at: string | null;
  pin_status: 'verified' | 'approximate' | 'missing';
  latitude: number | null;
  longitude: number | null;
  ai_fields: AiFields;
  parent_entry_id: string | null;
  /** The stay this generated breakfast belongs to (breakfast included). */
  breakfast_of: string | null;
  custom_metadata: Record<string, unknown>;
  /** 'claude' when created through the V1.1 connector; set by the database, never by the client. */
  created_via: 'app' | 'claude';
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  stay: Stay | null;
  transport: Transport | null;
  booking: Booking | null;
  payments: Payment[];
  deadlines: Deadline[];
};

/** Payload for public.save_entry: the entry plus optional parts (see migration). */
export type EntryPayload = Omit<
  Entry,
  'id' | 'breakfast_of' | 'created_via' | 'created_at' | 'updated_at' | 'archived_at' | 'stay' | 'transport' | 'booking' | 'payments' | 'deadlines'
> & {
  id?: string;
  /** Left out by the app: the database keeps the stored link. */
  breakfast_of?: string | null;
  /** The stay's local time zone, used by the database for new breakfasts. Not stored. */
  breakfast_time_zone?: string | null;
  stay?: Omit<Stay, 'check_out_day'> | null;
  transport?: Transport | null;
  booking?: Booking | null;
  payments?: Payment[];
  deadlines?: Deadline[];
};

export type TripPayload = {
  id?: string;
  name: string;
  exact_start_date: string | null;
  exact_end_date: string | null;
  approximate_timing: ApproximateTiming | null;
  interests: string[];
  home_time_zone: string;
  default_time_format: TimeFormat;
};
