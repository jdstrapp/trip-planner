-- Phase 2: place/day derivation, transactional save functions and trip summaries.
--
-- Rules (Handover/docs/05-feature-specification.md §1, data-catalogue.md, prototype locs()):
--   * Only Planned or Done, non-archived stays cover a night.
--   * A night d is covered by a stay when check_in_day <= d < check_out_day.
--   * Each day belongs to the place slept in that night; the arrival day therefore belongs
--     to the arriving place. Days with no stay take the previous place (else the next one).
--   * Consecutive days with the same place name form one place. A name that recurs later
--     forms a second place (run_index 2). Guides are keyed by the normalized name, so both
--     runs share one guide.
--   * Derived data is recalculated in the same transaction as the change that caused it.

-- Stays need the town/area they are in, to derive places from.
alter table public.entry_stays
  add column place_name text not null check (length(btrim(place_name)) > 0),
  add column country text;

-- A place is identified by its normalized name plus which run of that name it is.
alter table public.places drop constraint places_trip_id_place_key_key;
alter table public.places add column run_index integer not null default 1 check (run_index >= 1);
alter table public.places add constraint places_trip_key_run_key unique (trip_id, place_key, run_index);

-- night_covered: true/false for nights; null on the last trip day (no night is spent).
alter table public.trip_days add column night_covered boolean;

-- ---------------------------------------------------------------------------------------------

