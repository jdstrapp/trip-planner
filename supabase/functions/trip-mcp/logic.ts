// Pure rules for the Claude connector (docs/13-claude-connector.md). No I/O here: index.ts
// fetches rows and calls the database; this module validates input, converts local times with
// the app's own deterministic code, builds save_entry/save_trip payloads, marks every field
// Claude sets as needing review, and formats results. Unit-tested by tests/connector.test.ts.

import { addDays, daysBetween, isIsoDate } from '../../../src/domain/dates.ts';
import { defaultBookingStatus, guessMode, MEETING_AI_PATH, MEETING_KEY, type BookingStatus, type Stage } from '../../../src/domain/entryTypes.ts';
import { isValidTimeZone, localToUtc, parseTypedTime, utcToLocal } from '../../../src/domain/time.ts';
import { hasHours, HOURS_AI_PATH, HOURS_KEY, mergeGoogle, parseHours, toText, type OpeningHours, type Period } from '../../../src/domain/hours.ts';
import { MISSING_KEY, missingOf, sourceGroups, SOURCES_KEY } from '../../../src/domain/review.ts';
import { timeFixed, withTimeFixed } from '../../../src/domain/timing.ts';
import { FLAG_TEXT, normalize, type LookupOutcome } from '../../../src/domain/addressCheck.ts';

// ---------------------------------------------------------------------------------------------
// Row shapes (subset of the database columns this module reads)
// ---------------------------------------------------------------------------------------------

export type TripRow = {
  id: string;
  name: string;
  exact_start_date: string | null;
  exact_end_date: string | null;
  approximate_timing: unknown;
  interests: string[];
  home_time_zone: string;
  default_time_format: '12h' | '24h';
  archived_at: string | null;
};

export type PlaceRow = { id: string; name: string; country: string | null; first_day: string; last_day: string; night_count: number; sort_order: number };
export type DayRow = { id: string; date: string; place_id: string | null; night_covered: boolean | null };

