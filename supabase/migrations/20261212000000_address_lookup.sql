-- Change G (16-change-set-dec-12.md, owner agreed Dec 12, 2026): two addresses.
-- entries.address stays the ORIGINAL address, as entered. entries.address_lookup holds Google's
-- address from the lookup and its "Check" flag: {"google": text|null, "flag": text|null, "at": iso}.
-- Maps, pins and directions use Google's address; the app does the lookup and the flag rules.

alter table public.entries
  add column address_lookup jsonb
    check (address_lookup is null
           or (jsonb_typeof(address_lookup) = 'object'
               and ((address_lookup ->> 'flag') is null
                    or (address_lookup ->> 'flag') in ('not_found', 'several', 'imprecise', 'partial', 'mismatch', 'far', 'failed'))));

comment on column public.entries.address is 'Original address, as entered (typed, pasted, from Claude or an email).';
comment on column public.entries.address_lookup is
  'Google lookup of the original address: {"google": formatted address or null, "flag": null or why it needs checking, "at": when}. Null = not looked up yet.';

-- An address changed without a new lookup (for example by the Claude connector): the old lookup
-- and pin no longer belong to it. Clear them so the app looks the new address up.
create function public.clear_stale_address_lookup()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.address is distinct from old.address
     and new.address_lookup is not distinct from old.address_lookup then
    new.address_lookup := null;
    new.pin_status := 'missing';
    new.latitude := null;
    new.longitude := null;
  end if;
  return new;
end;
$$;

create trigger entries_clear_stale_address_lookup
  before update of address on public.entries
  for each row execute function public.clear_stale_address_lookup();

