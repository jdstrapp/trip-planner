-- V1.3 Budget and currency, part A (change set I and J; owner OK Dec 14, 2026).
-- Adds: the home-currency preference, daily exchange rates, per-place budget estimates and an
-- optional home-currency amount on payments. Part B (later) drops trips.home_currency once the
-- app and functions no longer read it.

-- Home currency: one preference for all trips.
alter table public.profiles
  add column home_currency char(3) not null default 'CAD' check (home_currency ~ '^[A-Z]{3}$');

-- Until part B drops it, the trip column no longer needs a value.
alter table public.trips alter column home_currency set default 'CAD';
alter table public.trips alter column home_currency drop not null;

-- Daily exchange rates: how many CAD one unit of the currency is worth on that date.
-- Bank of Canada for the currencies it publishes; the free currency-api (fawazahmed0) for the rest.
create table public.exchange_rates (
  rate_date date not null,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  cad_per_unit numeric(20, 10) not null check (cad_per_unit > 0),
  source text not null check (source in ('boc', 'currency-api')),
  fetched_at timestamptz not null default now(),
  primary key (currency, rate_date)
);

alter table public.exchange_rates enable row level security;
revoke all on public.exchange_rates from public, anon, authenticated;
grant select on public.exchange_rates to authenticated;
grant select, insert, update, delete on public.exchange_rates to service_role;
create policy exchange_rates_read on public.exchange_rates for select to authenticated using (true);

comment on table public.exchange_rates is
  'Daily rates (CAD per unit), filled by the rates Edge Function. Written by the server only.';

-- Budget estimates per place (local currency is place_guides.currency_code, else the country's).
alter table public.place_guides
  add column room_rate numeric(14, 2) check (room_rate is null or room_rate >= 0),
  add column meal_rate numeric(14, 2) check (meal_rate is null or meal_rate >= 0),
  add column rooms integer not null default 1 check (rooms between 0 and 20),
  add column tables integer not null default 1 check (tables between 0 and 20);

comment on column public.place_guides.room_rate is 'Budget: nightly room estimate, local currency.';
comment on column public.place_guides.meal_rate is 'Budget: per-table meal estimate (lunch or dinner), local currency.';

-- What the card actually charged in the home currency (optional; wins over a converted amount).
alter table public.payments
  add column home_amount numeric(14, 2) check (home_amount is null or home_amount >= 0);

-- save_entry: as before (20261213000000), plus payments.home_amount.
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
    insert into public.payments (entry_id, label, amount, currency, due_at, due_time_zone, paid_at,
                                 home_amount)
    select v_id, e ->> 'label', nullif(e ->> 'amount', '')::numeric, nullif(e ->> 'currency', ''),
           nullif(e ->> 'due_at', '')::timestamptz, nullif(e ->> 'due_time_zone', ''),
           nullif(e ->> 'paid_at', '')::timestamptz, nullif(e ->> 'home_amount', '')::numeric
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

-- Daily rates fetch, after the Bank of Canada publishes (about 16:30 Eastern).
select cron.schedule(
  'rates-daily',
  '15 22 * * *',
  $cron$
  select net.http_post(
    url := 'https://fhardgtsnacrrlndmtkn.supabase.co/functions/v1/rates',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-rates-cron', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'rates_cron_secret'), '')),
    body := '{"action":"daily"}'::jsonb,
    timeout_milliseconds := 60000);
  $cron$
);