create function public.normalize_place_name(name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(regexp_replace(btrim(coalesce(name, '')), '\s+', ' ', 'g'));
$$;

-- Local calendar date of an instant in an IANA zone or an explicit offset (+07:00).
-- (AT TIME ZONE treats '+07:00' as a POSIX zone with inverted sign, so offsets are added.)
create function public.local_date(ts timestamptz, tz text)
returns date
language sql
stable
set search_path = ''
as $$
  select case
    when ts is null then null
    when tz is null then (ts at time zone 'UTC')::date
    when tz ~ '^[+-]' then ((ts at time zone 'UTC') + tz::interval)::date
    else (ts at time zone tz)::date
  end;
$$;

create function public.recalculate_trip_structure(p_trip uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  t record;
  n integer;
  i integer;
  j integer;
  d date;
  v_name text;
  v_country text;
  names text[];
  countries text[];
  covered boolean[];
  own text[];
  own_country text[];
  run_start integer;
  run_key text;
  run_idx integer;
  run_counts jsonb := '{}'::jsonb;
  place_ids uuid[];
  v_place uuid;
  kept uuid[] := '{}';
  nights integer;
  sort_no integer := 0;
begin
  select id, owner_id, exact_start_date as s, exact_end_date as e
    into t from public.trips where id = p_trip;
  if not found then
    raise exception 'Trip not found' using errcode = 'P0002';
  end if;

  if t.s is null then
    delete from public.trip_days where trip_id = p_trip;
    delete from public.places where trip_id = p_trip;
    update public.entries set day_id = null where trip_id = p_trip and day_id is not null;
    return;
  end if;

  -- Days: one row per date in the trip.
  delete from public.trip_days where trip_id = p_trip and (date < t.s or date > t.e);
  insert into public.trip_days (trip_id, owner_id, date)
  select p_trip, t.owner_id, g::date
    from generate_series(t.s::timestamp, t.e::timestamp, interval '1 day') g
  on conflict (trip_id, date) do nothing;

  n := t.e - t.s + 1;
  names := array_fill(null::text, array[n]);
  countries := array_fill(null::text, array[n]);
  covered := array_fill(null::boolean, array[n]);

  -- Which stay covers each night (latest check-in wins: that is where you arrived).
  for i in 1..n loop
    d := t.s + (i - 1);
    if d < t.e then
      select s.place_name, s.country into v_name, v_country
        from public.entries en
        join public.entry_stays s on s.entry_id = en.id
       where en.trip_id = p_trip
         and en.archived_at is null
         and en.stage in ('planned', 'done')
         and s.check_in_day <= d and d < s.check_out_day
       order by s.check_in_day desc, en.created_at, en.id
       limit 1;
      if found then
        names[i] := btrim(v_name);
        countries[i] := v_country;
        covered[i] := true;
      else
        covered[i] := false;
      end if;
    end if;
  end loop;

  -- Fill days without a stay: previous place, else next place.
  own := names;
  own_country := countries;
  for i in 2..n loop
    if own[i] is null and own[i - 1] is not null then
      own[i] := own[i - 1];
      own_country[i] := own_country[i - 1];
    end if;
  end loop;
  for i in reverse n - 1..1 loop
    if own[i] is null and own[i + 1] is not null then
      own[i] := own[i + 1];
      own_country[i] := own_country[i + 1];
    end if;
  end loop;

  -- Group consecutive days with the same normalized name into places.
  place_ids := array_fill(null::uuid, array[n]);
  i := 1;
  while i <= n loop
    if own[i] is null then
      i := i + 1;
      continue;
    end if;
    run_start := i;
    run_key := public.normalize_place_name(own[i]);
    while i + 1 <= n and own[i + 1] is not null
          and public.normalize_place_name(own[i + 1]) = run_key loop
      i := i + 1;
    end loop;

    run_idx := coalesce((run_counts ->> run_key)::integer, 0) + 1;
    run_counts := run_counts || jsonb_build_object(run_key, run_idx);
    sort_no := sort_no + 1;

    nights := 0;
    v_country := null;
    for j in run_start..i loop
      if covered[j] and public.normalize_place_name(names[j]) = run_key then
        nights := nights + 1;
      end if;
      if v_country is null then
        v_country := own_country[j];
      end if;
    end loop;

    insert into public.places as p (trip_id, owner_id, place_key, run_index, name, country,
                                    first_day, last_day, night_count, sort_order)
    values (p_trip, t.owner_id, run_key, run_idx, own[run_start], v_country,
            t.s + (run_start - 1), t.s + (i - 1), nights, sort_no)
    on conflict (trip_id, place_key, run_index) do update
       set name = excluded.name,
           country = excluded.country,
           first_day = excluded.first_day,
           last_day = excluded.last_day,
           night_count = excluded.night_count,
           sort_order = excluded.sort_order
    returning p.id into v_place;

    kept := kept || v_place;
    for j in run_start..i loop
      place_ids[j] := v_place;
    end loop;

    -- Every derived place gets a guide placeholder (kept if the place goes away).
    insert into public.place_guides (trip_id, owner_id, place_key)
    values (p_trip, t.owner_id, run_key)
    on conflict (trip_id, place_key) do nothing;

    i := i + 1;
  end loop;

  update public.trip_days td
     set place_id = place_ids[td.date - t.s + 1],
         night_covered = covered[td.date - t.s + 1]
   where td.trip_id = p_trip
     and (td.place_id is distinct from place_ids[td.date - t.s + 1]
          or td.night_covered is distinct from covered[td.date - t.s + 1]);

  delete from public.places where trip_id = p_trip and not (id = any (kept));

  -- Day assignment for dated entries: stays by check-in day, transport by local departure
  -- date, other timed entries by local start date. Untimed entries keep their chosen day.
  update public.entries en
     set day_id = td.id
    from public.entry_stays s
    left join public.trip_days td on td.trip_id = p_trip and td.date = s.check_in_day
   where s.entry_id = en.id and en.trip_id = p_trip
     and en.day_id is distinct from td.id;

  update public.entries en
     set day_id = td.id
    from public.entry_transports tr
    left join public.trip_days td
      on td.trip_id = p_trip
     and td.date = public.local_date(tr.departure_at, tr.departure_time_zone)
   where tr.entry_id = en.id and en.trip_id = p_trip
     and tr.departure_at is not null
     and en.day_id is distinct from td.id;

  update public.entries en
     set day_id = (select td.id from public.trip_days td
                    where td.trip_id = p_trip
                      and td.date = public.local_date(en.start_at, en.start_time_zone))
   where en.trip_id = p_trip
     and en.start_at is not null
     and not exists (select 1 from public.entry_stays s where s.entry_id = en.id)
     and not exists (select 1 from public.entry_transports tr
                      where tr.entry_id = en.id and tr.departure_at is not null);

  -- Entries on a day belong to that day's place.
  update public.entries en
     set place_id = td.place_id
    from public.trip_days td
   where td.id = en.day_id and en.trip_id = p_trip
     and en.place_id is distinct from td.place_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Save functions (one transaction each; run as the caller, so RLS applies)
-- ---------------------------------------------------------------------------------------------

create function public.save_trip(p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
begin
  if v_id is null then
    insert into public.trips (name, exact_start_date, exact_end_date, approximate_timing,
                              interests, home_time_zone, home_currency, default_time_format)
    values (p ->> 'name',
            nullif(p ->> 'exact_start_date', '')::date,
            nullif(p ->> 'exact_end_date', '')::date,
            case when jsonb_typeof(p -> 'approximate_timing') = 'object' then p -> 'approximate_timing' end,
            coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'interests', '[]'::jsonb))), '{}'),
            p ->> 'home_time_zone',
            p ->> 'home_currency',
            coalesce(nullif(p ->> 'default_time_format', ''), '24h')::public.time_format)
    returning id into v_id;
  else
    update public.trips
       set name = p ->> 'name',
           exact_start_date = nullif(p ->> 'exact_start_date', '')::date,
           exact_end_date = nullif(p ->> 'exact_end_date', '')::date,
           approximate_timing = case when jsonb_typeof(p -> 'approximate_timing') = 'object'
                                     then p -> 'approximate_timing' end,
           interests = coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'interests', '[]'::jsonb))), '{}'),
           home_time_zone = p ->> 'home_time_zone',
           home_currency = p ->> 'home_currency',
           default_time_format = coalesce(nullif(p ->> 'default_time_format', ''), '24h')::public.time_format
     where id = v_id;
    if not found then
      raise exception 'Trip not found' using errcode = 'P0002';
    end if;
  end if;
  perform public.recalculate_trip_structure(v_id);
  return v_id;
end;
$$;