export type StayRow = {
  check_in_day: string;
  check_in_time: string | null;
  nights: number;
  check_out_day?: string;
  check_out_time: string | null;
  accommodation_name: string | null;
  place_name: string;
  country: string | null;
  breakfast_included?: boolean;
};
export type TransportRow = {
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
export type BookingRow = {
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

export type EntryRow = {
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
  address: string | null;
  /** Google's lookup of the original address (change G), by the app or right after a save here. */
  address_lookup?: { google: string | null; flag: string | null; at: string; place_id?: string | null } | null;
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
  ai_fields: Record<string, string>;
  parent_entry_id: string | null;
  custom_metadata: Record<string, unknown>;
  created_via?: 'app' | 'claude';
  archived_at: string | null;
  stay?: StayRow | null;
  transport?: TransportRow | null;
  booking?: BookingRow | null;
  payments?: PaymentRow[];
  deadlines?: DeadlineRow[];
};

/** A payment as stored: due date at local midnight in its zone; paid_at set once paid. */
export type PaymentRow = {
  label: string | null;
  amount: number | null;
  currency: string | null;
  due_at: string | null;
  due_time_zone: string | null;
  paid_at: string | null;
  /** What the card charged in the home currency (V1.3), when known. */
  home_amount?: number | null;
};
/** A cancellation deadline as stored: a moment with the provider's time zone. */
export type DeadlineRow = { deadline_at: string; deadline_time_zone: string; description: string | null; penalty_text: string | null };

export type TransportMode = 'flight' | 'train' | 'bus' | 'ferry' | 'ride' | 'rental_car';
export const TRANSPORT_MODES: readonly TransportMode[] = ['flight', 'train', 'bus', 'ferry', 'ride', 'rental_car'];
export const STAGES: readonly Stage[] = ['idea', 'shortlisted', 'planned', 'done'];
export const BOOKING_STATUSES: readonly BookingStatus[] = ['not_needed', 'to_book', 'booked'];

// ---------------------------------------------------------------------------------------------
// Tool inputs (null clears a field on update; absent leaves it unchanged)
// ---------------------------------------------------------------------------------------------

type Opt<T> = T | null | undefined;

export type StayInput = {
  place_name?: string;
  country?: Opt<string>;
  check_in_date?: string;
  nights?: number;
  check_out_date?: string;
  check_in_time?: Opt<string>;
  check_out_time?: Opt<string>;
  accommodation_name?: Opt<string>;
  /** Itinerary times (local), separate from the hotel's check-in/check-out policy times. */
  planned_arrival_time?: Opt<string>;
  planned_departure_time?: Opt<string>;
  breakfast_included?: boolean;
  /** The stay's local zone, used for new breakfasts. */
  time_zone?: Opt<string>;
};

export type TransportInput = {
  mode?: TransportMode;
  origin?: Opt<string>;
  destination?: Opt<string>;
  departure_date?: Opt<string>;
  departure_time?: Opt<string>;
  departure_time_zone?: Opt<string>;
  arrival_date?: Opt<string>;
  arrival_time?: Opt<string>;
  arrival_time_zone?: Opt<string>;
  provider_number?: Opt<string>;
  seats?: Opt<string>;
  route_reference?: Opt<string>;
};

export type BookingInput = {
  confirmation_number?: Opt<string>;
  total?: Opt<number>;
  currency?: Opt<string>;
  unit?: Opt<string>;
  booked_through?: Opt<string>;
  booked_on?: Opt<string>;
  terms?: Opt<string>;
  book_by?: Opt<string>;
  booking_phone?: Opt<string>;
};

/** A deposit, balance or other payment (doc 13 §10). Recording it pays nothing. */
export type PaymentInput = {
  label?: Opt<string>;
  amount?: Opt<number>;
  currency?: Opt<string>;
  /** Local date it is due, or was paid when only that is known. */
  due_date?: Opt<string>;
  paid?: Opt<boolean>;
  /** Local date it was paid, if known. */
  paid_date?: Opt<string>;
  /** Zone of the dates; default the trip's home zone (as the app does). */
  time_zone?: Opt<string>;
  /** What the card charged in the home currency, from a statement or receipt. */
  home_amount?: Opt<number>;
};

/** A cancellation deadline from this booking's own terms (doc 13 §10). */
export type DeadlineInput = {
  date?: Opt<string>;
  /** Local time; default 23:59 when the provider gives only a date. */
  time?: Opt<string>;
  time_zone?: Opt<string>;
  description?: Opt<string>;
  penalty?: Opt<string>;
};

export type EntryFieldsInput = {
  title?: string;
  type?: string;
  stage?: Stage;
  booking_status?: BookingStatus;
  description?: Opt<string>;
  notes?: Opt<string>;
  address?: Opt<string>;
  local_name?: Opt<string>;
  local_address?: Opt<string>;
  phone?: Opt<string>;
  website?: Opt<string>;
  email?: Opt<string>;
  reserve_url?: Opt<string>;
  source_url?: Opt<string>;
  /** Local date (YYYY-MM-DD) for entries other than stays and transport. */
  date?: Opt<string>;
  start_time?: Opt<string>;
  end_time?: Opt<string>;
  /** Only with times, when the entry ends on a later day. */
  end_date?: Opt<string>;
  /** IANA zone such as Europe/Lisbon, or an explicit offset such as +01:00. */
  time_zone?: Opt<string>;
  /** Name of one of the trip's places, for an idea not yet on a day. */
  place?: Opt<string>;
  /** Weekly opening hours as text, e.g. "Mon-Fri: 9:00-17:00; Sun: closed". Empty clears them. */
  opening_hours?: Opt<string>;
  meeting_point?: Opt<string>;
  stay?: StayInput | null;
  transport?: TransportInput | null;
  booking?: BookingInput | null;
  /** The whole list: replaces the payments already saved ([] or null removes them all). */
  payments?: PaymentInput[] | null;
  /** The whole list: replaces the deadlines already saved ([] or null removes them all). */
  deadlines?: DeadlineInput[] | null;
  /** What this booking still needs (doc 13 §10). The whole list: replaces the saved one; [] or null clears it. */
  missing?: string[] | null;
  /** Fixed (true) or planned (false) time; null goes back to the default (item 20). */
  time_fixed?: boolean | null;
  /** Where the facts in this call came from, e.g. "From the booking email". Given to every field set in this call. */
  found_in?: Opt<string>;
  /** Where single fields came from, by input name (e.g. "phone", "stay", "deadlines"); wins over found_in. */
  field_sources?: Record<string, string> | null;
};

export type AddEntryInput = EntryFieldsInput & { trip_id: string; title: string; type: string };
export type UpdateEntryInput = EntryFieldsInput & { entry_id: string; unschedule?: boolean };

/**
 * update_entry's unschedule (V1.2, owner Dec 14, 2026): the date, times and end date all go in
 * one step, and like the app a Planned entry that is not booked becomes Shortlisted (change B).
 * The place, address, bookings and notes stay. Not for stays and transport.
 */
export function unscheduleInput(input: EntryFieldsInput & { unschedule?: boolean }, existing: EntryRow): { fields: EntryFieldsInput } | { error: string } {
  const { unschedule, ...fields } = input;
  if (!unschedule) return { fields };
  if (existing.stay || existing.transport || existing.type === 'Stay' || existing.type === 'Getting around') {
    return { error: 'unschedule: stays and transport keep their dates. Change the stay or transport dates instead.' };
  }
  if (existing.parent_entry_id) return { error: 'unschedule: this entry is part of a tour and follows the tour\'s dates.' };
  for (const k of ['date', 'start_time', 'end_time', 'end_date'] as const) {
    if (has(fields, k) && fields[k] !== null) return { error: `unschedule: leave out ${k} (unschedule removes the date and times).` };
  }
  const out: EntryFieldsInput = { ...fields, date: null, start_time: null, end_time: null, end_date: null };
  const booked = (fields.booking_status ?? existing.booking_status) === 'booked';
  if (!has(fields, 'stage') && existing.stage === 'planned' && !booked) out.stage = 'shortlisted';
  return { fields: out };
}

export type TripContext = { trip: TripRow; places: PlaceRow[]; days: DayRow[] };

export type BuildResult =
  | { ok: true; payload: Record<string, unknown>; marked: string[] }
  | { ok: false; errors: string[] };

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const URL_RE = /^https?:\/\/\S+$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

const has = (o: object | null | undefined, k: string) => !!o && Object.prototype.hasOwnProperty.call(o, k) && (o as Record<string, unknown>)[k] !== undefined;
const clean = (v: Opt<string>): string | null => (v == null || v.trim() === '' ? null : v.trim());

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function tripRange(ctx: TripContext): string {
  const { exact_start_date: s, exact_end_date: e } = ctx.trip;
  return s && e ? `${s} to ${e}` : 'no exact dates yet';
}

/** "HH:MM" from a typed time; error text on failure. */
function time(v: string, label: string, errors: string[]): string | null {
  const t = parseTypedTime(v);
  if (!t) {
    errors.push(`${label}: enter a time such as 19:00 or 7 pm.`);
    return null;
  }
  return t;
}

function zone(v: Opt<string>, label: string, errors: string[]): string | null {
  const z = clean(v);
  if (!z) {
    errors.push(`${label}: give the local time zone, e.g. Europe/Lisbon or +01:00.`);
    return null;
  }
  if (!isValidTimeZone(z)) {
    errors.push(`${label}: "${z}" is not a time zone. Use an IANA name such as Asia/Tokyo, or an offset such as +09:00.`);
    return null;
  }
  return z;
}

function findPlace(ctx: TripContext, name: string): PlaceRow | undefined {
  const key = normalizeName(name);
  return ctx.places.find((p) => normalizeName(p.name) === key);
}

// ---------------------------------------------------------------------------------------------
// Entry payloads
// ---------------------------------------------------------------------------------------------

/**
 * Builds a complete save_entry payload. For updates, `existing` supplies every unchanged value
 * (save_entry replaces the whole entry row; absent sub-objects stay unchanged).
 */
export function buildEntryPayload(
  input: EntryFieldsInput & { trip_id?: string },
  ctx: TripContext,
  existing?: EntryRow,
  now: Date = new Date(),
): BuildResult {
  const errors: string[] = [];
  const marked: string[] = [];
  const mark = (...keys: string[]) => marked.push(...keys);

  const type = (has(input, 'type') ? input.type?.trim() : existing?.type) ?? '';
  const title = (has(input, 'title') ? input.title?.trim() : existing?.title) ?? '';
  if (!title) errors.push('title: give the entry a name.');
  if (!type) errors.push('type: choose a type, e.g. Restaurants or Sites.');
  if (has(input, 'title')) mark('title');
  if (has(input, 'type')) mark('type');

  const isStay = type === 'Stay';
  const isTransport = type === 'Getting around';
  if (input.stay && !isStay) errors.push('stay: only entries of type "Stay" have stay details.');
  if (input.transport && !isTransport) errors.push('transport: only entries of type "Getting around" have transport details.');

  const base: Record<string, unknown> = existing
    ? {
        id: existing.id,
        trip_id: existing.trip_id,
        title: existing.title,
        description: existing.description,
        type: existing.type,
        stage: existing.stage,
        booking_status: existing.booking_status,
        place_id: existing.place_id,
        day_id: existing.day_id,
        start_at: existing.start_at,
        end_at: existing.end_at,
        start_time_zone: existing.start_time_zone,
        end_time_zone: existing.end_time_zone,
        address: existing.address,
        local_address: existing.local_address,
        local_name: existing.local_name,
        phone: existing.phone,
        website: existing.website,
        email: existing.email,
        reserve_url: existing.reserve_url,
        notes: existing.notes,
        source: existing.source,
        source_url: existing.source_url,
        checked_at: existing.checked_at,
        pin_status: existing.pin_status,
        latitude: existing.latitude,
        longitude: existing.longitude,
        ai_fields: existing.ai_fields ?? {},
        parent_entry_id: existing.parent_entry_id,
        custom_metadata: existing.custom_metadata ?? {},
      }
    : {
        trip_id: input.trip_id,
        title,
        description: null,
        type,
        stage: 'idea',
        booking_status: defaultBookingStatus(type),
        place_id: null,
        day_id: null,
        start_at: null,
        end_at: null,
        start_time_zone: null,
        end_time_zone: null,
        address: null,
        local_address: null,
        local_name: null,
        phone: null,
        website: null,
        email: null,
        reserve_url: null,
        notes: null,
        source: 'Claude',
        source_url: null,
        checked_at: null,
        pin_status: 'missing',
        latitude: null,
        longitude: null,
        ai_fields: {},
        parent_entry_id: null,
        custom_metadata: {},
      };
  const p: Record<string, unknown> = { ...base, title, type };

  // Stage and booking.
  if (has(input, 'stage')) {
    if (!STAGES.includes(input.stage as Stage)) errors.push(`stage: use one of ${STAGES.join(', ')}.`);
    else p.stage = input.stage;
    mark('stage');
  }
  if (has(input, 'booking_status')) {
    if (!BOOKING_STATUSES.includes(input.booking_status as BookingStatus)) errors.push(`booking_status: use one of ${BOOKING_STATUSES.join(', ')}.`);
    else p.booking_status = input.booking_status;
    mark('booking_status');
  } else if (!existing && has(input, 'type')) {
    p.booking_status = defaultBookingStatus(type);
  }
  if (p.parent_entry_id) p.booking_status = 'not_needed'; // tour nights have no booking of their own

  // Plain text and links.
  for (const k of ['description', 'notes', 'address', 'local_name', 'local_address', 'phone'] as const) {
    if (has(input, k)) {
      p[k] = clean(input[k]);
      mark(k);
    }
  }
  if (has(input, 'email')) {
    const v = clean(input.email);
    if (v && !EMAIL_RE.test(v)) errors.push('email: enter a valid email address.');
    p.email = v;
    mark('email');
  }
  for (const k of ['website', 'reserve_url', 'source_url'] as const) {
    if (has(input, k)) {
      const v = clean(input[k]);
      if (v && !URL_RE.test(v)) errors.push(`${k}: enter a full link starting with https://`);
      p[k] = v;
      mark(k);
    }
  }

  // When (entries other than stays and transport).
  const whenKeys = ['date', 'start_time', 'end_time', 'end_date', 'time_zone'] as const;
  const whenGiven = whenKeys.some((k) => has(input, k));
  if (whenGiven && (isStay || isTransport)) {
    errors.push(isStay ? 'date/time: a stay uses stay.check_in_date and stay.nights instead.' : 'date/time: transport uses the transport departure and arrival fields instead.');
  } else if (whenGiven) {
    // Current local values, so a partial update (e.g. only start_time) keeps the rest.
    const curZone = existing?.start_time_zone ?? null;
    const curStart = existing?.start_at && curZone ? utcToLocal(existing.start_at, curZone) : null;
    const curEnd = existing?.end_at && existing.end_time_zone ? utcToLocal(existing.end_at, existing.end_time_zone) : null;
    const curDayDate = existing?.day_id ? ctx.days.find((d) => d.id === existing.day_id)?.date ?? null : null;

    const date = has(input, 'date') ? clean(input.date) : curStart?.date ?? curDayDate;
    const startRaw = has(input, 'start_time') ? clean(input.start_time) : curStart?.time ?? null;
    const endRaw = has(input, 'end_time') ? clean(input.end_time) : curEnd?.time ?? null;
    const endDate = has(input, 'end_date') ? clean(input.end_date) : curEnd && curStart && curEnd.date !== curStart.date ? curEnd.date : null;
    const zoneRaw = has(input, 'time_zone') ? clean(input.time_zone) : curZone;

    if (date && !isIsoDate(date)) errors.push('date: use YYYY-MM-DD.');
    if (endDate && !isIsoDate(endDate)) errors.push('end_date: use YYYY-MM-DD.');
    const start = startRaw ? time(startRaw, 'start_time', errors) : null;
    const end = endRaw ? time(endRaw, 'end_time', errors) : null;
    if ((start || end) && !date) errors.push('date: add a date for this time.');

    p.start_at = null;
    p.end_at = null;
    p.start_time_zone = null;
    p.end_time_zone = null;
    p.day_id = null;
    if (start && date && isIsoDate(date)) {
      const z = zone(zoneRaw, 'time_zone', errors);
      if (z) {
        p.start_at = localToUtc(date, start, z);
        p.start_time_zone = z;
        if (end) {
          p.end_at = localToUtc(endDate ?? date, end, z);
          p.end_time_zone = z;
          if ((p.end_at as string) < (p.start_at as string)) errors.push('end_time: the end is before the start.');
        }
      }
      // The database assigns the day from the local start date.
      if (ctx.days.length && !ctx.days.some((d) => d.date === date)) {
        errors.push(`date: ${date} is outside the trip (${tripRange(ctx)}).`);
      }
    } else if (date && isIsoDate(date)) {
      if (end) errors.push('start_time: add a start time before an end time.');
      if (endDate) errors.push('end_date: add times to give an entry an end date.');
      const day = ctx.days.find((d) => d.date === date);
      if (day) p.day_id = day.id;
      else if (!ctx.days.length) errors.push('date: the trip has no exact dates yet, so entries cannot be put on a day.');
      else errors.push(`date: ${date} is outside the trip (${tripRange(ctx)}).`);
    }
    for (const k of whenKeys) if (has(input, k)) mark(k === 'time_zone' ? 'zone' : k);
  }

  // Opening hours (change N): Claude's hours, marked for review; Google's later ones replace them.
  if (has(input, 'opening_hours')) {
    const text = clean(input.opening_hours);
    const meta = { ...(p.custom_metadata as Record<string, unknown>) };
    if (!text) delete meta[HOURS_KEY];
    else {
      const r = parseHours(text);
      if (!r.ok) errors.push(`opening_hours: ${r.error}`);
      else meta[HOURS_KEY] = { periods: r.periods, source: 'claude', at: now.toISOString() } satisfies OpeningHours;
    }
    p.custom_metadata = meta;
    mark(HOURS_AI_PATH);
  }

  // A tour's meeting point (change O), marked for review.
  if (has(input, 'meeting_point')) {
    const text = clean(input.meeting_point);
    const meta = { ...(p.custom_metadata as Record<string, unknown>) };
    if (text) meta[MEETING_KEY] = text;
    else delete meta[MEETING_KEY];
    p.custom_metadata = meta;
    mark(MEETING_AI_PATH);
  }

  // Place for an entry not on a day (ideas). Entries on a day take that day's place.
  if (has(input, 'place')) {
    const name = clean(input.place);
    if (!name) p.place_id = null;
    else {
      const place = findPlace(ctx, name);
      if (!place) {
        const names = [...new Set(ctx.places.map((x) => x.name))];
        errors.push(
          names.length
            ? `place: "${name}" is not one of this trip's places (${names.join(', ')}). Places come from stays; add a stay there first, or leave place out.`
            : `place: this trip has no places yet. Places come from stays; add a stay first, or leave place out.`,
        );
      } else p.place_id = place.id;
    }
    mark('place_id');
  }

  // Stay.
  let stay: Record<string, unknown> | undefined;
  let breakfastZone: string | null = null;
  if (isStay && (input.stay || !existing?.stay)) {
    const cur = existing?.stay ?? null;
    const s = input.stay ?? {};
    if (!input.stay && !cur) errors.push('stay: a Stay needs stay.place_name, stay.check_in_date and stay.nights (or stay.check_out_date).');
    else {
      const place_name = has(s, 'place_name') ? clean(s.place_name) : cur?.place_name ?? null;
      const check_in = has(s, 'check_in_date') ? clean(s.check_in_date) : cur?.check_in_day ?? null;
      let nights: number | null = has(s, 'nights') ? Number(s.nights) : cur?.nights ?? null;
      if (has(s, 'check_out_date')) {
        const out = clean(s.check_out_date);
        if (!out || !isIsoDate(out)) errors.push('stay.check_out_date: use YYYY-MM-DD.');
        else if (check_in && isIsoDate(check_in)) nights = daysBetween(check_in, out);
      }
      if (!place_name) errors.push('stay.place_name: give the town or area, e.g. Lisbon.');
      if (!check_in || !isIsoDate(check_in)) errors.push('stay.check_in_date: use YYYY-MM-DD.');
      if (nights == null || !Number.isInteger(nights) || nights < 1 || nights > 366) errors.push('stay.nights: a whole number of nights, 1 or more (check-out must be after check-in).');
      const inT = has(s, 'check_in_time') ? (clean(s.check_in_time) ? time(s.check_in_time as string, 'stay.check_in_time', errors) : null) : cur?.check_in_time?.slice(0, 5) ?? null;
      const outT = has(s, 'check_out_time') ? (clean(s.check_out_time) ? time(s.check_out_time as string, 'stay.check_out_time', errors) : null) : cur?.check_out_time?.slice(0, 5) ?? null;
      stay = {
        place_name,
        country: has(s, 'country') ? clean(s.country) : cur?.country ?? null,
        check_in_day: check_in,
        nights,
        check_in_time: inT,
        check_out_time: outT,
        accommodation_name: has(s, 'accommodation_name') ? clean(s.accommodation_name) : cur?.accommodation_name ?? null,
      };
      // Planned arrival and departure are the entry's own start (check-in day) and end (check-out
      // day), change O. Left out, they keep their stored local times, moved with the dates.
      const curArrive = existing?.start_at && existing.start_time_zone ? utcToLocal(existing.start_at, existing.start_time_zone).time : null;
      const curLeaveZone = existing?.end_time_zone ?? existing?.start_time_zone ?? null;
      const curLeave = existing?.end_at && curLeaveZone ? utcToLocal(existing.end_at, curLeaveZone).time : null;
      const arrive = has(s, 'planned_arrival_time') ? (clean(s.planned_arrival_time) ? time(s.planned_arrival_time as string, 'stay.planned_arrival_time', errors) : null) : curArrive;
      const leave = has(s, 'planned_departure_time') ? (clean(s.planned_departure_time) ? time(s.planned_departure_time as string, 'stay.planned_departure_time', errors) : null) : curLeave;
      const givenZone = clean(s.time_zone);
      const stayZone = has(s, 'time_zone') ? (givenZone && isValidTimeZone(givenZone) ? givenZone : null) : existing?.start_time_zone ?? curLeaveZone;
      if ((arrive || leave) && !stayZone && !has(s, 'time_zone')) {
        errors.push("stay.time_zone: give the stay's local time zone (e.g. Asia/Ho_Chi_Minh) with planned arrival or departure times.");
      } else if (stayZone && check_in && isIsoDate(check_in) && nights != null && Number.isInteger(nights) && nights >= 1) {
        p.start_at = arrive ? localToUtc(check_in, arrive, stayZone) : null;
        p.start_time_zone = arrive ? stayZone : null;
        p.end_at = leave ? localToUtc(addDays(check_in, nights), leave, stayZone) : null;
        p.end_time_zone = leave ? stayZone : null;
      } else if (!arrive && !leave) {
        p.start_at = p.end_at = p.start_time_zone = p.end_time_zone = null;
      }
      if (has(s, 'breakfast_included')) {
        if (typeof s.breakfast_included !== 'boolean') errors.push('stay.breakfast_included: true or false.');
        else stay.breakfast_included = s.breakfast_included;
      }
      if (has(s, 'time_zone')) {
        const z = zone(s.time_zone, 'stay.time_zone', errors);
        if (z) breakfastZone = z;
      } else if (s.breakfast_included === true && !cur?.breakfast_included) {
        errors.push("stay.time_zone: give the stay's local time zone (e.g. Asia/Ho_Chi_Minh) so breakfasts are at the right local time.");
      }
      const map: Record<string, string> = { place_name: 'place_name', country: 'country', check_in_date: 'check_in_day', nights: 'nights', check_out_date: 'nights', check_in_time: 'check_in_time', check_out_time: 'check_out_time', accommodation_name: 'accommodation_name', planned_arrival_time: 'planned_arrival_time', planned_departure_time: 'planned_departure_time', breakfast_included: 'breakfast_included' };
      for (const k of Object.keys(map)) if (has(s, k)) mark(`stay.${map[k]}`);
    }
  }

  // Transport.
  let transport: Record<string, unknown> | undefined;
  if (isTransport && (input.transport || !existing?.transport)) {
    const cur = existing?.transport ?? null;
    const t = input.transport ?? {};
    const curDep = cur?.departure_at && cur.departure_time_zone ? utcToLocal(cur.departure_at, cur.departure_time_zone) : null;
    const curArr = cur?.arrival_at && cur.arrival_time_zone ? utcToLocal(cur.arrival_at, cur.arrival_time_zone) : null;
    const leg = (which: 'departure' | 'arrival', curLocal: { date: string; time: string } | null, curZone: string | null) => {
      const dk = `${which}_date` as const;
      const tk = `${which}_time` as const;
      const zk = `${which}_time_zone` as const;
      const d = has(t, dk) ? clean(t[dk]) : curLocal?.date ?? null;
      const tm = has(t, tk) ? clean(t[tk]) : curLocal?.time ?? null;
      const z = has(t, zk) ? clean(t[zk]) : curZone;
      if (!d && !tm) return { at: null, zone: null };
      if (!d || !isIsoDate(d)) {
        errors.push(`transport.${dk}: use YYYY-MM-DD${tm ? ' (a time needs a date)' : ''}.`);
        return { at: null, zone: null };
      }
      if (!tm) {
        errors.push(`transport.${tk}: add the local ${which} time.`);
        return { at: null, zone: null };
      }
      const hhmm = time(tm, `transport.${tk}`, errors);
      const zz = zone(z, `transport.${zk}`, errors);
      if (!hhmm || !zz) return { at: null, zone: null };
      return { at: localToUtc(d, hhmm, zz), zone: zz };
    };
    const dep = leg('departure', curDep, cur?.departure_time_zone ?? null);
    const arr = leg('arrival', curArr, cur?.arrival_time_zone ?? null);
    if (dep.at && arr.at && arr.at < dep.at) errors.push('transport.arrival_time: arrival is before departure.');
    // No mode given for a new journey: guessed from its name ("Private transfer" is a ride).
    const mode = has(t, 'mode') ? t.mode : cur?.transport_mode ?? guessMode(title);
    if (!TRANSPORT_MODES.includes(mode as TransportMode)) errors.push(`transport.mode: use one of ${TRANSPORT_MODES.join(', ')}.`);
    const keep = (k: 'origin' | 'destination' | 'provider_number' | 'seats' | 'route_reference') => (has(t, k) ? clean(t[k]) : cur?.[k] ?? null);
    transport = {
      transport_mode: mode,
      origin: keep('origin'),
      destination: keep('destination'),
      departure_at: dep.at,
      departure_time_zone: dep.zone,
      arrival_at: arr.at,
      arrival_time_zone: arr.zone,
      provider_number: keep('provider_number'),
      seats: keep('seats'),
      route_reference: keep('route_reference'),
    };
    const map: Record<string, string> = { mode: 'transport_mode', origin: 'origin', destination: 'destination', departure_date: 'dep_date', departure_time: 'dep_time', departure_time_zone: 'dep_zone', arrival_date: 'arr_date', arrival_time: 'arr_time', arrival_time_zone: 'arr_zone', provider_number: 'provider_number', seats: 'seats', route_reference: 'route_reference' };
    for (const k of Object.keys(map)) if (has(t, k)) mark(`transport.${map[k]}`);
  }

  // Booking details.
  let booking: Record<string, unknown> | null | undefined;
  if (has(input, 'booking')) {
    if (input.booking === null) booking = null;
    else {
      const cur = existing?.booking ?? null;
      const b = input.booking as BookingInput;
      const keep = <K extends keyof BookingRow>(k: K) => (has(b, k) ? (b[k as keyof BookingInput] ?? null) : cur?.[k] ?? null);
      const total = keep('total');
      if (total != null && (typeof total !== 'number' || !Number.isFinite(total) || total < 0)) errors.push('booking.total: a non-negative amount such as 120.50.');
      const currency = has(b, 'currency') ? clean(b.currency)?.toUpperCase() ?? null : cur?.currency ?? null;
      if (currency && !CURRENCY_RE.test(currency)) errors.push('booking.currency: a three-letter code such as EUR.');
      for (const k of ['booked_on', 'book_by'] as const) {
        const v = has(b, k) ? clean(b[k]) : null;
        if (v && !isIsoDate(v)) errors.push(`booking.${k}: use YYYY-MM-DD.`);
      }
      const str = (k: 'confirmation_number' | 'unit' | 'booked_through' | 'booked_on' | 'terms' | 'book_by' | 'booking_phone') => (has(b, k) ? clean(b[k]) : cur?.[k] ?? null);
      booking = {
        confirmation_number: str('confirmation_number'),
        total,
        currency,
        unit: str('unit'),
        booked_through: str('booked_through'),
        booked_on: str('booked_on'),
        terms: str('terms'),
        book_by: str('book_by'),
        booking_phone: str('booking_phone'),
      };
      for (const k of Object.keys(b)) if (has(b, k)) mark(`booking.${k}`);
    }
  }

  // Payments and cancellation deadlines (doc 13 §10): each list replaces the saved one.
  const home = ctx.trip.home_time_zone;
  let payments: PaymentRow[] | undefined;
  if (has(input, 'payments')) {
    payments = [];
    (input.payments ?? []).forEach((x, i) => {
      const at = `payments[${i}]`;
      const zone = clean(x.time_zone) ?? home;
      if (!isValidTimeZone(zone)) errors.push(`${at}.time_zone: an IANA zone such as Asia/Ho_Chi_Minh.`);
      const amount = x.amount ?? null;
      if (amount != null && (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0)) errors.push(`${at}.amount: a non-negative amount such as 220.22.`);
      const homeAmount = x.home_amount ?? null;
      if (homeAmount != null && (typeof homeAmount !== 'number' || !Number.isFinite(homeAmount) || homeAmount < 0)) errors.push(`${at}.home_amount: a non-negative amount such as 312.40.`);
      const currency = clean(x.currency)?.toUpperCase() ?? null;
      if (currency && !CURRENCY_RE.test(currency)) errors.push(`${at}.currency: a three-letter code such as CAD.`);
      const due = clean(x.due_date);
      const paidOn = clean(x.paid_date);
      if (due && !isIsoDate(due)) errors.push(`${at}.due_date: use YYYY-MM-DD.`);
      if (paidOn && !isIsoDate(paidOn)) errors.push(`${at}.paid_date: use YYYY-MM-DD.`);
      if (!amount && !due && !clean(x.label)) errors.push(`${at}: give at least an amount, a due date or a label.`);
      if (errors.length) return;
      const paid = x.paid === true || !!paidOn;
      // A paid payment with no due date shows on the day it was paid.
      const dueDate = due ?? (paid ? paidOn : null);
      payments!.push({
        label: clean(x.label),
        amount,
        currency,
        due_at: dueDate ? localToUtc(dueDate, '00:00', zone) : null,
        due_time_zone: dueDate ? zone : null,
        paid_at: paid ? (paidOn ? localToUtc(paidOn, '12:00', zone) : now.toISOString()) : null,
        home_amount: homeAmount,
      });
    });
    mark('payments');
  }
  let deadlines: DeadlineRow[] | undefined;
  if (has(input, 'deadlines')) {
    deadlines = [];
    (input.deadlines ?? []).forEach((x, i) => {
      const at = `deadlines[${i}]`;
      const date = clean(x.date);
      const zone = clean(x.time_zone);
      const time = clean(x.time) ? parseTypedTime(clean(x.time)!) : '23:59';
      if (!date || !isIsoDate(date)) errors.push(`${at}.date: use YYYY-MM-DD.`);
      if (!zone || !isValidTimeZone(zone)) errors.push(`${at}.time_zone: the provider's IANA zone, e.g. Asia/Ho_Chi_Minh.`);
      if (!time) errors.push(`${at}.time: a local time such as 18:00.`);
      if (errors.length) return;
      deadlines!.push({ deadline_at: localToUtc(date!, time!, zone!), deadline_time_zone: zone!, description: clean(x.description) ?? 'Free cancellation until', penalty_text: clean(x.penalty) });
    });
    mark('deadlines');
  }

  // What the booking still needs, and where each fact came from (doc 13 §10, owner Dec 15, 2026).
  if (has(input, 'missing')) {
    const list = input.missing ?? [];
    if (!Array.isArray(list) || list.some((x) => typeof x !== 'string' || x.trim().length > 80) || list.length > 20) {
      errors.push('missing: a list of up to 20 short items, e.g. ["cancellation deadline", "pick-up desk hours"].');
    } else {
      const meta = { ...(p.custom_metadata as Record<string, unknown>) };
      const items = [...new Set(list.map((x) => x.trim()).filter(Boolean))];
      if (items.length) meta[MISSING_KEY] = items;
      else delete meta[MISSING_KEY];
      p.custom_metadata = meta;
    }
  }
  if (has(input, 'time_fixed')) {
    const v = input.time_fixed;
    if (v !== null && v !== undefined && typeof v !== 'boolean') errors.push('time_fixed: true (fixed), false (planned) or null (the default).');
    else {
      p.custom_metadata = withTimeFixed(p.custom_metadata as Record<string, unknown>, v ?? null);
      if (v !== null && v !== undefined) mark('custom_metadata.time_fixed');
    }
  }
  const foundIn = clean(input.found_in);
  const perField = input.field_sources ?? {};
  if (foundIn && foundIn.length > 120) errors.push('found_in: keep it short, e.g. "From the hotel\'s website, checked Dec 10, 2026".');
  if (typeof perField !== 'object' || Object.values(perField).some((v) => typeof v !== 'string' || v.length > 120)) {
    errors.push('field_sources: field name -> short text, e.g. {"phone": "From the hotel\'s website, checked Dec 10, 2026"}.');
  }
  if (marked.length && !errors.length) {
    const meta = { ...(p.custom_metadata as Record<string, unknown>) };
    const sources = { ...((meta[SOURCES_KEY] as Record<string, string> | undefined) ?? {}) };
    // The input name a marked path came from: "stay.check_in_time" -> "stay", "zone" -> "time_zone".
    const inputName = (path: string) =>
      path === HOURS_AI_PATH ? 'opening_hours' : path === MEETING_AI_PATH ? 'meeting_point' : path === 'zone' ? 'time_zone' : path.split('.')[0];
    for (const path of new Set(marked)) {
      const s = clean(perField[path]) ?? clean(perField[inputName(path)]) ?? foundIn;
      // A value set again without a source loses the old one: it may come from elsewhere now.
      if (s) sources[path] = s;
      else delete sources[path];
    }
    if (Object.keys(sources).length) meta[SOURCES_KEY] = sources;
    else delete meta[SOURCES_KEY];
    p.custom_metadata = meta;
  }

  if (errors.length) return { ok: false, errors };

  // Every field Claude set or changed needs the owner's review (CLAUDE.md, 04 §9).
  const at = now.toISOString();
  const ai_fields: Record<string, string> = { ...(p.ai_fields as Record<string, string>) };
  for (const k of new Set(marked)) ai_fields[k] = at;
  p.ai_fields = ai_fields;
  p.checked_at = null;

  const payload: Record<string, unknown> = { ...p };
  if (stay !== undefined) payload.stay = stay;
  if (breakfastZone) payload.breakfast_time_zone = breakfastZone;
  if (transport !== undefined) payload.transport = transport;
  if (booking !== undefined) payload.booking = booking;
  if (payments !== undefined) payload.payments = payments;
  if (deadlines !== undefined) payload.deadlines = deadlines;
  return { ok: true, payload, marked: [...new Set(marked)] };
}

// ---------------------------------------------------------------------------------------------
// Trips
// ---------------------------------------------------------------------------------------------

export type AddTripInput = {
  name: string;
  start_date?: string;
  end_date?: string;
  month?: string; // YYYY-MM
  season?: 'Spring' | 'Summer' | 'Autumn' | 'Winter';
  year?: number;
  interests?: string[];
  home_time_zone?: string;
};

export function buildTripPayload(
  input: AddTripInput,
  defaults: { home_time_zone: string; default_time_format: '12h' | '24h' } | null,
): BuildResult {
  const errors: string[] = [];
  const name = input.name?.trim() ?? '';
  if (!name) errors.push('name: give the trip a name.');
  let exact_start_date: string | null = null;
  let exact_end_date: string | null = null;
  let approximate_timing: unknown = null;
  if (input.start_date || input.end_date) {
    if (!input.start_date || !isIsoDate(input.start_date)) errors.push('start_date: use YYYY-MM-DD.');
    if (!input.end_date || !isIsoDate(input.end_date)) errors.push('end_date: use YYYY-MM-DD.');
    if (input.start_date && input.end_date && isIsoDate(input.start_date) && isIsoDate(input.end_date)) {
      if (input.end_date < input.start_date) errors.push('end_date: the trip ends before it starts.');
      else if (daysBetween(input.start_date, input.end_date) > 365) errors.push('end_date: trips can be at most a year long.');
      exact_start_date = input.start_date;
      exact_end_date = input.end_date;
    }
    if (input.month || input.season) errors.push('Give exact dates or an approximate month/season, not both.');
  } else if (input.month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month)) errors.push('month: use YYYY-MM.');
    else approximate_timing = { mode: 'month', month: input.month };
  } else if (input.season) {
    if (!input.year || !Number.isInteger(input.year)) errors.push('year: give the year for the season.');
    else approximate_timing = { mode: 'season', season: input.season, year: input.year };
  }
  const home_time_zone = input.home_time_zone?.trim() || defaults?.home_time_zone || '';
  if (!home_time_zone || !isValidTimeZone(home_time_zone)) errors.push('home_time_zone: the owner\'s home time zone, e.g. America/Toronto.');
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    marked: [],
    payload: {
      name,
      exact_start_date,
      exact_end_date,
      approximate_timing,
      interests: (input.interests ?? []).map((x) => x.trim()).filter(Boolean),
      home_time_zone,
      default_time_format: defaults?.default_time_format ?? '24h',
    },
  };
}

