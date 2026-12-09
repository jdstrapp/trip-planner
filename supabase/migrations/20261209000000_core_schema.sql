-- Trip Planner V1: core schema, row-level security and private storage.
--
-- Security model (Handover/docs/04-data-model-and-security.md):
--   * Every row carries owner_id. Authenticated users may read and write only rows where
--     owner_id = auth.uid(). Child rows are tied to their parent's owner by composite
--     foreign keys, so a row can never point at another owner's trip or entry.
--   * The anon role has no table privileges at all. Published trips (Phase 6) will be served
--     through a SECURITY DEFINER function that returns only public fields; anon never reads
--     tables directly, so private columns (notes, payments, sources, files) cannot leak.
--   * Storage bucket trip-files is private; objects live under "<owner uuid>/...".
--
-- Stage note: the spec's stage list includes Archived, and archive "only sets archived_at".
-- To keep restore lossless, the stored stage is the planning stage (idea..done) and an entry
-- is presented as Archived while archived_at is not null. Restore clears archived_at and the
-- previous stage reappears.

-- ---------------------------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------------------------

create type public.entry_stage as enum ('idea', 'shortlisted', 'planned', 'done');
create type public.booking_status as enum ('not_needed', 'to_book', 'booked');
create type public.time_format as enum ('12h', '24h');
create type public.pin_status as enum ('verified', 'approximate', 'missing');
create type public.transport_mode as enum ('flight', 'train', 'ride', 'rental_car');
create type public.map_app as enum ('google', 'apple');

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- IANA zone names (e.g. Europe/Lisbon) or explicit offsets (e.g. +07:00).
create function public.is_valid_time_zone(tz text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select tz is null
      or tz ~ '^[+-](0[0-9]|1[0-4]):[0-5][0-9]$'
      or exists (select 1 from pg_catalog.pg_timezone_names where name = tz);
$$;

-- Time-zone columns are validated by trigger (pg_timezone_names is not immutable, so CHECK
-- constraints cannot use it).
create function public.check_time_zones()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  col text;
  val text;
begin
  foreach col in array tg_argv loop
    execute format('select ($1).%I::text', col) into val using new;
    if not public.is_valid_time_zone(val) then
      raise exception 'Invalid time zone "%" in %.%', val, tg_table_name, col
        using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Profiles (owner preferences)
-- ---------------------------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  time_format public.time_format not null default '24h',
  map_app public.map_app not null default 'google',
  ui_preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create the owner's profile when the (single) auth user is created.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------------------------
-- Trips
-- ---------------------------------------------------------------------------------------------

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  exact_start_date date,
  exact_end_date date,
  approximate_timing jsonb,
  interests text[] not null default '{}',
  home_time_zone text not null,
  home_currency char(3) not null check (home_currency ~ '^[A-Z]{3}$'),
  default_time_format public.time_format not null default '24h',
  public_slug text unique check (public_slug ~ '^[a-z0-9][a-z0-9-]{5,63}$'),
  published_at timestamptz,
  publication_status text generated always as
    (case when published_at is null then 'private' else 'published' end) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (id, owner_id),
  constraint trips_exact_dates_paired
    check ((exact_start_date is null) = (exact_end_date is null)),
  constraint trips_exact_dates_ordered
    check (exact_end_date is null or exact_end_date >= exact_start_date),
  constraint trips_published_has_slug
    check (published_at is null or public_slug is not null)
);

create index trips_owner_idx on public.trips (owner_id);

create trigger trips_updated_at before update on public.trips
  for each row execute function public.set_updated_at();
create trigger trips_time_zones before insert or update on public.trips
  for each row execute function public.check_time_zones('home_time_zone');

-- ---------------------------------------------------------------------------------------------
-- Places (derived from stays and tour nights; recalculated, never hand-created)
-- ---------------------------------------------------------------------------------------------

create table public.places (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  owner_id uuid not null default auth.uid(),
  -- Stable key for a derived place (normalized name + run index) so recalculation keeps ids
  -- and the guide survives re-derivation.
  place_key text not null,
  name text not null,
  country text,
  first_day date not null,
  last_day date not null,
  night_count integer not null check (night_count >= 0),
  sort_order integer not null default 0,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  source_hint text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (trip_id, place_key),
  unique (id, owner_id),
  foreign key (trip_id, owner_id) references public.trips (id, owner_id) on delete cascade,
  check (last_day >= first_day)
);

create index places_owner_idx on public.places (owner_id);

create trigger places_updated_at before update on public.places
  for each row execute function public.set_updated_at();

-- Place guide is keyed by (trip, place_key), not by place id, so owner-entered guide text is
-- kept even if the derived place is removed and later re-derived.
create table public.place_guides (
  trip_id uuid not null,
  owner_id uuid not null default auth.uid(),
  place_key text not null,
  weather_clothing text,
  airport_arrival text,
  airport_departure text,
  currency_code char(3) check (currency_code ~ '^[A-Z]{3}$'),
  currency_exchange text,
  scams text,
  time_zone text,
  language text,
  ride_apps text[] not null default '{}',
  phrases jsonb not null default '[]'::jsonb,
  visa_border_rules text,
  health_advisories text,
  official_links text[] not null default '{}',
  ai_fields jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (trip_id, place_key),
  foreign key (trip_id, owner_id) references public.trips (id, owner_id) on delete cascade
);