create function public.set_trip_archived(p_trip uuid, p_archived boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.trips
     set archived_at = case when p_archived then coalesce(archived_at, now()) end
   where id = p_trip;
  if not found then
    raise exception 'Trip not found' using errcode = 'P0002';
  end if;
end;
$$;

-- Saves an entry with its stay, transport, booking, payments and deadlines.
-- Sub-objects: a JSON object upserts, JSON null deletes, an absent key leaves it unchanged.
-- payments / deadlines: an array replaces the whole list; absent leaves it unchanged.
create function public.save_entry(p jsonb)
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
      latitude, longitude, ai_fields, parent_entry_id, custom_metadata)
    values (
      v_trip, r.title, r.description, r.type, coalesce(r.stage, 'idea'), r.booking_status,
      r.place_id, r.day_id, r.start_at, r.end_at, r.start_time_zone, r.end_time_zone,
      r.address, r.local_address, r.local_name, r.phone, r.website, r.email, r.reserve_url,
      r.notes, r.source, r.source_url, r.checked_at, coalesce(r.pin_status, 'missing'),
      r.latitude, r.longitude, coalesce(r.ai_fields, '{}'::jsonb), r.parent_entry_id,
      coalesce(r.custom_metadata, '{}'::jsonb))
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
      custom_metadata = coalesce(r.custom_metadata, '{}'::jsonb)
    where id = v_id;
  end if;

  if p ? 'stay' then
    if jsonb_typeof(p -> 'stay') = 'object' then
      x := p -> 'stay';
      insert into public.entry_stays (entry_id, check_in_day, check_in_time, nights, check_out_time,
                                      accommodation_name, place_name, country)
      values (v_id, (x ->> 'check_in_day')::date, nullif(x ->> 'check_in_time', '')::time,
              (x ->> 'nights')::integer, nullif(x ->> 'check_out_time', '')::time,
              x ->> 'accommodation_name', x ->> 'place_name', x ->> 'country')
      on conflict (entry_id) do update set
        check_in_day = excluded.check_in_day, check_in_time = excluded.check_in_time,
        nights = excluded.nights, check_out_time = excluded.check_out_time,
        accommodation_name = excluded.accommodation_name,
        place_name = excluded.place_name, country = excluded.country;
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

  perform public.recalculate_trip_structure(v_trip);
  return v_id;
end;
$$;

-- Archive or restore an entry (a tour's nights follow via trigger). Never touches providers.
create function public.set_entry_archived(p_entry uuid, p_archived boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_trip uuid;
begin
  update public.entries
     set archived_at = case when p_archived then coalesce(archived_at, now()) end
   where id = p_entry
  returning trip_id into v_trip;
  if v_trip is null then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;
  perform public.recalculate_trip_structure(v_trip);
end;
$$;

-- Permanent delete is only offered for archived entries.
create function public.delete_entry(p_entry uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_trip uuid;
begin
  delete from public.entries
   where id = p_entry and archived_at is not null
  returning trip_id into v_trip;
  if v_trip is null then
    raise exception 'Only archived entries can be deleted' using errcode = '22023';
  end if;
  perform public.recalculate_trip_structure(v_trip);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Trip card summaries (RLS applies through security_invoker)
-- ---------------------------------------------------------------------------------------------

create view public.trip_summaries with (security_invoker = true) as
select t.id as trip_id,
       (select count(*) from public.entries e
         where e.trip_id = t.id and e.archived_at is null
           and e.stage = 'planned' and e.booking_status = 'to_book')::integer as to_book_count,
       (select count(*) from public.trip_days d
         where d.trip_id = t.id and d.night_covered = false)::integer as missing_nights,
       (select count(*) from public.entries e
         where e.trip_id = t.id and e.archived_at is null)::integer as entry_count
  from public.trips t;

revoke all on public.trip_summaries from anon, authenticated;
grant select on public.trip_summaries to authenticated;

-- Functions: callable by the signed-in owner only.
revoke execute on function public.recalculate_trip_structure(uuid) from public, anon;
revoke execute on function public.save_trip(jsonb) from public, anon;
revoke execute on function public.set_trip_archived(uuid, boolean) from public, anon;
revoke execute on function public.save_entry(jsonb) from public, anon;
revoke execute on function public.set_entry_archived(uuid, boolean) from public, anon;
revoke execute on function public.delete_entry(uuid) from public, anon;
revoke execute on function public.normalize_place_name(text) from public, anon;
revoke execute on function public.local_date(timestamptz, text) from public, anon;
grant execute on function public.recalculate_trip_structure(uuid) to authenticated;
grant execute on function public.save_trip(jsonb) to authenticated;
grant execute on function public.set_trip_archived(uuid, boolean) to authenticated;
grant execute on function public.save_entry(jsonb) to authenticated;
grant execute on function public.set_entry_archived(uuid, boolean) to authenticated;
grant execute on function public.delete_entry(uuid) to authenticated;
grant execute on function public.normalize_place_name(text) to authenticated;
grant execute on function public.local_date(timestamptz, text) to authenticated;
