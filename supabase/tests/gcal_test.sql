-- Google Calendar sync tests (V1.2). Runs in one transaction and ROLLS BACK. Made-up data only.
-- Checks: no client can read Google tokens, channel secrets or sync tokens, or call the
-- service-role functions; the owner sees only status; changes mark the trip for the next push;
-- the token goes into Vault and comes back only for the service role; disconnect forgets it.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('eeeeeeee-0000-4000-8000-00000000000b', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'gcal-owner@example.invalid', now(), now()),
  ('eeeeeeee-0000-4000-8000-00000000000c', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'gcal-other@example.invalid', now(), now());

create function pg_temp.fail_unless(ok boolean, what text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAIL: %', what; end if;
end $$;
grant execute on function pg_temp.fail_unless(boolean, text) to anon, authenticated, service_role;

create function pg_temp.denied(q text, what text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'FAIL: % (was allowed)', what;
exception when insufficient_privilege then null;
end $$;
grant execute on function pg_temp.denied(text, text) to anon, authenticated;

-- ------------------------------------------------------------------ owner makes a trip and an entry
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000000b","role":"authenticated"}', true);
set local role authenticated;

select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Calendar test', 'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-03',
  'home_time_zone', 'Europe/Lisbon', 'home_currency', 'EUR'))::text, true);
select set_config('test.entry', public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'Tram ride', 'type', 'Activities',
  'stage', 'planned', 'booking_status', 'not_needed',
  'start_at', '2030-05-02T09:00:00Z', 'start_time_zone', 'Europe/Lisbon'))::text, true);

select pg_temp.fail_unless((public.google_calendar_status() ->> 'connected')::boolean = false, 'not connected yet');
select pg_temp.fail_unless((public.trip_calendar_status(current_setting('test.trip')::uuid) ->> 'enabled')::boolean = false, 'sync off yet');

select pg_temp.denied('select * from public.google_connections', 'owner reads google_connections');
select pg_temp.denied('select * from public.trip_calendar_sync', 'owner reads trip_calendar_sync');
select pg_temp.denied('select * from public.google_oauth_states', 'owner reads oauth states');
select pg_temp.denied($q$select public.gcal_token('eeeeeeee-0000-4000-8000-00000000000b')$q$, 'owner reads the token');
select pg_temp.denied($q$select public.gcal_save_token('eeeeeeee-0000-4000-8000-00000000000b', 'x', 'y', 'z')$q$, 'owner writes a token');
select pg_temp.denied($q$select public.gcal_forget('eeeeeeee-0000-4000-8000-00000000000b')$q$, 'owner calls forget');
select pg_temp.denied($q$select public.gcal_save_entry('eeeeeeee-0000-4000-8000-00000000000b', '{}'::jsonb)$q$, 'owner calls gcal_save_entry');
select pg_temp.denied($q$select public.gcal_mark_trip(gen_random_uuid())$q$, 'owner calls gcal_mark_trip');
select pg_temp.denied('insert into public.calendar_events (trip_id, owner_id, kind, source_id, google_event_id) values (gen_random_uuid(), gen_random_uuid(), ''entry'', gen_random_uuid(), ''x'')', 'owner writes calendar_events');

-- ------------------------------------------------------------------ the service role connects and turns sync on
reset role;
set local role service_role;
select public.gcal_save_token('eeeeeeee-0000-4000-8000-00000000000b', 'gcal-owner@example.invalid', 'calendar.app.created', 'REFRESH-TOKEN-1');
select pg_temp.fail_unless(public.gcal_token('eeeeeeee-0000-4000-8000-00000000000b') = 'REFRESH-TOKEN-1', 'token comes back for the service role');
select public.gcal_save_token('eeeeeeee-0000-4000-8000-00000000000b', 'gcal-owner@example.invalid', 'calendar.app.created', 'REFRESH-TOKEN-2');
select pg_temp.fail_unless(public.gcal_token('eeeeeeee-0000-4000-8000-00000000000b') = 'REFRESH-TOKEN-2', 'reconnecting replaces the token');
insert into public.trip_calendar_sync (trip_id, owner_id, enabled, google_calendar_id, dirty, channel_id, channel_token, sync_token)
values (current_setting('test.trip')::uuid, 'eeeeeeee-0000-4000-8000-00000000000b', true, 'cal-1@group.calendar.google.com', false, 'chan-1', 'CHANNEL-SECRET', 'SYNC-TOKEN');
insert into public.calendar_events (trip_id, owner_id, kind, source_id, google_event_id)
values (current_setting('test.trip')::uuid, 'eeeeeeee-0000-4000-8000-00000000000b', 'entry', current_setting('test.entry')::uuid, 'evt1');
reset role;
select pg_temp.fail_unless(not exists (select 1 from vault.secrets s join public.google_connections c on c.token_secret_id = s.id where s.secret = 'REFRESH-TOKEN-2'), 'the token is stored encrypted');

