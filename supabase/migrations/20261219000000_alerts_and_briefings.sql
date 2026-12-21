-- V3.3 alerts and notifications (docs/06 V3.3, docs/14 §8 and §9; owner OK for the three tables
-- Dec 19, 2026).
--
--   * push_devices: the phone's Expo push address, so the server can send notifications. The
--     owner's own rows only.
--   * briefings: weekly and daily briefings written by the `alerts` function. The owner reads
--     them and may only set dismissed_at.
--   * trip_alerts: urgent alerts gathered from official feeds and news, matched to the trip by
--     code. The owner reads them and may only set dismissed_at.
--   * alert_watch: the function's own bookkeeping (last travel-advice levels per country, last
--     checks). No client access.
-- Two schedules call `alerts` with the shared cron secret kept in Vault as 'gcal_cron_secret'
-- (the same value is the GCAL_CRON_SECRET function secret, which every function can read).

create table public.push_devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  token text not null unique check (length(token) between 10 and 200),
  platform text not null default 'ios' check (platform in ('ios', 'android')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table public.push_devices enable row level security;
create policy push_devices_owner on public.push_devices
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
grant select, insert, update, delete on public.push_devices to authenticated;

create table public.briefings (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('weekly', 'daily')),
  for_date date not null,
  time_zone text not null,
  title text not null,
  body jsonb not null default '{}'::jsonb,
  status text not null default 'writing' check (status in ('writing', 'ready', 'failed')),
  error text,
  model text,
  pushed_at timestamptz,
  dismissed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (trip_id, kind, for_date)
);
alter table public.briefings enable row level security;
create index briefings_trip_date on public.briefings (trip_id, for_date desc);
create policy briefings_owner_select on public.briefings
  for select to authenticated using (owner_id = (select auth.uid()));
create policy briefings_owner_dismiss on public.briefings
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
grant select on public.briefings to authenticated;
grant update (dismissed_at) on public.briefings to authenticated;

create table public.trip_alerts (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  source text not null,                 -- 'gdacs', 'usgs', 'travel.gc.ca', 'news'
  source_key text not null,             -- the item's id within its source
  category text not null check (category in ('weather', 'hazard', 'advice', 'strike', 'protest', 'news')),
  severity text not null default 'information' check (severity in ('information', 'advisory', 'warning')),
  title text not null,
  summary text,                         -- English, written by Claude (summary_ai)
  summary_ai boolean not null default true,
  original_url text,
  original_language text,
  original_text text,
  sources jsonb not null default '[]'::jsonb,
  source_count integer not null default 1,
  official boolean not null default false,
  confirmed boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  latitude double precision,
  longitude double precision,
  affected_entry_ids uuid[] not null default '{}',
  affected_text text,                   -- "Train Lisbon to Porto, May 4": worked out by code
  pushed_at timestamptz,
  dismissed_at timestamptz,
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (trip_id, source, source_key)
);
alter table public.trip_alerts enable row level security;
create index trip_alerts_trip on public.trip_alerts (trip_id, created_at desc);
create policy trip_alerts_owner_select on public.trip_alerts
  for select to authenticated using (owner_id = (select auth.uid()));
create policy trip_alerts_owner_dismiss on public.trip_alerts
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
grant select on public.trip_alerts to authenticated;
grant update (dismissed_at) on public.trip_alerts to authenticated;

create table public.alert_watch (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  advice jsonb not null default '{}'::jsonb,   -- { "VN": { "level": "...", "updated": "..." } }
  last_official_at timestamptz,
  last_news_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.alert_watch enable row level security;
revoke all on public.alert_watch from anon, authenticated;

grant select, insert, update, delete on public.push_devices, public.briefings, public.trip_alerts, public.alert_watch to service_role;

-- ---------------------------------------------------------------------------------------------
-- Schedules: briefings every hour (the function works out whose 07:00 it is), urgent alerts
-- every 15 minutes (the function only checks trips from 2 days before they start).
-- ---------------------------------------------------------------------------------------------

select cron.schedule(
  'alerts-briefings',
  '4 * * * *',
  $cron$
  select net.http_post(
    url := 'https://fhardgtsnacrrlndmtkn.supabase.co/functions/v1/alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-alerts-cron', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'gcal_cron_secret'), '')),
    body := '{"action":"briefings"}'::jsonb,
    timeout_milliseconds := 5000);
  $cron$
);

select cron.schedule(
  'alerts-urgent',
  '*/15 * * * *',
  $cron$
  select net.http_post(
    url := 'https://fhardgtsnacrrlndmtkn.supabase.co/functions/v1/alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-alerts-cron', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'gcal_cron_secret'), '')),
    body := '{"action":"urgent"}'::jsonb,
    timeout_milliseconds := 5000);
  $cron$
);
