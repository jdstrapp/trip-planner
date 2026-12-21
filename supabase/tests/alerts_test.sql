-- V3.3 alerts and briefings tests. Runs in one transaction and ROLLS BACK. Made-up data only.
-- Checks: the owner manages their own push addresses and nobody else's; the owner reads their
-- briefings and alerts and may only dismiss them; another user sees nothing; anon sees nothing;
-- nobody but the service role reads alert_watch.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('eeeeeeee-0000-4000-8000-00000000000d', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'alerts-owner@example.invalid', now(), now()),
  ('eeeeeeee-0000-4000-8000-00000000000e', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'alerts-other@example.invalid', now(), now());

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

-- ------------------------------------------------------------------ owner: trip and push address
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000000d","role":"authenticated"}', true);
set local role authenticated;

select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Alerts test', 'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-03',
  'home_time_zone', 'America/Toronto'))::text, true);

insert into public.push_devices (token) values ('ExponentPushToken[test-owner-0001]');
select pg_temp.fail_unless((select count(*) from public.push_devices) = 1, 'owner saves a push address');
select pg_temp.fail_unless((select owner_id from public.push_devices) = 'eeeeeeee-0000-4000-8000-00000000000d', 'push address is the owner''s');
select pg_temp.denied('insert into public.briefings (trip_id, owner_id, kind, for_date, time_zone, title) values (current_setting(''test.trip'')::uuid, ''eeeeeeee-0000-4000-8000-00000000000d'', ''daily'', ''2030-05-01'', ''UTC'', ''x'')', 'owner writes a briefing');
select pg_temp.denied('select * from public.alert_watch', 'owner reads alert_watch');

-- ------------------------------------------------------------------ service role writes a briefing and an alert
reset role;
set local role service_role;
insert into public.briefings (trip_id, owner_id, kind, for_date, time_zone, title, status, body)
values (current_setting('test.trip')::uuid, 'eeeeeeee-0000-4000-8000-00000000000d', 'daily', '2030-05-01', 'America/Toronto', 'Daily briefing', 'ready', '{"sections":[]}');
insert into public.trip_alerts (trip_id, owner_id, source, source_key, category, severity, title)
values (current_setting('test.trip')::uuid, 'eeeeeeee-0000-4000-8000-00000000000d', 'usgs', 'us7000test', 'hazard', 'warning', 'Earthquake near Lisbon');
insert into public.alert_watch (trip_id) values (current_setting('test.trip')::uuid);

-- ------------------------------------------------------------------ owner reads and dismisses, nothing else
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000000d","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.fail_unless((select count(*) from public.briefings) = 1, 'owner reads the briefing');
select pg_temp.fail_unless((select count(*) from public.trip_alerts) = 1, 'owner reads the alert');
update public.briefings set dismissed_at = now();
update public.trip_alerts set dismissed_at = now();
select pg_temp.fail_unless((select dismissed_at is not null from public.briefings), 'owner dismisses the briefing');
select pg_temp.fail_unless((select dismissed_at is not null from public.trip_alerts), 'owner dismisses the alert');
select pg_temp.denied('update public.briefings set title = ''changed''', 'owner rewrites a briefing');
select pg_temp.denied('update public.trip_alerts set summary = ''changed''', 'owner rewrites an alert');

-- ------------------------------------------------------------------ another user sees nothing
reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000000e","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.fail_unless((select count(*) from public.briefings) = 0, 'other user cannot read briefings');
select pg_temp.fail_unless((select count(*) from public.trip_alerts) = 0, 'other user cannot read alerts');
select pg_temp.fail_unless((select count(*) from public.push_devices) = 0, 'other user cannot read push addresses');
update public.push_devices set token = 'ExponentPushToken[stolen-0000001]';
reset role;
select pg_temp.fail_unless((select token from public.push_devices where owner_id = 'eeeeeeee-0000-4000-8000-00000000000d') = 'ExponentPushToken[test-owner-0001]', 'other user cannot change the owner''s push address');

-- ------------------------------------------------------------------ anon sees nothing
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.denied('select * from public.briefings', 'anon reads briefings');
select pg_temp.denied('select * from public.trip_alerts', 'anon reads alerts');
select pg_temp.denied('select * from public.push_devices', 'anon reads push addresses');

reset role;
select 'alerts tests passed' as result;
rollback;
