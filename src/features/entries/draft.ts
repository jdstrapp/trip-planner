// Entry editor model: converts a saved entry to editable text fields and back to a
// save_entry payload, with field-level validation. Invalid input is never committed.
import type { Entry, EntryPayload, TransportMode, TripDay } from '@/data/models';
import { addDays, formatDateRange, isIsoDate } from '@/domain/dates';
import type { AddressLookup } from '@/domain/addressCheck';
import { defaultBookingStatus, type BookingStatus, type Stage } from '@/domain/entryTypes';
import { clearEditedFields, type AiFields } from '@/domain/review';
import { isValidTimeZone, localToUtc, parseTypedTime, utcToLocal } from '@/domain/time';

export type StayDraft = {
  place_name: string;
  country: string;
  check_in_day: string;
  check_in_time: string;
  nights: string;
  check_out_time: string;
  accommodation_name: string;
  /**
   * Itinerary times, local; blank means not set yet (the policy time shows instead). Saved as the
   * entry's own start (check-in day) and end (check-out day), change O.
   */
  planned_arrival_time: string;
  planned_departure_time: string;
  breakfast_included: boolean;
};

export type TransportDraft = {
  transport_mode: TransportMode;
  origin: string;
  destination: string;
  dep_date: string;
  dep_time: string;
  dep_zone: string;
  arr_date: string;
  arr_time: string;
  arr_zone: string;
  provider_number: string;
  seats: string;
  route_reference: string;
};

export type BookingDraft = {
  confirmation_number: string;
  total: string;
  currency: string;
  unit: string;
  booked_through: string;
  booked_on: string;
  book_by: string;
  terms: string;
  booking_phone: string;
};

export type PaymentDraft = { label: string; amount: string; currency: string; due_date: string; paid: boolean; paid_at: string | null };
export type DeadlineDraft = { date: string; time: string; description: string; penalty_text: string };

export type EntryDraft = {
  id?: string;
  trip_id: string;
  title: string;
  description: string;
  type: string;
  stage: Stage;
  booking_status: BookingStatus;
  parent_entry_id: string | null;
  place_id: string | null;
  date: string;
  start_time: string;
  end_date: string;
  end_time: string;
  zone: string;
  address: string;
  address_lookup: AddressLookup | null;
  local_name: string;
  local_address: string;
  phone: string;
  website: string;
  email: string;
  reserve_url: string;
  notes: string;
  source: string;
  source_url: string;
  ai_fields: AiFields;
  checked_at: string | null;
  pin_status: Entry['pin_status'];
  latitude: number | null;
  longitude: number | null;
  custom_metadata: Record<string, unknown>;
  stay: StayDraft | null;
  transport: TransportDraft | null;
  booking: BookingDraft | null;
  payments: PaymentDraft[];
  deadlines: DeadlineDraft[];
};

export type DraftContext = {
  days: TripDay[];
  tripStart: string | null;
  tripEnd: string | null;
  /** Zone used when an entry has none yet (the trip's home zone). */
  defaultZone: string;
  /** A stay's local time zone on its check-in day (for generated breakfasts). */
  stayZone?: (checkInDay: string) => string;
  /** The zone of the trip's place on a date (a stay's arrival and departure times). */
  zoneOn?: (date: string) => string;
};

const s = (v: string | number | null | undefined) => (v == null ? '' : String(v));
const nn = (v: string) => (v.trim() === '' ? null : v.trim());
const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '');