-- ------------------------------------------------------------------ owner: status only, and edits mark the trip
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000000b","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.fail_unless((public.google_calendar_status() ->> 'email') = 'gcal-owner@example.invalid', 'owner sees the connected account');
select pg_temp.fail_unless(public.google_calendar_status()::text not like '%TOKEN%', 'status shows no token');
select pg_temp.fail_unless((public.trip_calendar_status(current_setting('test.trip')::uuid) ->> 'calendar_id') = 'cal-1@group.calendar.google.com', 'owner sees the calendar id');
select pg_temp.fail_unless(public.trip_calendar_status(current_setting('test.trip')::uuid)::text not like '%SECRET%' and public.trip_calendar_status(current_setting('test.trip')::uuid)::text not like '%SYNC-TOKEN%', 'status shows no channel secret or sync token');
select pg_temp.fail_unless((select count(*) from public.calendar_events) = 1, 'owner sees which entries have an event');
select pg_temp.fail_unless((public.trip_calendar_status(current_setting('test.trip')::uuid) ->> 'pending')::boolean = false, 'nothing pending yet');

update public.entries set title = 'Tram 28' where id = current_setting('test.entry')::uuid;
select pg_temp.fail_unless((public.trip_calendar_status(current_setting('test.trip')::uuid) ->> 'pending')::boolean, 'an entry edit marks the trip for the next push');
-- Every table an event is built from can still be changed (and marks the trip).
update public.trips set name = 'Calendar test 2' where id = current_setting('test.trip')::uuid;
update public.trip_days set place_id = place_id where trip_id = current_setting('test.trip')::uuid;
select public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'Hotel', 'type', 'Stay', 'stage', 'planned', 'booking_status', 'booked',
  'stay', jsonb_build_object('check_in_day', '2030-05-01', 'nights', 2, 'place_name', 'Lisbon'),
  'payments', jsonb_build_array(jsonb_build_object('label', 'Deposit', 'amount', 10, 'currency', 'EUR', 'due_at', '2030-04-01T00:00:00Z', 'due_time_zone', 'Europe/Lisbon'))));
update public.entry_stays set nights = 2 where entry_id in (select id from public.entries where title = 'Hotel' and trip_id = current_setting('test.trip')::uuid);
update public.payments set label = 'Deposit paid' where entry_id in (select id from public.entries where title = 'Hotel' and trip_id = current_setting('test.trip')::uuid);

-- ------------------------------------------------------------------ another user sees nothing
reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000000c","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.fail_unless((public.google_calendar_status() ->> 'connected')::boolean = false, 'another user is not connected');
select pg_temp.fail_unless((public.trip_calendar_status(current_setting('test.trip')::uuid) ->> 'enabled')::boolean = false, 'another user sees no sync');
select pg_temp.fail_unless((select count(*) from public.calendar_events) = 0, 'another user sees no events');

-- ------------------------------------------------------------------ anon: nothing
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.denied('select public.google_calendar_status()', 'anon reads connection status');
select pg_temp.denied('select * from public.calendar_events', 'anon reads calendar_events');

-- ------------------------------------------------------------------ disconnect forgets the token and stops sync
reset role;
set local role service_role;
select public.gcal_forget('eeeeeeee-0000-4000-8000-00000000000b');
select pg_temp.fail_unless(public.gcal_token('eeeeeeee-0000-4000-8000-00000000000b') is null, 'token is gone after disconnect');
reset role;
select pg_temp.fail_unless(not exists (select 1 from vault.secrets where name = 'gcal_refresh_eeeeeeee-0000-4000-8000-00000000000b'), 'Vault secret deleted');
select pg_temp.fail_unless((select not enabled and channel_token is null and sync_token is null from public.trip_calendar_sync where trip_id = current_setting('test.trip')::uuid), 'sync off, channel secret and sync token cleared');
select pg_temp.fail_unless(exists (select 1 from cron.job where jobname = 'gcal-sync'), 'the 5-minute schedule exists');

-- The service role (the gcal function) can read everything a calendar is built from.
set local role service_role;
select pg_temp.fail_unless((select count(*) from public.trips t join public.places p on p.trip_id = t.id join public.trip_days d on d.trip_id = t.id
  join public.entries e on e.trip_id = t.id left join public.entry_stays s on s.entry_id = e.id left join public.entry_transports x on x.entry_id = e.id
  left join public.payments pay on pay.entry_id = e.id left join public.cancellation_deadlines c on c.entry_id = e.id where t.id = current_setting('test.trip')::uuid) > 0,
  'service role reads trips, places, days, entries, stays, journeys, payments and deadlines');
reset role;

select 'gcal tests passed' as result;
rollback;