export type UpdateTripInput = Partial<Omit<AddTripInput, 'name'>> & { name?: string; clear_timing?: boolean };

/**
 * Changes to a trip (owner, Dec 13, 2026). Fields not given stay as they are. Exact dates can
 * change one end only (the other is kept); a month or season replaces exact dates; clear_timing
 * removes the timing. Checked with the same rules as a new trip. `shrinks` is true when the new
 * exact dates leave out days the trip had (entries there keep their details but lose their day).
 */
export function buildTripUpdate(current: TripRow, input: UpdateTripInput): BuildResult & { shrinks?: boolean } {
  const timingGiven = !!(input.start_date || input.end_date || input.month || input.season || input.clear_timing);
  const merged: AddTripInput = {
    name: input.name ?? current.name,
    interests: input.interests ?? current.interests,
    home_time_zone: input.home_time_zone ?? current.home_time_zone,
  };
  const errors: string[] = [];
  if (input.clear_timing && (input.start_date || input.end_date || input.month || input.season)) errors.push('clear_timing: give either new timing or clear_timing, not both.');
  if (!timingGiven) {
    if (current.exact_start_date && current.exact_end_date) Object.assign(merged, { start_date: current.exact_start_date, end_date: current.exact_end_date });
  } else if (input.start_date || input.end_date) {
    merged.start_date = input.start_date ?? current.exact_start_date ?? undefined;
    merged.end_date = input.end_date ?? current.exact_end_date ?? undefined;
    if (input.month || input.season) Object.assign(merged, { month: input.month, season: input.season, year: input.year });
  } else if (input.month) merged.month = input.month;
  else if (input.season) Object.assign(merged, { season: input.season, year: input.year });
  const built = buildTripPayload(merged, { home_time_zone: current.home_time_zone, default_time_format: current.default_time_format });
  // Approximate timing not mentioned stays as it was.
  if (built.ok && !timingGiven && !(current.exact_start_date && current.exact_end_date)) built.payload.approximate_timing = current.approximate_timing ?? null;
  if (errors.length || !built.ok) return { ok: false, errors: [...errors, ...(built.ok ? [] : built.errors)] };
  built.payload.id = current.id;
  const p = built.payload as { exact_start_date: string | null; exact_end_date: string | null };
  const shrinks =
    !!current.exact_start_date && !!current.exact_end_date && (!p.exact_start_date || p.exact_start_date > current.exact_start_date || !p.exact_end_date || p.exact_end_date < current.exact_end_date);
  return { ...built, shrinks };
}