export function newDraft(trip_id: string, zone: string, init: Partial<EntryDraft> = {}): EntryDraft {
  const type = init.type ?? 'Sites';
  return {
    trip_id,
    title: '',
    description: '',
    type,
    stage: 'idea',
    booking_status: defaultBookingStatus(type),
    parent_entry_id: null,
    place_id: null,
    date: '',
    start_time: '',
    end_date: '',
    end_time: '',
    zone,
    address: '',
    address_lookup: null,
    local_name: '',
    local_address: '',
    phone: '',
    website: '',
    email: '',
    reserve_url: '',
    notes: '',
    source: '',
    source_url: '',
    ai_fields: {},
    checked_at: null,
    pin_status: 'missing',
    latitude: null,
    longitude: null,
    custom_metadata: {},
    stay: type === 'Stay' ? emptyStay() : null,
    transport: type === 'Getting around' ? { ...emptyTransport(zone), transport_mode: guessMode(init.title ?? '') } : null,
    booking: null,
    payments: [],
    deadlines: [],
    ...init,
  };
}

export function emptyStay(): StayDraft {
  return {
    place_name: '',
    country: '',
    check_in_day: '',
    check_in_time: '',
    nights: '1',
    check_out_time: '',
    accommodation_name: '',
    planned_arrival_time: '',
    planned_departure_time: '',
    breakfast_included: false,
  };
}

export function emptyTransport(zone: string): TransportDraft {
  return {
    transport_mode: 'flight',
    origin: '',
    destination: '',
    dep_date: '',
    dep_time: '',
    dep_zone: zone,
    arr_date: '',
    arr_time: '',
    arr_zone: zone,
    provider_number: '',
    seats: '',
    route_reference: '',
  };
}

export function emptyBooking(currency: string): BookingDraft {
  return {
    confirmation_number: '',
    total: '',
    currency,
    unit: '',
    booked_through: '',
    booked_on: '',
    book_by: '',
    terms: '',
    booking_phone: '',
  };
}

export function entryToDraft(e: Entry, ctx: DraftContext): EntryDraft {
  const zone = e.start_time_zone ?? ctx.defaultZone;
  const start = e.start_at ? utcToLocal(e.start_at, zone) : null;
  const endZone = e.end_time_zone ?? zone;
  const end = e.end_at ? utcToLocal(e.end_at, endZone) : null;
  const dayDate = e.day_id ? ctx.days.find((d) => d.id === e.day_id)?.date ?? '' : '';
  const t = e.transport;
  const dep = t?.departure_at && t.departure_time_zone ? utcToLocal(t.departure_at, t.departure_time_zone) : null;
  const arr = t?.arrival_at && t.arrival_time_zone ? utcToLocal(t.arrival_at, t.arrival_time_zone) : null;
  return {
    id: e.id,
    trip_id: e.trip_id,
    title: e.title,
    description: s(e.description),
    type: e.type,
    stage: e.stage,
    booking_status: e.booking_status,
    parent_entry_id: e.parent_entry_id,
    place_id: e.place_id,
    date: e.stay ? '' : start?.date ?? dayDate,
    start_time: e.stay ? '' : start?.time ?? '',
    end_date: !e.stay && end && end.date !== start?.date ? end.date : '',
    end_time: e.stay ? '' : end?.time ?? '',
    zone,
    address: s(e.address),
    address_lookup: e.address_lookup ?? null,
    local_name: s(e.local_name),
    local_address: s(e.local_address),
    phone: s(e.phone),
    website: s(e.website),
    email: s(e.email),
    reserve_url: s(e.reserve_url),
    notes: s(e.notes),
    source: s(e.source),
    source_url: s(e.source_url),
    ai_fields: e.ai_fields ?? {},
    checked_at: e.checked_at,
    pin_status: e.pin_status,
    latitude: e.latitude,
    longitude: e.longitude,
    custom_metadata: e.custom_metadata ?? {},
    stay: e.stay
      ? {
          place_name: e.stay.place_name,
          country: s(e.stay.country),
          check_in_day: e.stay.check_in_day,
          check_in_time: hhmm(e.stay.check_in_time),
          nights: String(e.stay.nights),
          check_out_time: hhmm(e.stay.check_out_time),
          accommodation_name: s(e.stay.accommodation_name),
          planned_arrival_time: start?.time ?? '',
          planned_departure_time: end?.time ?? '',
          breakfast_included: !!e.stay.breakfast_included,
        }
      : null,
    transport: t
      ? {
          transport_mode: t.transport_mode,
          origin: s(t.origin),
          destination: s(t.destination),
          dep_date: dep?.date ?? '',
          dep_time: dep?.time ?? '',
          dep_zone: t.departure_time_zone ?? ctx.defaultZone,
          arr_date: arr?.date ?? '',
          arr_time: arr?.time ?? '',
          arr_zone: t.arrival_time_zone ?? ctx.defaultZone,
          provider_number: s(t.provider_number),
          seats: s(t.seats),
          route_reference: s(t.route_reference),
        }
      : null,
    booking: e.booking
      ? {
          confirmation_number: s(e.booking.confirmation_number),
          total: s(e.booking.total),
          currency: s(e.booking.currency),
          unit: s(e.booking.unit),
          booked_through: s(e.booking.booked_through),
          booked_on: s(e.booking.booked_on),
          book_by: s(e.booking.book_by),
          terms: s(e.booking.terms),
          booking_phone: s(e.booking.booking_phone),
        }
      : null,
    payments: e.payments.map((p) => ({
      label: s(p.label),
      amount: s(p.amount),
      currency: s(p.currency),
      due_date: p.due_at ? utcToLocal(p.due_at, p.due_time_zone ?? ctx.defaultZone).date : '',
      paid: !!p.paid_at,
      paid_at: p.paid_at,
    })),
    deadlines: e.deadlines.map((d) => {
      const l = utcToLocal(d.deadline_at, d.deadline_time_zone);
      return { date: l.date, time: l.time, description: s(d.description), penalty_text: s(d.penalty_text) };
    }),
  };
}