create index place_guides_owner_idx on public.place_guides (owner_id);

create trigger place_guides_updated_at before update on public.place_guides
  for each row execute function public.set_updated_at();
create trigger place_guides_time_zones before insert or update on public.place_guides
  for each row execute function public.check_time_zones('time_zone');

-- ---------------------------------------------------------------------------------------------
-- Trip days (generated from exact trip dates)
-- ---------------------------------------------------------------------------------------------

create table public.trip_days (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  owner_id uuid not null default auth.uid(),
  date date not null,
  place_id uuid,
  created_at timestamptz not null default now(),
  unique (trip_id, date),
  unique (id, owner_id),
  foreign key (trip_id, owner_id) references public.trips (id, owner_id) on delete cascade,
  foreign key (place_id, owner_id) references public.places (id, owner_id) on delete set null (place_id)
);

create index trip_days_owner_idx on public.trip_days (owner_id);
create index trip_days_place_idx on public.trip_days (place_id);

-- ---------------------------------------------------------------------------------------------
-- Entries
-- ---------------------------------------------------------------------------------------------

create table public.entries (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  owner_id uuid not null default auth.uid(),
  title text not null check (length(btrim(title)) > 0),
  description text,
  -- One of the standard types or an owner-defined label.
  type text not null check (length(btrim(type)) > 0),
  stage public.entry_stage not null default 'idea',
  booking_status public.booking_status not null,
  place_id uuid,
  day_id uuid,
  start_at timestamptz,
  end_at timestamptz,
  start_time_zone text,
  end_time_zone text,
  address text,
  local_address text,
  local_name text,
  phone text,
  website text,
  email text,
  reserve_url text,
  notes text,
  source text,
  source_url text,
  checked_at timestamptz,
  pin_status public.pin_status not null default 'missing',
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  ai_fields jsonb not null default '{}'::jsonb,
  parent_entry_id uuid,
  custom_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (id, owner_id),
  foreign key (trip_id, owner_id) references public.trips (id, owner_id) on delete cascade,
  foreign key (place_id, owner_id) references public.places (id, owner_id) on delete set null (place_id),
  foreign key (day_id, owner_id) references public.trip_days (id, owner_id) on delete set null (day_id),
  foreign key (parent_entry_id, owner_id) references public.entries (id, owner_id) on delete cascade,
  check (ai_fields is not null and jsonb_typeof(ai_fields) = 'object'),
  check (end_at is null or start_at is null or end_at >= start_at),
  check (start_at is null or start_time_zone is not null),
  check (end_at is null or end_time_zone is not null),
  check ((latitude is null) = (longitude is null)),
  check (parent_entry_id is null or parent_entry_id <> id),
  -- Included tour nights have no independent booking; the tour owns it.
  check (parent_entry_id is null or booking_status = 'not_needed')
);

create index entries_owner_idx on public.entries (owner_id);
create index entries_trip_idx on public.entries (trip_id);
create index entries_day_idx on public.entries (day_id);
create index entries_place_idx on public.entries (place_id);
create index entries_parent_idx on public.entries (parent_entry_id);

create trigger entries_updated_at before update on public.entries
  for each row execute function public.set_updated_at();
create trigger entries_time_zones before insert or update on public.entries
  for each row execute function public.check_time_zones('start_time_zone', 'end_time_zone');

-- Archiving or restoring a tour archives or restores its included nights (no provider action).
create function public.cascade_entry_archive()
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
  end if;
  return new;
end;
$$;

create trigger entries_archive_cascade after update of archived_at on public.entries
  for each row execute function public.cascade_entry_archive();

-- Booking details (any entry type may have them; no payment is processed).
create table public.entry_bookings (
  entry_id uuid primary key,
  owner_id uuid not null default auth.uid(),
  confirmation_number text,
  total numeric(14, 2) check (total is null or total >= 0),
  currency char(3) check (currency ~ '^[A-Z]{3}$'),
  unit text,
  booked_through text,
  booked_on date,
  terms text,
  book_by date,
  booking_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade
);

create index entry_bookings_owner_idx on public.entry_bookings (owner_id);

create trigger entry_bookings_updated_at before update on public.entry_bookings
  for each row execute function public.set_updated_at();

create table public.entry_stays (
  entry_id uuid primary key,
  owner_id uuid not null default auth.uid(),
  check_in_day date not null,
  check_in_time time,
  nights integer not null check (nights between 1 and 366),
  check_out_day date generated always as (check_in_day + nights) stored,
  check_out_time time,
  accommodation_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade
);

create index entry_stays_owner_idx on public.entry_stays (owner_id);

create trigger entry_stays_updated_at before update on public.entry_stays
  for each row execute function public.set_updated_at();