// ---------------------------------------------------------------------------------------------
// Google lookup right after Claude saves an address (owner, Dec 13, 2026): the same lookup the
// app runs (change G), through the app's maps function, so Claude can report what Google found.
// ---------------------------------------------------------------------------------------------

/** Whether a saved payload's address needs a Google lookup: new, changed, or never looked up. */
export function needsLookup(p: Record<string, unknown>, existing?: EntryRow): boolean {
  const address = typeof p.address === 'string' ? p.address.trim() : '';
  if (!address || p.type === 'Getting around' || p.breakfast_of) return false;
  if (!existing) return true;
  return normalize(existing.address ?? '') !== normalize(address) || !existing.address_lookup;
}

/**
 * The payload with the lookup's place ID, pin and Check flag, and Google's opening hours when
 * the place is trusted (no flag) and its type keeps hours. A failed lookup changes nothing, so
 * the app tries again when the trip is next open.
 */
export function applyLookup(p: Record<string, unknown>, outcome: LookupOutcome, hours: Period[] | null | undefined, now = new Date()): Record<string, unknown> {
  if (outcome.lookup.flag === 'failed') return p;
  const out: Record<string, unknown> = { ...p, address_lookup: outcome.lookup, latitude: outcome.latitude, longitude: outcome.longitude, pin_status: outcome.pin_status };
  if (hours !== undefined && !outcome.lookup.flag && hasHours(String(p.type ?? ''))) {
    const meta = { ...((p.custom_metadata as Record<string, unknown>) ?? {}) };
    meta[HOURS_KEY] = mergeGoogle((meta[HOURS_KEY] as OpeningHours | undefined) ?? null, hours, now);
    out.custom_metadata = meta;
  }
  return out;
}

