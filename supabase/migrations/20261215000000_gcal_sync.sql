-- V1.2 Google Calendar sync (docs 15-google-calendar-sync.md; owner OK Dec 14, 2026).
--
-- One Google calendar per trip, created by the app with the calendar.app.created scope. The
-- Edge Function `gcal` does all Google calls with the service role; the browser never sees a
-- Google token, a channel secret or a sync token:
--   * google_connections, google_oauth_states and trip_calendar_sync have RLS on and no client
--     policies; the app reads status through google_calendar_status() and trip_calendar_status().
--   * The Google refresh token lives in Supabase Vault (encrypted); only service-role functions
--     read it.
-- Changes reach Google through a dirty flag per trip, set by triggers on everything an event is
-- built from, and a 5-minute schedule (pg_cron + pg_net) that calls `gcal`. The schedule also
-- pulls Google edits every 30 minutes in case a push notification was lost, and renews channels.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------

create table public.google_connections (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  google_email text,
  scopes text not null default '',
  token_secret_id uuid,                 -- vault.secrets id of the refresh token
  status text not null default 'connected' check (status in ('connected', 'error')),
  last_error text,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.google_connections enable row level security;

-- One sign-in in progress: the random state Google returns and the PKCE verifier (10 minutes).
create table public.google_oauth_states (
  state text primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  code_verifier text not null,
  created_at timestamptz not null default now()
);
alter table public.google_oauth_states enable row level security;

create table public.trip_calendar_sync (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  enabled boolean not null default false,
  google_calendar_id text,
  calendar_summary text,                -- the trip name last written to Google
  sync_token text,
  channel_id text,
  channel_resource_id text,
  channel_token text,
  channel_expires_at timestamptz,
  dirty boolean not null default true,
  dirty_at timestamptz,
  last_pushed_at timestamptz,
  last_pulled_at timestamptz,
  last_error text,
  last_error_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.trip_calendar_sync enable row level security;
create unique index trip_calendar_sync_channel on public.trip_calendar_sync (channel_id) where channel_id is not null;

-- Each Google event the app made: an entry, a payment due date or a cancellation deadline.
-- `pushed` holds the values last written, so a Google edit can be told from the app's own.
create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('entry', 'payment', 'deadline')),
  source_id uuid not null,
  google_event_id text not null,
  etag text,
  pushed jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz not null default now(),
  unique (trip_id, kind, source_id),
  unique (trip_id, google_event_id)
);
alter table public.calendar_events enable row level security;
-- The owner may see which entries have an event (for the "Open in Google Calendar" link).
create policy calendar_events_owner_select on public.calendar_events
  for select to authenticated using (owner_id = (select auth.uid()));
grant select on public.calendar_events to authenticated;

revoke all on public.google_connections, public.google_oauth_states, public.trip_calendar_sync from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Dirty flags: anything an event is built from marks its trip for the next push
-- ---------------------------------------------------------------------------------------------

create function public.gcal_mark_trip(p_trip uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.trip_calendar_sync
     set dirty = true, dirty_at = coalesce(dirty_at, now())
   where trip_id = p_trip and enabled and not dirty;
$$;
revoke all on function public.gcal_mark_trip(uuid) from public, anon, authenticated;

create function public.gcal_mark_from_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record := coalesce(new, old);
  v_trip uuid;
begin
  if tg_table_name in ('trips') then
    v_trip := r.id;
  elsif tg_table_name in ('entries', 'trip_days') then
    v_trip := r.trip_id;
  else
    -- entry_stays, entry_transports, payments, cancellation_deadlines: through their entry.
    select e.trip_id into v_trip from public.entries e where e.id = r.entry_id;
  end if;
  if v_trip is not null then
    perform public.gcal_mark_trip(v_trip);
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'entries' and old.trip_id is distinct from new.trip_id then
    perform public.gcal_mark_trip(old.trip_id);
  end if;
  return null;
end;
$$;
revoke all on function public.gcal_mark_from_row() from public, anon, authenticated;

create trigger gcal_mark after insert or update or delete on public.entries
  for each row execute function public.gcal_mark_from_row();
create trigger gcal_mark after insert or update or delete on public.entry_stays
  for each row execute function public.gcal_mark_from_row();
create trigger gcal_mark after insert or update or delete on public.entry_transports
  for each row execute function public.gcal_mark_from_row();
create trigger gcal_mark after insert or update or delete on public.payments
  for each row execute function public.gcal_mark_from_row();
create trigger gcal_mark after insert or update or delete on public.cancellation_deadlines
  for each row execute function public.gcal_mark_from_row();
create trigger gcal_mark after insert or update or delete on public.trip_days
  for each row execute function public.gcal_mark_from_row();
create trigger gcal_mark after update on public.trips
  for each row execute function public.gcal_mark_from_row();

-- ---------------------------------------------------------------------------------------------
-- Status for the app (no tokens, channel secrets or sync tokens)
-- ---------------------------------------------------------------------------------------------

create function public.google_calendar_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object('connected', true, 'email', c.google_email, 'status', c.status, 'last_error', c.last_error, 'connected_at', c.connected_at)
       from public.google_connections c where c.owner_id = (select auth.uid())),
    jsonb_build_object('connected', false));
