-- Budget and currency tests (V1.3). Runs in one transaction and ROLLS BACK. Made-up data only.
-- Checks: home currency defaults to CAD and only its owner can change it; exchange rates are
-- readable by a signed-in user, written only by the server, hidden from anon; place estimates
-- and the payment home amount save; another user cannot see or change them; the daily job exists.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('eeeeeeee-0000-4000-8000-00000000001b', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'budget-owner@example.invalid', now(), now()),
  ('eeeeeeee-0000-4000-8000-00000000001c', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'budget-other@example.invalid', now(), now());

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

-- ------------------------------------------------------------------ the server stores rates
set local role service_role;
insert into public.exchange_rates (rate_date, currency, cad_per_unit, source) values
  ('2030-05-01', 'EUR', 1.4800, 'boc'),
  ('2030-05-01', 'VND', 0.0000540, 'currency-api');
reset role;

-- ------------------------------------------------------------------ owner
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000001b","role":"authenticated"}', true);
set local role authenticated;

select pg_temp.fail_unless((select home_currency from public.profiles) = 'CAD', 'home currency defaults to CAD');
update public.profiles set home_currency = 'EUR';
select pg_temp.fail_unless((select home_currency from public.profiles) = 'EUR', 'owner changes the home currency');
update public.profiles set home_currency = 'CAD';

select pg_temp.fail_unless((select count(*) from public.exchange_rates where rate_date = '2030-05-01') = 2, 'owner reads rates');
select pg_temp.denied($q$insert into public.exchange_rates (rate_date, currency, cad_per_unit, source) values ('2030-05-02', 'EUR', 1, 'boc')$q$, 'owner writes a rate');
select pg_temp.denied($q$update public.exchange_rates set cad_per_unit = 2$q$, 'owner changes a rate');

-- A trip made without a home currency still saves (part A: the trip column is optional now).
select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Budget test', 'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-03',
  'home_time_zone', 'Europe/Lisbon'))::text, true);
select set_config('test.entry', public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'Tram ride', 'type', 'Activities',
  'stage', 'planned', 'booking_status', 'booked',
  'booking', jsonb_build_object('total', '40', 'currency', 'EUR'),
  'payments', jsonb_build_array(jsonb_build_object('label', 'Deposit', 'amount', '20', 'currency', 'EUR',
     'paid_at', '2030-04-01T10:00:00Z', 'home_amount', '29.95'))))::text, true);
select pg_temp.fail_unless((select home_amount from public.payments where entry_id = current_setting('test.entry')::uuid) = 29.95, 'payment keeps its home amount');

insert into public.place_guides (trip_id, place_key, room_rate, meal_rate, rooms, tables)
values (current_setting('test.trip')::uuid, 'lisbon#1', 120, 45, 2, 1);
select pg_temp.fail_unless((select rooms from public.place_guides where trip_id = current_setting('test.trip')::uuid) = 2, 'estimates save');

-- ------------------------------------------------------------------ another user
reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000001c","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.fail_unless((select count(*) from public.profiles) = 1 and (select id from public.profiles) = 'eeeeeeee-0000-4000-8000-00000000001c', 'other user sees only their own profile');
select pg_temp.fail_unless((select count(*) from public.place_guides where trip_id = current_setting('test.trip')::uuid) = 0, 'other user sees no estimates');
select pg_temp.fail_unless((select count(*) from public.payments where entry_id = current_setting('test.entry')::uuid) = 0, 'other user sees no payments');
update public.place_guides set room_rate = 1 where trip_id = current_setting('test.trip')::uuid;
reset role;
select pg_temp.fail_unless((select room_rate from public.place_guides where trip_id = current_setting('test.trip')::uuid) = 120, 'other user cannot change estimates');

-- ------------------------------------------------------------------ anon
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.denied('select * from public.exchange_rates', 'anon reads rates');
reset role;

-- ------------------------------------------------------------------ the daily job
select pg_temp.fail_unless(exists (select 1 from cron.job where jobname = 'rates-daily'), 'daily rates job exists');

select 'budget tests passed' as result;
rollback;