/** The day a payload falls on: a stay's check-in, else its trip day. */
export function payloadDate(p: Record<string, unknown>, ctx: Pick<TripContext, 'days'>): string | null {
  const stay = p.stay as { check_in_day?: string | null } | null | undefined;
  return stay?.check_in_day ?? ctx.days.find((d) => d.id === p.day_id)?.date ?? null;
}

/** One line for Claude to pass on: what Google found, or why the owner should check it. */
export function lookupNote(outcome: LookupOutcome | null): string | undefined {
  if (!outcome) return undefined;
  const f = outcome.lookup.flag;
  if (f === 'failed') return 'The Google lookup did not run; the app will look the address up when the trip is next open.';
  if (!f) return `Google found it: ${outcome.lookup.google} (pinned on the map, with its Google place ID).`;
  return `Address to check in the app: ${FLAG_TEXT[f as keyof typeof FLAG_TEXT]}${outcome.lookup.google ? ` (Google: ${outcome.lookup.google})` : ''}. Tell the owner.`;
}

// ---------------------------------------------------------------------------------------------
// Results (plain JSON for Claude; times shown in local wall time with their zone)
// ---------------------------------------------------------------------------------------------

export const PROVIDER_NOTE = 'Nothing was cancelled or changed with the provider.';

// Owner decision (Dec 9, 2026): archive happens directly, without asking first. The result must
// read as a done action, never as a question, so it is not mistaken for a confirmation prompt.
export function archivedText(title: string): string {
  return `Done: "${title}" is archived. ${PROVIDER_NOTE} To undo, ask me to restore it or restore it in the app.`;
}