-- save_entry: as in 20261210000000, plus address_lookup. An update without the key keeps the
-- stored lookup (the trigger above clears it if the address changed).
create or replace function public.save_entry(p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_trip uuid := (p ->> 'trip_id')::uuid;
  v_old_trip uuid;
  r public.entries;
  x jsonb;
begin
  r := jsonb_populate_record(null::public.entries, p);

  if v_id is null then
    insert into public.entries (
      trip_id, title, description, type, stage, booking_status, place_id, day_id,
      start_at, end_at, start_time_zone, end_time_zone, address, local_address, local_name,
      phone, website, email, reserve_url, notes, source, source_url, checked_at, pin_status,
      latitude, longitude, ai_fields, parent_entry_id, custom_metadata, breakfast_of,
      address_lookup)
    values (
      v_trip, r.title, r.description, r.type, coalesce(r.stage, 'idea'), r.booking_status,
      r.place_id, r.day_id, r.start_at, r.end_at, r.start_time_zone, r.end_time_zone,
      r.address, r.local_address, r.local_name, r.phone, r.website, r.email, r.reserve_url,
      r.notes, r.source, r.source_url, r.checked_at, coalesce(r.pin_status, 'missing'),
      r.latitude, r.longitude, coalesce(r.ai_fields, '{}'::jsonb), r.parent_entry_id,
      coalesce(r.custom_metadata, '{}'::jsonb), r.breakfast_of,
      r.address_lookup)
    returning id into v_id;
  else
    select trip_id into v_old_trip from public.entries where id = v_id;
    if not found then
      raise exception 'Entry not found' using errcode = 'P0002';
    end if;
    if v_old_trip <> v_trip then
      raise exception 'An entry cannot move to another trip' using errcode = '22023';
    end if;
    update public.entries set
      title = r.title, description = r.description, type = r.type,
      stage = coalesce(r.stage, stage), booking_status = r.booking_status,
      place_id = r.place_id, day_id = r.day_id,
      start_at = r.start_at, end_at = r.end_at,
      start_time_zone = r.start_time_zone, end_time_zone = r.end_time_zone,
      address = r.address, local_address = r.local_address, local_name = r.local_name,
      phone = r.phone, website = r.website, email = r.email, reserve_url = r.reserve_url,
      notes = r.notes, source = r.source, source_url = r.source_url, checked_at = r.checked_at,
      pin_status = coalesce(r.pin_status, pin_status), latitude = r.latitude, longitude = r.longitude,
      ai_fields = coalesce(r.ai_fields, '{}'::jsonb), parent_entry_id = r.parent_entry_id,
      custom_metadata = coalesce(r.custom_metadata, '{}'::jsonb),
      breakfast_of = case when p ? 'breakfast_of' then r.breakfast_of else breakfast_of end,
      address_lookup = case when p ? 'address_lookup' then r.address_lookup else address_lookup end
    where id = v_id;
  end if;

  if p ? 'stay' then
    if jsonb_typeof(p -> 'stay') = 'object' then
      x := p -> 'stay';
      insert into public.entry_stays (entry_id, check_in_day, check_in_time, nights, check_out_time,
                                      accommodation_name, place_name, country,
                                      planned_arrival_time, planned_departure_time, breakfast_included)
      values (v_id, (x ->> 'check_in_day')::date, nullif(x ->> 'check_in_time', '')::time,
              (x ->> 'nights')::integer, nullif(x ->> 'check_out_time', '')::time,
              x ->> 'accommodation_name', x ->> 'place_name', x ->> 'country',
              nullif(x ->> 'planned_arrival_time', '')::time,
              nullif(x ->> 'planned_departure_time', '')::time,
              coalesce((x ->> 'breakfast_included')::boolean, false))
      on conflict (entry_id) do update set
        check_in_day = excluded.check_in_day, check_in_time = excluded.check_in_time,
        nights = excluded.nights, check_out_time = excluded.check_out_time,
        accommodation_name = excluded.accommodation_name,
        place_name = excluded.place_name, country = excluded.country,
        planned_arrival_time = case when x ? 'planned_arrival_time'
                                    then excluded.planned_arrival_time
                                    else public.entry_stays.planned_arrival_time end,
        planned_departure_time = case when x ? 'planned_departure_time'
                                      then excluded.planned_departure_time
                                      else public.entry_stays.planned_departure_time end,
        breakfast_included = case when x ? 'breakfast_included'
                                  then excluded.breakfast_included
                                  else public.entry_stays.breakfast_included end;
    else
      delete from public.entry_stays where entry_id = v_id;
    end if;
  end if;

  if p ? 'transport' then
    if jsonb_typeof(p -> 'transport') = 'object' then
      x := p -> 'transport';
      insert into public.entry_transports (entry_id, transport_mode, origin, destination,
        departure_at, departure_time_zone, arrival_at, arrival_time_zone,
        provider_number, seats, route_reference)
      values (v_id, (x ->> 'transport_mode')::public.transport_mode, x ->> 'origin',
              x ->> 'destination', nullif(x ->> 'departure_at', '')::timestamptz,
              x ->> 'departure_time_zone', nullif(x ->> 'arrival_at', '')::timestamptz,
              x ->> 'arrival_time_zone', x ->> 'provider_number', x ->> 'seats',
              x ->> 'route_reference')
      on conflict (entry_id) do update set
        transport_mode = excluded.transport_mode, origin = excluded.origin,
        destination = excluded.destination, departure_at = excluded.departure_at,
        departure_time_zone = excluded.departure_time_zone, arrival_at = excluded.arrival_at,
        arrival_time_zone = excluded.arrival_time_zone, provider_number = excluded.provider_number,
        seats = excluded.seats, route_reference = excluded.route_reference;
    else
      delete from public.entry_transports where entry_id = v_id;
    end if;
  end if;

  if p ? 'booking' then
    if jsonb_typeof(p -> 'booking') = 'object' then
      x := p -> 'booking';
      insert into public.entry_bookings (entry_id, confirmation_number, total, currency, unit,
        booked_through, booked_on, terms, book_by, booking_phone)
      values (v_id, x ->> 'confirmation_number', nullif(x ->> 'total', '')::numeric,
              nullif(x ->> 'currency', ''), x ->> 'unit', x ->> 'booked_through',
              nullif(x ->> 'booked_on', '')::date, x ->> 'terms',
              nullif(x ->> 'book_by', '')::date, x ->> 'booking_phone')
      on conflict (entry_id) do update set
        confirmation_number = excluded.confirmation_number, total = excluded.total,
        currency = excluded.currency, unit = excluded.unit,
        booked_through = excluded.booked_through, booked_on = excluded.booked_on,
        terms = excluded.terms, book_by = excluded.book_by,
        booking_phone = excluded.booking_phone;
    else
      delete from public.entry_bookings where entry_id = v_id;
    end if;
  end if;

  if jsonb_typeof(p -> 'payments') = 'array' then
    delete from public.payments where entry_id = v_id;
    insert into public.payments (entry_id, label, amount, currency, due_at, due_time_zone, paid_at)
    select v_id, e ->> 'label', nullif(e ->> 'amount', '')::numeric, nullif(e ->> 'currency', ''),
           nullif(e ->> 'due_at', '')::timestamptz, nullif(e ->> 'due_time_zone', ''),
           nullif(e ->> 'paid_at', '')::timestamptz
      from jsonb_array_elements(p -> 'payments') e;
  end if;

  if jsonb_typeof(p -> 'deadlines') = 'array' then
    delete from public.cancellation_deadlines where entry_id = v_id;
    insert into public.cancellation_deadlines (entry_id, deadline_at, deadline_time_zone,
                                               description, penalty_text)
    select v_id, (e ->> 'deadline_at')::timestamptz, e ->> 'deadline_time_zone',
           e ->> 'description', e ->> 'penalty_text'
      from jsonb_array_elements(p -> 'deadlines') e;
  end if;

  perform public.sync_stay_breakfasts(v_id, p ->> 'breakfast_time_zone');
  perform public.recalculate_trip_structure(v_trip);
  return v_id;
end;
$$;