$$;
revoke all on function public.google_calendar_status() from public, anon;
grant execute on function public.google_calendar_status() to authenticated;

create function public.trip_calendar_status(p_trip uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object(
        'enabled', s.enabled, 'calendar_id', s.google_calendar_id, 'pending', s.dirty and s.enabled,
        'last_pushed_at', s.last_pushed_at, 'last_pulled_at', s.last_pulled_at,
        'last_error', s.last_error, 'last_error_at', s.last_error_at)
       from public.trip_calendar_sync s
      where s.trip_id = p_trip and s.owner_id = (select auth.uid())),
    jsonb_build_object('enabled', false));
$$;
revoke all on function public.trip_calendar_status(uuid) from public, anon;
grant execute on function public.trip_calendar_status(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Service-role only: the Google token in Vault, and saves made on the owner's behalf
-- ---------------------------------------------------------------------------------------------

create function public.gcal_save_token(p_owner uuid, p_email text, p_scopes text, p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret uuid;
begin
  select token_secret_id into v_secret from public.google_connections where owner_id = p_owner;
  if v_secret is not null and exists (select 1 from vault.secrets where id = v_secret) then
    perform vault.update_secret(v_secret, p_token);
  else
    v_secret := vault.create_secret(p_token, 'gcal_refresh_' || p_owner::text, 'Google Calendar refresh token (Trip Planner)');
  end if;
  insert into public.google_connections (owner_id, google_email, scopes, token_secret_id, status, last_error, connected_at, updated_at)
  values (p_owner, p_email, coalesce(p_scopes, ''), v_secret, 'connected', null, now(), now())
  on conflict (owner_id) do update
    set google_email = excluded.google_email, scopes = excluded.scopes, token_secret_id = excluded.token_secret_id,
        status = 'connected', last_error = null, connected_at = now(), updated_at = now();
end;
$$;

create function public.gcal_token(p_owner uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select d.decrypted_secret
    from public.google_connections c
    join vault.decrypted_secrets d on d.id = c.token_secret_id
   where c.owner_id = p_owner;
$$;

-- Disconnect: the token goes from Vault, and sync stops for every trip (calendars stay in Google).
create function public.gcal_forget(p_owner uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret uuid;
begin
  select token_secret_id into v_secret from public.google_connections where owner_id = p_owner;
  if v_secret is not null then
    delete from vault.secrets where id = v_secret;
  end if;
  delete from public.google_connections where owner_id = p_owner;
  update public.trip_calendar_sync
     set enabled = false, channel_id = null, channel_resource_id = null, channel_token = null,
         channel_expires_at = null, sync_token = null, updated_at = now()
   where owner_id = p_owner;
end;
$$;

-- A change from Google, saved through the app's own save_entry, as the owner.
create function public.gcal_save_entry(p_owner uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.entries where id = (p ->> 'id')::uuid and owner_id = p_owner) then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_owner, 'role', 'authenticated')::text, true);
  return public.save_entry(p);
end;
$$;

create function public.gcal_set_archived(p_owner uuid, p_entry uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.entries where id = p_entry and owner_id = p_owner) then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_owner, 'role', 'authenticated')::text, true);
  perform public.set_entry_archived(p_entry, p_archived);
end;
$$;

revoke all on function public.gcal_save_token(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.gcal_token(uuid) from public, anon, authenticated;
revoke all on function public.gcal_forget(uuid) from public, anon, authenticated;
revoke all on function public.gcal_save_entry(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.gcal_set_archived(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.gcal_save_token(uuid, text, text, text) to service_role;
grant execute on function public.gcal_token(uuid) to service_role;
grant execute on function public.gcal_forget(uuid) to service_role;
grant execute on function public.gcal_save_entry(uuid, jsonb) to service_role;
grant execute on function public.gcal_set_archived(uuid, uuid, boolean) to service_role;
grant select, insert, update, delete on public.google_connections, public.google_oauth_states, public.trip_calendar_sync, public.calendar_events to service_role;

-- ---------------------------------------------------------------------------------------------
-- Schedule: every 5 minutes, call `gcal` with the shared secret kept in Vault as
-- 'gcal_cron_secret' (set outside this file; the same value is the GCAL_CRON_SECRET function
-- secret). Without that Vault secret the call carries no secret and the function ignores it.
-- ---------------------------------------------------------------------------------------------

select cron.schedule(
  'gcal-sync',
  '*/5 * * * *',
  $cron$
  select net.http_post(
    url := 'https://fhardgtsnacrrlndmtkn.supabase.co/functions/v1/gcal',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-gcal-cron', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'gcal_cron_secret'), '')),
    body := '{"action":"cron"}'::jsonb,
    timeout_milliseconds := 60000);
  $cron$
);