export type DraftErrors = Record<string, string>;

export type DraftResult = { ok: true; payload: EntryPayload } | { ok: false; errors: DraftErrors };

const MONEY = /^\d+(\.\d{1,2})?$/;
const CURRENCY = /^[A-Z]{3}$/;

function tripRangeText(ctx: DraftContext) {
  return ctx.tripStart && ctx.tripEnd ? formatDateRange(ctx.tripStart, ctx.tripEnd) : '';
}

/**
 * Validates and converts a draft. `original` (the draft as loaded) is used to clear the
 * AI review marker of every field the owner changed.
 */
export function draftToPayload(d: EntryDraft, ctx: DraftContext, original?: EntryDraft, now = new Date()): DraftResult {
  const errors: DraftErrors = {};
  const isStay = d.type === 'Stay';
  const isTransport = d.type === 'Getting around';

  if (!d.title.trim()) errors.title = 'Give the entry a name.';
  if (!d.type.trim()) errors.type = 'Choose a type.';

  // When (not for stays and transport, which have their own dates).
  let start_at: string | null = null;
  let end_at: string | null = null;
  let start_time_zone: string | null = null;
  let end_time_zone: string | null = null;
  let day_id: string | null = null;
  if (!isStay && !isTransport) {
    const startTime = parseTypedTime(d.start_time);
    const endTime = parseTypedTime(d.end_time);
    if (startTime === null) errors.start_time = 'Enter a time such as 15:30 or 3:30 pm.';
    if (endTime === null) errors.end_time = 'Enter a time such as 17:00 or 5 pm.';
    if (d.date && !isIsoDate(d.date)) errors.date = 'Enter the date as YYYY-MM-DD.';
    if (d.end_date && !isIsoDate(d.end_date)) errors.end_date = 'Enter the date as YYYY-MM-DD.';
    if ((startTime || endTime) && !d.date) errors.date = 'Add a date for this time.';
    if (endTime && !startTime) errors.start_time = 'Add a start time before an end time.';
    if ((startTime || endTime) && !isValidTimeZone(d.zone)) errors.zone = 'Enter a time zone such as Europe/Lisbon or +01:00.';
    if (!errors.date && !errors.start_time && !errors.zone && startTime && d.date) {
      start_at = localToUtc(d.date, startTime, d.zone);
      start_time_zone = d.zone;
      if (endTime && !errors.end_time && !errors.end_date) {
        end_at = localToUtc(d.end_date || d.date, endTime, d.zone);
        end_time_zone = d.zone;
        if (end_at < start_at) errors.end_time = 'The end is before the start.';
      }
    } else if (!errors.date && d.date && !startTime) {
      if (d.end_date) errors.end_date = 'Add times to give an entry an end date.';
      const day = ctx.days.find((x) => x.date === d.date);
      if (day) day_id = day.id;
      else if (!ctx.days.length) errors.date = 'Set exact trip dates before putting entries on a day.';
      else errors.date = `Choose a date within the trip (${tripRangeText(ctx)}).`;
    }
  }

  // Stay.
  let stay: EntryPayload['stay'] = null;
  if (isStay) {
    const st = d.stay ?? emptyStay();
    const inTime = parseTypedTime(st.check_in_time);
    const outTime = parseTypedTime(st.check_out_time);
    const nights = Number(st.nights);
    if (!st.place_name.trim()) errors['stay.place_name'] = 'Enter the town or area, e.g. Lisbon.';
    if (!isIsoDate(st.check_in_day)) errors['stay.check_in_day'] = 'Enter the check-in date as YYYY-MM-DD.';
    if (!Number.isInteger(nights) || nights < 1 || nights > 366) errors['stay.nights'] = 'Enter a whole number of nights (1 or more).';
    if (inTime === null) errors['stay.check_in_time'] = 'Enter a time such as 15:00 or 3 pm.';
    if (outTime === null) errors['stay.check_out_time'] = 'Enter a time such as 11:00 or 11 am.';
    const arrive = parseTypedTime(st.planned_arrival_time ?? '');
    const leave = parseTypedTime(st.planned_departure_time ?? '');
    if (arrive === null) errors['stay.planned_arrival_time'] = 'Enter a time such as 13:30 or 1:30 pm.';
    if (leave === null) errors['stay.planned_departure_time'] = 'Enter a time such as 10:00 or 10 am.';
    stay = {
      place_name: st.place_name.trim(),
      country: nn(st.country),
      check_in_day: st.check_in_day,
      check_in_time: inTime || null,
      nights,
      check_out_time: outTime || null,
      accommodation_name: nn(st.accommodation_name),
      breakfast_included: !!st.breakfast_included,
    };
    // One start -> end (change O): arrival on the check-in day, departure on the check-out day,
    // in the zone of the place on those days.
    if (isIsoDate(st.check_in_day) && !errors['stay.nights']) {
      const out = addDays(st.check_in_day, nights);
      const zoneAt = (date: string) => {
        const z = ctx.zoneOn?.(date) ?? ctx.stayZone?.(st.check_in_day) ?? d.zone;
        return isValidTimeZone(z) ? z : ctx.defaultZone;
      };
      if (arrive) {
        start_time_zone = zoneAt(st.check_in_day);
        start_at = localToUtc(st.check_in_day, arrive, start_time_zone);
      }
      if (leave) {
        // The hotel is left in the place slept in the night before.
        end_time_zone = zoneAt(addDays(out, -1));
        end_at = localToUtc(out, leave, end_time_zone);
      }
    }
  }

  // Transport.
  let transport: EntryPayload['transport'] = null;
  if (isTransport) {
    const t = d.transport ?? emptyTransport(ctx.defaultZone);
    const conv = (date: string, time: string, zone: string, key: 'dep' | 'arr') => {
      const parsed = parseTypedTime(time);
      if (parsed === null) {
        errors[`transport.${key}_time`] = 'Enter a time such as 08:45 or 8:45 am.';
        return null;
      }
      if (date && !isIsoDate(date)) {
        errors[`transport.${key}_date`] = 'Enter the date as YYYY-MM-DD.';
        return null;
      }
      if (!parsed && !date) return null;
      if (!date) {
        errors[`transport.${key}_date`] = 'Add a date for this time.';
        return null;
      }
      if (!parsed) {
        errors[`transport.${key}_time`] = 'Add a time for this date.';
        return null;
      }
      if (!isValidTimeZone(zone)) {
        errors[`transport.${key}_zone`] = 'Enter a time zone such as Europe/Lisbon or +01:00.';
        return null;
      }
      return localToUtc(date, parsed, zone);
    };
    const departure_at = conv(t.dep_date, t.dep_time, t.dep_zone, 'dep');
    const arrival_at = conv(t.arr_date, t.arr_time, t.arr_zone, 'arr');
    if (departure_at && arrival_at && arrival_at < departure_at) errors['transport.arr_time'] = 'Arrival is before departure.';
    transport = {
      transport_mode: t.transport_mode,
      origin: nn(t.origin),
      destination: nn(t.destination),
      departure_at,
      departure_time_zone: departure_at ? t.dep_zone : null,
      arrival_at,
      arrival_time_zone: arrival_at ? t.arr_zone : null,
      provider_number: nn(t.provider_number),
      seats: nn(t.seats),
      route_reference: nn(t.route_reference),
    };
  }

  // Booking details.
  let booking: EntryPayload['booking'] = null;
  if (d.booking) {
    const b = d.booking;
    if (b.total.trim() && !MONEY.test(b.total.trim())) errors['booking.total'] = 'Enter an amount such as 120 or 120.50.';
    if (b.currency.trim() && !CURRENCY.test(b.currency.trim().toUpperCase())) errors['booking.currency'] = 'Enter a three-letter code such as EUR.';
    if (b.booked_on && !isIsoDate(b.booked_on)) errors['booking.booked_on'] = 'Enter the date as YYYY-MM-DD.';
    if (b.book_by && !isIsoDate(b.book_by)) errors['booking.book_by'] = 'Enter the date as YYYY-MM-DD.';
    booking = {
      confirmation_number: nn(b.confirmation_number),
      total: b.total.trim() ? Number(b.total) : null,
      currency: nn(b.currency.toUpperCase()),
      unit: nn(b.unit),
      booked_through: nn(b.booked_through),
      booked_on: nn(b.booked_on),
      terms: nn(b.terms),
      book_by: nn(b.book_by),
      booking_phone: nn(b.booking_phone),
    };
  }

  const payments = d.payments.map((p, i) => {
    if (p.amount.trim() && !MONEY.test(p.amount.trim())) errors[`payments.${i}.amount`] = 'Enter an amount such as 120 or 120.50.';
    if (p.currency.trim() && !CURRENCY.test(p.currency.trim().toUpperCase())) errors[`payments.${i}.currency`] = 'Three letters, e.g. EUR.';
    if (p.due_date && !isIsoDate(p.due_date)) errors[`payments.${i}.due_date`] = 'Enter the date as YYYY-MM-DD.';
    const due_at = p.due_date && isIsoDate(p.due_date) ? localToUtc(p.due_date, '00:00', ctx.defaultZone) : null;
    return {
      label: nn(p.label),
      amount: p.amount.trim() ? Number(p.amount) : null,
      currency: nn(p.currency.toUpperCase()),
      due_at,
      due_time_zone: due_at ? ctx.defaultZone : null,
      paid_at: p.paid ? p.paid_at ?? now.toISOString() : null,
    };
  });

  const deadlines = d.deadlines.map((x, i) => {
    const time = parseTypedTime(x.time);
    if (!isIsoDate(x.date)) errors[`deadlines.${i}.date`] = 'Enter the date as YYYY-MM-DD.';
    if (time === null) errors[`deadlines.${i}.time`] = 'Enter a time such as 23:59.';
    const ok = isIsoDate(x.date) && time !== null;
    return {
      deadline_at: ok ? localToUtc(x.date, time || '23:59', d.zone && isValidTimeZone(d.zone) ? d.zone : ctx.defaultZone) : '',
      deadline_time_zone: d.zone && isValidTimeZone(d.zone) ? d.zone : ctx.defaultZone,
      description: nn(x.description),
      penalty_text: nn(x.penalty_text),
    };
  });

  if (d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) errors.email = 'Enter a valid email address.';
  for (const k of ['website', 'reserve_url', 'source_url'] as const) {
    if (d[k].trim() && !/^https?:\/\/\S+$/i.test(d[k].trim())) errors[k] = 'Enter a full link starting with https://';
  }

  if (Object.keys(errors).length) return { ok: false, errors };

  // Tour nights have no booking of their own.
  const booking_status: BookingStatus = d.parent_entry_id ? 'not_needed' : d.booking_status;
  const ai_fields = original ? clearEditedFields(d.ai_fields, original, d) : d.ai_fields;

  return {
    ok: true,
    payload: {
      ...(d.id ? { id: d.id } : {}),
      ...(isStay && ctx.stayZone && stay && isIsoDate(stay.check_in_day) ? { breakfast_time_zone: ctx.stayZone(stay.check_in_day) } : {}),
      trip_id: d.trip_id,
      title: d.title.trim(),
      description: nn(d.description),
      type: d.type.trim(),
      stage: d.stage,
      booking_status,
      place_id: d.place_id,
      day_id,
      start_at,
      end_at,
      start_time_zone,
      end_time_zone,
      address: nn(d.address),
      address_lookup: nn(d.address) ? d.address_lookup : null,
      local_address: nn(d.local_address),
      local_name: nn(d.local_name),
      phone: nn(d.phone),
      website: nn(d.website),
      email: nn(d.email),
      reserve_url: nn(d.reserve_url),
      notes: nn(d.notes),
      source: nn(d.source),
      source_url: nn(d.source_url),
      checked_at: d.checked_at,
      pin_status: d.pin_status,
      latitude: d.latitude,
      longitude: d.longitude,
      ai_fields,
      parent_entry_id: d.parent_entry_id,
      custom_metadata: d.custom_metadata,
      stay,
      transport,
      booking,
      payments,
      deadlines,
    },
  };
}

