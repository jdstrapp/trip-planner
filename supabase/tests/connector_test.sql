-- V1.1 connector rules. Runs in one transaction and ROLLS BACK.
-- Made-up data only. Any failed expectation raises an exception starting with FAIL.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values ('dddddddd-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'connector-test@example.invalid', now(), now());

create function pg_temp.eq(actual text, expected text, label text)
returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, coalesce(expected, 'NULL'), coalesce(actual, 'NULL');
  end if;
end;
$$;
grant execute on function pg_temp.eq(text, text, text) to authenticated;

create function pg_temp.as_app() returns void language sql as $$
  select set_config('request.jwt.claims',
    '{"sub":"dddddddd-0000-4000-8000-000000000004","role":"authenticated"}', true);
$$;
create function pg_temp.as_claude() returns void language sql as $$
  select set_config('request.jwt.claims',
    '{"sub":"dddddddd-0000-4000-8000-000000000004","role":"authenticated","client_id":"test-claude-client"}', true);
$$;
grant execute on function pg_temp.as_app() to authenticated;
grant execute on function pg_temp.as_claude() to authenticated;

set local role authenticated;
select pg_temp.as_app();

select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Connector test', 'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-05',
  'home_time_zone', 'Europe/Lisbon', 'home_currency', 'EUR'))::text, true);

create function pg_temp.entry(title text, entry_id uuid default null)
returns uuid language sql as $$
  select public.save_entry(jsonb_build_object(
    'id', entry_id, 'trip_id', current_setting('test.trip'), 'title', title, 'type', 'Sites',
    'stage', 'idea', 'booking_status', 'not_needed'));
$$;
grant execute on function pg_temp.entry(text, uuid) to authenticated;
create function pg_temp.via(t text) returns text language sql as $$
  select created_via from public.entries where title = t;
$$;
grant execute on function pg_temp.via(text) to authenticated;

-- Created in the app.
select pg_temp.entry('From app');
select pg_temp.eq(pg_temp.via('From app'), 'app', 'app session creates app entries');

-- Created through the connector (OAuth token with client_id).
select pg_temp.as_claude();
select set_config('test.c', pg_temp.entry('From Claude')::text, true);
select pg_temp.eq(pg_temp.via('From Claude'), 'claude', 'OAuth token creates claude entries');

-- Editing in the app keeps the origin.
select pg_temp.as_app();
select pg_temp.entry('From Claude', current_setting('test.c')::uuid);
select pg_temp.eq(pg_temp.via('From Claude'), 'claude', 'origin survives later edits');

-- The connector cannot delete entries or trips, even archived ones, even directly.
select public.set_entry_archived(current_setting('test.c')::uuid, true);
select pg_temp.as_claude();
delete from public.entries where id = current_setting('test.c')::uuid;
do $$
begin
  perform public.delete_entry(current_setting('test.c')::uuid);
  raise exception 'FAIL: delete_entry succeeded for an OAuth client';
exception when sqlstate '22023' then
  null;  -- refused, as expected
end;
$$;
delete from public.trips where id = current_setting('test.trip')::uuid;
select pg_temp.eq((select count(*)::text from public.entries where id = current_setting('test.c')::uuid),
  '1', 'OAuth client cannot delete an entry');
select pg_temp.eq((select count(*)::text from public.trips where id = current_setting('test.trip')::uuid),
  '1', 'OAuth client cannot delete a trip');

-- The connector can still archive and restore (the approval rule is enforced by the tool).
select public.set_entry_archived(current_setting('test.c')::uuid, false);
select pg_temp.eq((select (archived_at is null)::text from public.entries where id = current_setting('test.c')::uuid),
  'true', 'OAuth client can restore');

-- The app session can still delete an archived entry.
select pg_temp.as_app();
select public.set_entry_archived(current_setting('test.c')::uuid, true);
select public.delete_entry(current_setting('test.c')::uuid);
select pg_temp.eq((select count(*)::text from public.entries where id = current_setting('test.c')::uuid),
  '0', 'app session can delete an archived entry');

select 'connector_test: all checks passed' as result;

rollback;