function local(at: string | null, zone: string | null): string | null {
  if (!at || !zone) return null;
  const l = utcToLocal(at, zone);
  return `${l.date} ${l.time} (${zone})`;
}

export function tripTiming(t: TripRow): string {
  if (t.exact_start_date && t.exact_end_date) return `${t.exact_start_date} to ${t.exact_end_date}`;
  const a = t.approximate_timing as { mode?: string; month?: string; season?: string; year?: number } | null;
  if (a?.mode === 'month') return `around ${a.month}`;
  if (a?.mode === 'season') return `${a.season} ${a.year}`;
  return 'dates not set';
}

/** "Mon: 09:00-17:00; …; Sun: Closed (from Google)", or undefined when none are stored. */
function hoursSummary(h: OpeningHours | undefined): string | undefined {
  if (!h) return undefined;
  const from = h.source === 'owner' ? 'the owner' : h.source === 'claude' ? 'Claude' : 'Google';
  return h.periods ? `${toText(h.periods).replace(/\n/g, '; ')} (from ${from})` : `not known (looked up with ${from})`;
}

export function summarizeEntry(e: EntryRow, ctx: TripContext, appUrl: string) {
  const day = e.day_id ? ctx.days.find((d) => d.id === e.day_id) : undefined;
  const place = e.place_id ? ctx.places.find((p) => p.id === e.place_id) : undefined;
  const toCheck = Object.keys(e.ai_fields ?? {});
  return {
    entry_id: e.id,
    title: e.title,
    type: e.type,
    stage: e.archived_at ? 'archived' : e.stage,
    booking_status: e.parent_entry_id ? 'in tour' : e.booking_status,
    day: day?.date ?? null,
    place: place?.name ?? null,
    starts: local(e.start_at, e.start_time_zone),
    ends: local(e.end_at, e.end_time_zone),
    stay: e.stay
      ? {
          place_name: e.stay.place_name,
          check_in: e.stay.check_in_day,
          check_out: e.stay.check_out_day ?? addDays(e.stay.check_in_day, e.stay.nights),
          nights: e.stay.nights,
          check_in_policy: e.stay.check_in_time?.slice(0, 5) ?? null,
          check_out_policy: e.stay.check_out_time?.slice(0, 5) ?? null,
          planned_arrival: local(e.start_at, e.start_time_zone),
          planned_departure: local(e.end_at, e.end_time_zone ?? e.start_time_zone),
          breakfast_included: !!e.stay.breakfast_included,
        }
      : undefined,
    transport: e.transport
      ? {
          mode: e.transport.transport_mode,
          from: e.transport.origin,
          to: e.transport.destination,
          departs: local(e.transport.departure_at, e.transport.departure_time_zone),
          arrives: local(e.transport.arrival_at, e.transport.arrival_time_zone),
        }
      : undefined,
    address: e.address,
    // The app looks the original address up with Google; Claude sees the result and any doubt.
    google_address: e.address_lookup?.google ?? undefined,
    address_check: e.address_lookup?.flag ?? undefined,
    opening_hours: hoursSummary(e.custom_metadata?.[HOURS_KEY] as OpeningHours | undefined),
    meeting_point: typeof e.custom_metadata?.[MEETING_KEY] === 'string' ? (e.custom_metadata[MEETING_KEY] as string) : undefined,
    website: e.website,
    source_url: e.source_url,
    notes: e.notes,
    added_from_claude: e.created_via === 'claude',
    to_check: toCheck.length ? toCheck : undefined,
    sources: sourceGroups(e.custom_metadata, e.ai_fields).map((g) => `${g.paths.join(', ')}: ${g.source}`),
    missing: missingOf(e.custom_metadata),
    time: e.start_at || e.transport?.departure_at ? (timeFixed(e) ? 'fixed' : 'flexible') : undefined,
    link: `${appUrl}trip/${e.trip_id}`,
  };
}