/**
 * Booking change. Marking an Idea or Shortlisted entry as Booked moves it to Planned
 * (owner decision, Dec 9, 2026; the database applies the same rule).
 */
export function changeBooking(d: EntryDraft, booking_status: BookingStatus): EntryDraft {
  const promote = booking_status === 'booked' && d.booking_status !== 'booked' && (d.stage === 'idea' || d.stage === 'shortlisted');
  return { ...d, booking_status, stage: promote ? 'planned' : d.stage };
}

/** Type change: keeps booking and booking state; adds the parts the new type needs. */
export function changeType(d: EntryDraft, type: string, defaultZone: string): EntryDraft {
  return {
    ...d,
    type,
    stay: type === 'Stay' ? d.stay ?? emptyStay() : d.stay,
    transport: type === 'Getting around' ? d.transport ?? { ...emptyTransport(defaultZone), transport_mode: guessMode(d.title) } : d.transport,
  };
}

/**
 * A new journey's mode from its name: "Private transfer" is a ride, "Train to Hue" a train,
 * "Car rental" a rental car; anything else starts as a flight. The owner can change it.
 */
export function guessMode(title: string): TransportMode {
  const t = title.toLowerCase();
  if (/rental car|car rental|car hire|hire car|rent a car/.test(t)) return 'rental_car';
  if (/\btrain\b|\brail\b|railway|shinkansen/.test(t)) return 'train';
  if (/\bflight\b|\bfly\b|airline/.test(t)) return 'flight';
  if (/transfer|taxi|\bride\b|grab|uber|driver|\bcar\b|\bbus\b|shuttle|\bvan\b|limousine|pick-?up/.test(t)) return 'ride';
  return 'flight';
}