create table public.entry_transports (
  entry_id uuid primary key,
  owner_id uuid not null default auth.uid(),
  transport_mode public.transport_mode not null,
  origin text,
  destination text,
  departure_at timestamptz,
  departure_time_zone text,
  arrival_at timestamptz,
  arrival_time_zone text,
  provider_number text,
  seats text,
  route_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade,
  check (departure_at is null or departure_time_zone is not null),
  check (arrival_at is null or arrival_time_zone is not null),
  check (arrival_at is null or departure_at is null or arrival_at >= departure_at)
);

create index entry_transports_owner_idx on public.entry_transports (owner_id);

create trigger entry_transports_updated_at before update on public.entry_transports
  for each row execute function public.set_updated_at();
create trigger entry_transports_time_zones before insert or update on public.entry_transports
  for each row execute function public.check_time_zones('departure_time_zone', 'arrival_time_zone');

-- Payments are planning records only (amounts due/paid); the app never processes payments.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  owner_id uuid not null default auth.uid(),
  label text,
  amount numeric(14, 2) check (amount is null or amount >= 0),
  currency char(3) check (currency ~ '^[A-Z]{3}$'),
  due_at timestamptz,
  due_time_zone text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade,
  check (due_at is null or due_time_zone is not null)
);

create index payments_owner_idx on public.payments (owner_id);
create index payments_entry_idx on public.payments (entry_id);

create trigger payments_updated_at before update on public.payments
  for each row execute function public.set_updated_at();
create trigger payments_time_zones before insert or update on public.payments
  for each row execute function public.check_time_zones('due_time_zone');

create table public.cancellation_deadlines (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  owner_id uuid not null default auth.uid(),
  deadline_at timestamptz not null,
  deadline_time_zone text not null,
  description text,
  penalty_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade
);

create index cancellation_deadlines_owner_idx on public.cancellation_deadlines (owner_id);
create index cancellation_deadlines_entry_idx on public.cancellation_deadlines (entry_id);

create trigger cancellation_deadlines_updated_at before update on public.cancellation_deadlines
  for each row execute function public.set_updated_at();
create trigger cancellation_deadlines_time_zones before insert or update on public.cancellation_deadlines
  for each row execute function public.check_time_zones('deadline_time_zone');

-- Where entry information came from (pasted links, extraction runs). Private.
create table public.entry_sources (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  owner_id uuid not null default auth.uid(),
  url text,
  title text,
  kind text not null default 'link',
  fetched_at timestamptz,
  extracted jsonb,
  created_at timestamptz not null default now(),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade
);

create index entry_sources_owner_idx on public.entry_sources (owner_id);
create index entry_sources_entry_idx on public.entry_sources (entry_id);

-- Files attached to entries; the bytes live in the private trip-files bucket.
create table public.entry_files (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  owner_id uuid not null default auth.uid(),
  storage_path text not null unique,
  file_name text not null,
  content_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  created_at timestamptz not null default now(),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade,
  -- Path must sit inside the owner's own folder of the bucket.
  check (storage_path like owner_id::text || '/%')
);

create index entry_files_owner_idx on public.entry_files (owner_id);
create index entry_files_entry_idx on public.entry_files (entry_id);

-- ---------------------------------------------------------------------------------------------
-- Privileges: anon gets nothing; authenticated gets CRUD, filtered by RLS.
-- ---------------------------------------------------------------------------------------------

do $$
declare
  t text;
  owner_tables text[] := array[
    'trips', 'places', 'place_guides', 'trip_days', 'entries', 'entry_bookings',
    'entry_stays', 'entry_transports', 'payments', 'cancellation_deadlines',
    'entry_sources', 'entry_files'
  ];
begin
  -- profiles: keyed by id = auth.uid()
  execute 'alter table public.profiles enable row level security';
  execute 'revoke all on public.profiles from anon, authenticated';
  execute 'grant select, update on public.profiles to authenticated';
  execute $p$create policy profiles_owner_select on public.profiles
             for select to authenticated using (id = (select auth.uid()))$p$;
  execute $p$create policy profiles_owner_update on public.profiles
             for update to authenticated using (id = (select auth.uid()))
             with check (id = (select auth.uid()))$p$;

  foreach t in array owner_tables loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (owner_id = (select auth.uid()))
         with check (owner_id = (select auth.uid()))',
      t || '_owner_all', t);
  end loop;
end;
$$;

-- Helper functions are not part of the public API.
revoke execute on function public.is_valid_time_zone(text) from public, anon;
revoke execute on function public.check_time_zones() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.cascade_entry_archive() from public, anon, authenticated;

-- Future objects in public: do not hand anon anything by default.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on functions from anon;
alter default privileges in schema public revoke all on sequences from anon;

-- ---------------------------------------------------------------------------------------------
-- Private storage bucket
-- ---------------------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('trip-files', 'trip-files', false, 26214400)
on conflict (id) do update set public = false;

create policy trip_files_owner_select on storage.objects
  for select to authenticated
  using (bucket_id = 'trip-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy trip_files_owner_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'trip-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy trip_files_owner_update on storage.objects
  for update to authenticated
  using (bucket_id = 'trip-files' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'trip-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy trip_files_owner_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'trip-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