export function summarizeTrip(ctx: TripContext, counts: { to_book_count: number; missing_nights: number; entry_count: number } | null, appUrl: string) {
  const placeById = new Map(ctx.places.map((p) => [p.id, p.name]));
  const last = ctx.days.length ? ctx.days[ctx.days.length - 1].date : null;
  return {
    trip_id: ctx.trip.id,
    name: ctx.trip.name,
    timing: tripTiming(ctx.trip),
    archived: !!ctx.trip.archived_at,
    home_time_zone: ctx.trip.home_time_zone,
    places: ctx.places.map((p) => ({ name: p.name, country: p.country, first_day: p.first_day, last_day: p.last_day, nights: p.night_count })),
    days: ctx.days.map((d) => ({ date: d.date, place: d.place_id ? placeById.get(d.place_id) ?? null : null })),
    nights_without_a_stay: ctx.days.filter((d) => d.date !== last && d.night_covered === false).map((d) => d.date),
    to_book: counts?.to_book_count ?? 0,
    entries: counts?.entry_count ?? 0,
    note: 'Places, days, nights and counts are calculated by the app. Report them as given; do not recalculate them.',
    link: `${appUrl}trip/${ctx.trip.id}`,
  };
}

// ---------------------------------------------------------------------------------------------
// Place Guide (change L): seven plain-text sections Claude can fill, each with its source
// ---------------------------------------------------------------------------------------------

