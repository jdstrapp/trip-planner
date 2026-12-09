-- Row-level security and schema rule tests.
-- Runs inside one transaction and ROLLS BACK: nothing is left in the database.
--   npm run test:db   (supabase db query --remote -f supabase/tests/rls_test.sql)
-- Any failed expectation raises an exception whose message starts with FAIL.

begin;

-- Two throwaway users: A (stands in for the owner) and B (any other signed-in account).
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values
  ('aaaaaaaa-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'rls-test-a@example.invalid', now(), now()),
  ('bbbbbbbb-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'rls-test-b@example.invalid', now(), now());

-- Helper: expect a statement to fail.
create function pg_temp.expect_error(stmt text, label text)
returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    return;
  end;
  raise exception 'FAIL: % (statement succeeded but should have been rejected)', label;
end;
$$;

create function pg_temp.expect_count(stmt text, expected bigint, label text)
returns void language plpgsql as $$
declare n bigint;
begin
  execute stmt into n;
  if n is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, n;
  end if;
end;
$$;

create function pg_temp.expect_zero_or_denied(stmt text, label text)
returns void language plpgsql as $$
declare n bigint;
begin
  begin
    execute stmt into n;
  exception when insufficient_privilege then
    return;
  end;
  if n <> 0 then
    raise exception 'FAIL: % (expected no rows, got %)', label, n;
  end if;
end;
$$;

grant execute on function pg_temp.expect_zero_or_denied(text, text) to anon, authenticated;
grant execute on function pg_temp.expect_error(text, text) to anon, authenticated;
grant execute on function pg_temp.expect_count(text, bigint, text) to anon, authenticated;

-- Profile rows are created automatically for new auth users.
select pg_temp.expect_count(
  $q$select count(*) from public.profiles where id in
     ('aaaaaaaa-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000002')$q$,
  2, 'profiles auto-created');

-- ------------------------------------------------------------------ user A writes data
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;

insert into public.trips (id, name, exact_start_date, exact_end_date, home_time_zone, home_currency,
                          public_slug, published_at)
values ('a0000000-0000-4000-8000-0000000000a1', 'A private trip', '2030-05-01', '2030-05-12',
        'Europe/Lisbon', 'CAD', null, null),
       ('a0000000-0000-4000-8000-0000000000a2', 'A published trip', null, null,
        'America/Toronto', 'CAD', 'a-published-trip', now());

insert into public.entries (id, trip_id, title, type, booking_status, notes,
                            start_at, start_time_zone)
values ('e0000000-0000-4000-8000-0000000000e1', 'a0000000-0000-4000-8000-0000000000a1',
        'River tour', 'Tours and tickets', 'booked', 'private note',
        '2030-05-04 08:00+01', 'Europe/Lisbon');

insert into public.entries (id, trip_id, title, type, booking_status, parent_entry_id)
values ('e0000000-0000-4000-8000-0000000000e2', 'a0000000-0000-4000-8000-0000000000a1',
        'Tour night 1', 'Stay', 'not_needed', 'e0000000-0000-4000-8000-0000000000e1');

insert into public.entry_stays (entry_id, check_in_day, nights, place_name)
values ('e0000000-0000-4000-8000-0000000000e2', '2030-05-04', 2, 'Test Valley');

insert into public.payments (entry_id, label, amount, currency, due_at, due_time_zone)
values ('e0000000-0000-4000-8000-0000000000e1', 'Deposit', 120, 'USD', '2030-03-01 00:00+00', 'UTC');

select pg_temp.expect_count($q$select count(*) from public.trips$q$, 2, 'A sees own trips');
select pg_temp.expect_count($q$select count(*) from public.entries$q$, 2, 'A sees own entries');

-- Derived check-out day.
select pg_temp.expect_count(
  $q$select count(*) from public.entry_stays where check_out_day = date '2030-05-06'$q$,
  1, 'check_out_day = check_in_day + nights');

-- Schema rules.
select pg_temp.expect_error(
  $q$insert into public.trips (name, home_time_zone, home_currency) values ('Bad tz', 'Mars/Olympus', 'CAD')$q$,
  'invalid IANA time zone rejected');
select pg_temp.expect_error(
  $q$insert into public.trips (name, exact_start_date, exact_end_date, home_time_zone, home_currency)
     values ('Backwards', '2030-05-09', '2030-05-01', 'UTC', 'CAD')$q$,
  'end date before start date rejected');
select pg_temp.expect_error(
  $q$insert into public.entries (trip_id, title, type, booking_status, start_at)
     values ('a0000000-0000-4000-8000-0000000000a1', 'No zone', 'Sites', 'not_needed', now())$q$,
  'timed entry without time zone rejected');
select pg_temp.expect_error(
  $q$insert into public.entries (trip_id, title, type, booking_status, parent_entry_id)
     values ('a0000000-0000-4000-8000-0000000000a1', 'Booked tour night', 'Stay', 'to_book',
             'e0000000-0000-4000-8000-0000000000e1')$q$,
  'tour night cannot carry its own booking');
select pg_temp.expect_error(
  $q$insert into public.trips (owner_id, name, home_time_zone, home_currency)
     values ('bbbbbbbb-0000-4000-8000-000000000002', 'Planted in B', 'UTC', 'CAD')$q$,
  'A cannot create a row owned by B');
select pg_temp.expect_error(
  $q$update public.profiles set display_name = 'x' where id = 'aaaaaaaa-0000-4000-8000-000000000001'
     returning (select 1/0)$q$,
  'sanity: expect_error catches failures');

-- Explicit offsets are accepted as zones.
insert into public.entries (trip_id, title, type, booking_status, start_at, start_time_zone)
values ('a0000000-0000-4000-8000-0000000000a1', 'Offset entry', 'Sites', 'not_needed',
        '2030-05-05 10:00+01', '+01:00');

-- Archiving the tour archives its nights; restoring restores them.
update public.entries set archived_at = now() where id = 'e0000000-0000-4000-8000-0000000000e1';
select pg_temp.expect_count(
  $q$select count(*) from public.entries where id = 'e0000000-0000-4000-8000-0000000000e2' and archived_at is not null$q$,
  1, 'archiving tour archives its nights');
update public.entries set archived_at = null where id = 'e0000000-0000-4000-8000-0000000000e1';
select pg_temp.expect_count(
  $q$select count(*) from public.entries where id = 'e0000000-0000-4000-8000-0000000000e2' and archived_at is null$q$,
  1, 'restoring tour restores its nights');
select pg_temp.expect_count(
  $q$select count(*) from public.entries where id = 'e0000000-0000-4000-8000-0000000000e1' and stage = 'planned'$q$,
  1, 'restore keeps the previous stage (Planned: booked on insert)');

-- Storage: A may only use its own folder.
select pg_temp.expect_error(
  $q$insert into storage.objects (bucket_id, name) values ('trip-files', 'bbbbbbbb-0000-4000-8000-000000000002/x.pdf')$q$,
  'A cannot write into B storage folder');

reset role;

-- ------------------------------------------------------------------ user B sees nothing of A's
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;

select pg_temp.expect_count($q$select count(*) from public.trips$q$, 0, 'B cannot read A trips');
select pg_temp.expect_count($q$select count(*) from public.entries$q$, 0, 'B cannot read A entries');
select pg_temp.expect_count($q$select count(*) from public.payments$q$, 0, 'B cannot read A payments');
select pg_temp.expect_count($q$select count(*) from public.entry_stays$q$, 0, 'B cannot read A stays');
select pg_temp.expect_count($q$select count(*) from public.profiles$q$, 1, 'B sees only own profile');
select pg_temp.expect_count(
  $q$with u as (update public.trips set name = 'hijacked' returning 1) select count(*) from u$q$,
  0, 'B cannot update A trips');
select pg_temp.expect_count(
  $q$with d as (delete from public.entries returning 1) select count(*) from d$q$,
  0, 'B cannot delete A entries');
select pg_temp.expect_error(
  $q$insert into public.entries (trip_id, owner_id, title, type, booking_status)
     values ('a0000000-0000-4000-8000-0000000000a1', 'bbbbbbbb-0000-4000-8000-000000000002',
             'Planted', 'Sites', 'not_needed')$q$,
  'B cannot attach an entry to A trip');
select pg_temp.expect_error(
  $q$insert into public.entries (trip_id, owner_id, title, type, booking_status)
     values ('a0000000-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-000000000001',
             'Planted', 'Sites', 'not_needed')$q$,
  'B cannot insert rows owned by A');
reset role;

-- ------------------------------------------------------------------ anonymous visitor
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select pg_temp.expect_error($q$select count(*) from public.trips$q$, 'anon cannot read trips');
select pg_temp.expect_error($q$select count(*) from public.trips where published_at is not null$q$,
  'anon cannot read published trips directly');
select pg_temp.expect_error($q$select count(*) from public.entries$q$, 'anon cannot read entries');
select pg_temp.expect_error($q$select count(*) from public.payments$q$, 'anon cannot read payments');
select pg_temp.expect_error($q$select count(*) from public.profiles$q$, 'anon cannot read profiles');
select pg_temp.expect_error(
  $q$insert into public.trips (name, home_time_zone, home_currency) values ('anon', 'UTC', 'CAD')$q$,
  'anon cannot insert trips');
select pg_temp.expect_error(
  $q$update public.trips set name = 'x'$q$, 'anon cannot update trips');
select pg_temp.expect_error(
  $q$delete from public.entries$q$, 'anon cannot delete entries');
select pg_temp.expect_zero_or_denied(
  $q$select count(*) from storage.objects where bucket_id = 'trip-files'$q$,
  'anon sees no private storage objects');
select pg_temp.expect_error(
  $q$insert into storage.objects (bucket_id, name) values ('trip-files', 'aaaaaaaa-0000-4000-8000-000000000001/x.pdf')$q$,
  'anon cannot upload to private bucket');

reset role;

-- Bucket must be private.
select pg_temp.expect_count(
  $q$select count(*) from storage.buckets where id = 'trip-files' and public = false$q$,
  1, 'trip-files bucket is private');

-- Every public table has RLS enabled.
select pg_temp.expect_count(
  $q$select count(*) from pg_tables where schemaname = 'public' and not rowsecurity$q$,
  0, 'all public tables have RLS enabled');

select 'ALL RLS TESTS PASSED' as result;

rollback;
