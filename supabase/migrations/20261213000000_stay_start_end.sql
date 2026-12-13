-- Change O (16-change-set-dec-12.md, owner agreed Dec 12, 2026; built in Phase 5A): every entry
-- has one start -> end. A stay's planned arrival and departure (queued item 2, Dec 10) move from
-- entry_stays into the entry's own start_at / end_at:
--   start_at = check-in day + planned arrival time, end_at = check-out day + planned departure time,
--   each in the stay's local time zone. A stay without a planned time keeps start_at / end_at null
--   (the hotel's check-in / check-out policy time shows instead, as before).
-- The stay's dates stay in entry_stays (check_in_day, nights); stays are still put on their trip
-- day by check-in day, never by start_at.
--
-- Zone for existing rows: the zone of the stay's breakfasts if it has any (set by the app), else
-- the guide zone of the place on its check-in day, else the trip's home zone. The app always shows
-- a stay's times in the zone saved with them, so the clock times are kept exactly either way.

-- Local wall time in a zone (IANA name, or an explicit offset such as +07:00) as a timestamptz.
create function pg_temp.local_to_utc(local timestamp, tz text)
returns timestamptz
language sql
immutable
as $$
  select case when tz ~ '^[+-]' then (local - tz::interval) at time zone 'UTC'
              else local at time zone tz end;
$$;

update public.entries e
   set start_at = case when s.planned_arrival_time is null then null
                       else pg_temp.local_to_utc(s.check_in_day + s.planned_arrival_time, z.zone) end,
       start_time_zone = case when s.planned_arrival_time is null then null else z.zone end,
       end_at = case when s.planned_departure_time is null then null
                     else pg_temp.local_to_utc((s.check_in_day + s.nights) + s.planned_departure_time, z.zone) end,
       end_time_zone = case when s.planned_departure_time is null then null else z.zone end
  from public.entry_stays s
  cross join lateral (
    select coalesce(
      (select b.start_time_zone from public.entries b
        where b.breakfast_of = s.entry_id and b.start_time_zone is not null limit 1),
      (select g.time_zone from public.entries en
         join public.trip_days td on td.trip_id = en.trip_id and td.date = s.check_in_day
         join public.places pl on pl.id = td.place_id
         join public.place_guides g on g.trip_id = pl.trip_id and g.place_key = pl.place_key
        where en.id = s.entry_id and g.time_zone is not null limit 1),
      (select t.home_time_zone from public.entries en join public.trips t on t.id = en.trip_id
        where en.id = s.entry_id)) as zone
  ) z
 where e.id = s.entry_id
   and (s.planned_arrival_time is not null or s.planned_departure_time is not null);

alter table public.entry_stays
  drop column planned_arrival_time,
  drop column planned_departure_time;

-- save_entry: as in 20261212000000, without the stay's planned times (the entry's start_at and
-- end_at carry them now, saved like any entry's).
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
                                      accommodation_name, place_name, country, breakfast_included)
      values (v_id, (x ->> 'check_in_day')::date, nullif(x ->> 'check_in_time', '')::time,
              (x ->> 'nights')::integer, nullif(x ->> 'check_out_time', '')::time,
              x ->> 'accommodation_name', x ->> 'place_name', x ->> 'country',
              coalesce((x ->> 'breakfast_included')::boolean, false))
      on conflict (entry_id) do update set
        check_in_day = excluded.check_in_day, check_in_time = excluded.check_in_time,
        nights = excluded.nights, check_out_time = excluded.check_out_time,
        accommodation_name = excluded.accommodation_name,
        place_name = excluded.place_name, country = excluded.country,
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