/** The connector's section names and the guide columns they fill, in the app's order. */
export const GUIDE_SECTIONS = {
  visa_border: { column: 'visa_border_rules', title: 'Visa and border' },
  weather_clothing: { column: 'weather_clothing', title: 'Weather and clothing' },
  local_currency: { column: 'currency_exchange', title: 'Local currency' },
  language_phrases: { column: 'language', title: 'Language and key phrases' },
  ride_apps: { column: 'ride_apps', title: 'Ride apps' },
  health_advisory: { column: 'health_advisories', title: 'Health advisory' },
  scams: { column: 'scams', title: 'Scams' },
} as const;
export type GuideSectionName = keyof typeof GUIDE_SECTIONS;

export type GuideRow = {
  place_key: string;
  visa_border_rules: string | null;
  weather_clothing: string | null;
  currency_exchange: string | null;
  language: string | null;
  ride_apps: string | null;
  health_advisories: string | null;
  scams: string | null;
  currency_code: string | null;
  ai_fields: Record<string, string> | null;
  sources: Record<string, string> | null;
  /** Budget estimates (V1.3), in the local currency. */
  room_rate?: number | null;
  meal_rate?: number | null;
  rooms?: number | null;
  tables?: number | null;
};
export type GuidePlace = { name: string; place_key: string; country: string | null };
export type GuideInput = Partial<Record<GuideSectionName, string | null>> & {
  currency_code?: string | null;
  source?: string | null;
  /** Budget estimates in the local currency: nightly room rate, one meal for one table. */
  room_rate?: number | null;
  meal_rate?: number | null;
  /** Rooms per night and tables per meal (how the owner travels). */
  rooms?: number | null;
  tables?: number | null;
};

/** The trip's place by name (a place visited twice shares one guide). */
export function findGuidePlace(places: GuidePlace[], name: string): GuidePlace | { error: string } {
  const want = normalizeName(name);
  const hit = places.find((p) => normalizeName(p.name) === want || p.place_key === want);
  if (hit) return hit;
  const names = [...new Set(places.map((p) => p.name))];
  return { error: names.length ? `No place called "${name}" in this trip. Its places: ${names.join(', ')}.` : 'This trip has no places yet: they come from its stays.' };
}

/**
 * The guide change for update_guide: the sections given (null or '' empties one), each marked
 * To check with this source until the owner checks or edits it in the app.
 */
export function buildGuidePatch(current: GuideRow | null, input: GuideInput, now: string): { ok: true; patch: Record<string, unknown>; changed: string[] } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const ai = { ...(current?.ai_fields ?? {}) };
  const sources = { ...(current?.sources ?? {}) };
  const patch: Record<string, unknown> = {};
  const changed: string[] = [];
  const source = (input.source ?? '').trim();
  for (const [name, def] of Object.entries(GUIDE_SECTIONS) as [GuideSectionName, (typeof GUIDE_SECTIONS)[GuideSectionName]][]) {
    if (!has(input, name)) continue;
    const value = (input[name] ?? '').replace(/[ \t]+$/gm, '').trim() || null;
    patch[def.column] = value;
    changed.push(def.title);
    if (value) {
      if (!source) errors.push(`Give source: where the ${def.title} text came from (for example gov.uk or the official tourism site).`);
      ai[def.column] = now;
      sources[def.column] = source;
    } else {
      delete ai[def.column];
      delete sources[def.column];
    }
  }
  if (has(input, 'currency_code')) {
    const c = (input.currency_code ?? '').trim().toUpperCase();
    if (c && !/^[A-Z]{3}$/.test(c)) errors.push('currency_code must be the three-letter code, e.g. VND.');
    patch.currency_code = c || null;
    changed.push('Currency code');
    if (c) ai.currency_code = now;
    else delete ai.currency_code;
  }
  // Budget estimates (V1.3): Claude's rates need no checking (owner, Dec 14, 2026); the source is kept.
  for (const [key, title] of [['room_rate', 'Room rate'], ['meal_rate', 'Meal rate']] as const) {
    if (!has(input, key)) continue;
    const v = input[key];
    if (v != null && (typeof v !== 'number' || !Number.isFinite(v) || v < 0)) errors.push(`${key}: a non-negative amount in the local currency, e.g. 1200000.`);
    patch[key] = v ?? null;
    changed.push(title);
    delete ai[key];
    if (v != null) {
      if (!source) errors.push(`Give source: where the ${title.toLowerCase()} came from (for example booking.com prices or a travel guide).`);
      sources[key] = source;
    } else delete sources[key];
  }
  for (const [key, title] of [['rooms', 'Rooms'], ['tables', 'Tables']] as const) {
    if (!has(input, key)) continue;
    const v = input[key] ?? 1;
    if (!Number.isInteger(v) || v < 0 || v > 20) errors.push(`${key}: a whole number from 0 to 20.`);
    patch[key] = v;
    changed.push(title);
  }
  if (!changed.length) errors.push('Give at least one section to change.');
  if (errors.length) return { ok: false, errors: [...new Set(errors)] };
  return { ok: true, patch: { ...patch, ai_fields: ai, sources }, changed };
}

/** A guide as Claude reads it: each section's text, and which are still To check. */
export function summarizeGuide(place: GuidePlace, row: GuideRow | null) {
  const ai = row?.ai_fields ?? {};
  const out: Record<string, unknown> = { place: place.name, country: place.country };
  for (const [name, def] of Object.entries(GUIDE_SECTIONS) as [GuideSectionName, (typeof GUIDE_SECTIONS)[GuideSectionName]][]) {
    const v = row?.[def.column] ?? null;
    out[name] = v;
  }
  out.currency_code = row?.currency_code ?? null;
  out.budget_estimates = {
    currency: row?.currency_code ?? `not set: the currency of ${place.country ?? 'the country'} (set currency_code with the rates)`,
    room_rate: row?.room_rate ?? null,
    meal_rate: row?.meal_rate ?? null,
    rooms: row?.rooms ?? 1,
    tables: row?.tables ?? 1,
    sources: Object.fromEntries((['room_rate', 'meal_rate'] as const).filter((k) => row?.sources?.[k]).map((k) => [k, row!.sources![k]])),
  };
  const toCheck = (Object.entries(GUIDE_SECTIONS) as [GuideSectionName, (typeof GUIDE_SECTIONS)[GuideSectionName]][])
    .filter(([, d]) => ai[d.column])
    .map(([n, d]) => `${n} (source: ${row?.sources?.[d.column] || 'not given'})`);
  out.to_check = toCheck;
  return out;
}

/** Payments as Claude reads and writes them: local dates, amounts, paid or not. */
export function paymentsOut(rows: PaymentRow[] | undefined, homeZone: string) {
  return (rows ?? [])
    .map((p) => {
      const zone = p.due_time_zone ?? homeZone;
      return {
        label: p.label,
        amount: p.amount,
        currency: p.currency,
        due_date: p.due_at ? utcToLocal(p.due_at, zone).date : null,
        paid: !!p.paid_at,
        paid_date: p.paid_at ? utcToLocal(p.paid_at, zone).date : null,
        time_zone: zone,
        home_amount: p.home_amount ?? null,
      };
    })
    .sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''));
}

/** Cancellation deadlines as Claude reads and writes them: local date and time with the zone. */
export function deadlinesOut(rows: DeadlineRow[] | undefined) {
  return (rows ?? [])
    .map((d) => {
      const l = utcToLocal(d.deadline_at, d.deadline_time_zone);
      return { date: l.date, time: l.time, time_zone: d.deadline_time_zone, description: d.description, penalty: d.penalty_text };
    })
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
}
