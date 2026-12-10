-- Owner changes Dec 10, 2026 (Handover/status.md, queued items 2 and 4).
--
-- 2. Planned arrival and departure: the itinerary times of a stay, separate from the hotel's
--    check-in and check-out policy times. Local times in the stay's place time zone.
-- 4. Breakfast included: while ticked on a Planned or Done stay, the stay has one linked
--    "Breakfast at <accommodation>" entry on each morning (check-in day + 1 .. check-out day),
--    starting at the owner's breakfast time (profiles.ui_preferences.breakfast_time, default
--    07:00), 45 minutes, type Restaurants, Planned, no booking. Mornings that no longer apply,
--    or unticking, archive them (reversible); ticking again restores them. Breakfasts follow
--    their stay when it is archived or restored.

alter table public.entry_stays
  add column planned_arrival_time time,
  add column planned_departure_time time,
  add column breakfast_included boolean not null default false;

alter table public.entries
  add column breakfast_of uuid,
  add constraint entries_breakfast_of_fkey foreign key (breakfast_of, owner_id)
    references public.entries (id, owner_id) on delete cascade,
  add constraint entries_breakfast_not_self check (breakfast_of is null or breakfast_of <> id);

create index entries_breakfast_of_idx on public.entries (breakfast_of);

-- Local date and time in an IANA zone or an explicit offset (+07:00) to an instant.
create function public.local_to_utc(d date, t time, tz text)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case
    when tz ~ '^[+-]' then ((d + t) - tz::interval) at time zone 'UTC'
    else (d + t) at time zone tz
  end;
$$;

-- Brings a stay's breakfast entries in line with the stay. p_zone: the stay's local time zone
-- (the app works it out from the place); used only for new breakfasts. Without it, the zone of
-- an existing breakfast, else the trip's home zone.
create function public.sync_stay_breakfasts(p_stay uuid, p_zone text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  e public.entries;
  s public.entry_stays;
  has_stay boolean;
  v_on boolean;
  v_time time;
  v_zone text;
  v_name text;
  m date;
  b record;
begin
  select * into e from public.entries where id = p_stay;
  if not found then
    return;
  end if;
  select * into s from public.entry_stays where entry_id = p_stay;
  has_stay := found;
  v_on := has_stay and s.breakfast_included and e.archived_at is null and e.stage in ('planned', 'done');

  -- clock_timestamp(): distinct from the stay's own archive time, so restoring the stay
  -- brings back only the breakfasts archived with it.
  update public.entries
     set archived_at = clock_timestamp()
   where breakfast_of = p_stay
     and archived_at is null
     and (not v_on
          or (custom_metadata ->> 'breakfast_morning')::date
             not between s.check_in_day + 1 and s.check_out_day);

  if not v_on then
    return;
  end if;

  select nullif(p.ui_preferences ->> 'breakfast_time', '')::time into v_time
    from public.profiles p where p.id = e.owner_id;
  v_time := coalesce(v_time, time '07:00');
  v_zone := coalesce(
    nullif(btrim(p_zone), ''),
    (select x.start_time_zone from public.entries x
      where x.breakfast_of = p_stay and x.start_time_zone is not null
      order by x.created_at desc limit 1),
    (select t.home_time_zone from public.trips t where t.id = e.trip_id));
  if not public.is_valid_time_zone(v_zone) then
    raise exception 'Invalid time zone "%" for breakfast', v_zone using errcode = '22023';
  end if;
  v_name := coalesce(nullif(btrim(s.accommodation_name), ''), e.title);

  for m in select g::date from generate_series(s.check_in_day + 1, s.check_out_day, interval '1 day') g loop
    select x.id, x.archived_at into b
      from public.entries x
     where x.breakfast_of = p_stay and x.custom_metadata ->> 'breakfast_morning' = m::text
     order by x.created_at
     limit 1;
    if found then
      if b.archived_at is not null then
        update public.entries set archived_at = null where id = b.id;
      end if;
    else
      insert into public.entries (trip_id, title, type, stage, booking_status,
                                  start_at, end_at, start_time_zone, end_time_zone,
                                  address, local_name, local_address, breakfast_of, custom_metadata)
      values (e.trip_id, 'Breakfast at ' || v_name, 'Restaurants', 'planned', 'not_needed',
              public.local_to_utc(m, v_time, v_zone),
              public.local_to_utc(m, v_time, v_zone) + interval '45 minutes',
              v_zone, v_zone, e.address, e.local_name, e.local_address, p_stay,
              jsonb_build_object('breakfast_morning', m::text));
    end if;
  end loop;
end;
$$;

-- Archiving or restoring a tour archives or restores its included nights; a stay's breakfasts
-- follow it too. On restore, only the breakfasts archived together with the stay come back.
create or replace function public.cascade_entry_archive()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.archived_at is distinct from old.archived_at then
    update public.entries
       set archived_at = new.archived_at
     where parent_entry_id = new.id
       and owner_id = new.owner_id;
    if new.archived_at is not null then
      update public.entries
         set archived_at = new.archived_at
       where breakfast_of = new.id and owner_id = new.owner_id and archived_at is null;
    elsif old.archived_at is not null then
      update public.entries
         set archived_at = null
       where breakfast_of = new.id and owner_id = new.owner_id and archived_at = old.archived_at;
    end if;
  end if;
  return new;
end;
$$;

-- save_entry: as before, plus breakfast_of, the stay's planned times and breakfast flag, and
-- the breakfast sync. Keys a caller leaves out keep their stored values (older clients and the
-- connector are unaffected).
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
      latitude, longitude, ai_fields, parent_entry_id, custom_metadata, breakfast_of)
    values (
      v_trip, r.title, r.description, r.type, coalesce(r.stage, 'idea'), r.booking_status,
      r.place_id, r.day_id, r.start_at, r.end_at, r.start_time_zone, r.end_time_zone,
      r.address, r.local_address, r.local_name, r.phone, r.website, r.email, r.reserve_url,
      r.notes, r.source, r.source_url, r.checked_at, coalesce(r.pin_status, 'missing'),
      r.latitude, r.longitude, coalesce(r.ai_fields, '{}'::jsonb), r.parent_entry_id,
      coalesce(r.custom_metadata, '{}'::jsonb), r.breakfast_of)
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
      breakfast_of = case when p ? 'breakfast_of' then r.breakfast_of else breakfast_of end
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

revoke execute on function public.local_to_utc(date, time, text) from public, anon;
revoke execute on function public.sync_stay_breakfasts(uuid, text) from public, anon;
grant execute on function public.local_to_utc(date, time, text) to authenticated;
grant execute on function public.sync_stay_breakfasts(uuid, text) to authenticated;
