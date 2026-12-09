-- Booked moves Idea/Shortlisted to Planned. Runs in one transaction and ROLLS BACK.
-- Made-up data only. Any failed expectation raises an exception starting with FAIL.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values ('cccccccc-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'booking-test@example.invalid', now(), now());

create function pg_temp.eq(actual text, expected text, label text)
returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, coalesce(expected, 'NULL'), coalesce(actual, 'NULL');
  end if;
end;
$$;
grant execute on function pg_temp.eq(text, text, text) to authenticated;

select set_config('request.jwt.claims',
  '{"sub":"cccccccc-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;

select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Booking test', 'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-05',
  'home_time_zone', 'Europe/Lisbon', 'home_currency', 'EUR'))::text, true);

create function pg_temp.stay(title text, stage text, booking text, entry_id uuid default null)
returns uuid language sql as $$
  select public.save_entry(jsonb_build_object(
    'id', entry_id, 'trip_id', current_setting('test.trip'), 'title', title, 'type', 'Stay',
    'stage', stage, 'booking_status', booking,
    'stay', jsonb_build_object('check_in_day', '2030-05-01', 'nights', 2, 'place_name', 'Lisbon')));
$$;
grant execute on function pg_temp.stay(text, text, text, uuid) to authenticated;
create function pg_temp.stage_of(t text) returns text language sql as $$
  select stage::text from public.entries where title = t;
$$;
grant execute on function pg_temp.stage_of(text) to authenticated;

-- New entry saved as an Idea but already Booked: becomes Planned and covers its nights.
select pg_temp.stay('Hotel A', 'idea', 'booked');
select pg_temp.eq(pg_temp.stage_of('Hotel A'), 'planned', 'new booked idea becomes planned');
select pg_temp.eq((select missing_nights::text from public.trip_summaries where trip_id = current_setting('test.trip')::uuid),
  '2', 'booked stay covers its nights (4 nights - 2)');

-- Shortlisted entry changed to Booked: becomes Planned.
select set_config('test.b', pg_temp.stay('Hotel B', 'shortlisted', 'to_book')::text, true);
select pg_temp.eq(pg_temp.stage_of('Hotel B'), 'shortlisted', 'to-book shortlisted stays shortlisted');
select pg_temp.stay('Hotel B', 'shortlisted', 'booked', current_setting('test.b')::uuid);
select pg_temp.eq(pg_temp.stage_of('Hotel B'), 'planned', 'shortlisted changed to booked becomes planned');

-- Owner deliberately moves a booked entry back to Idea: allowed (booking unchanged).
select pg_temp.stay('Hotel B', 'idea', 'booked', current_setting('test.b')::uuid);
select pg_temp.eq(pg_temp.stage_of('Hotel B'), 'idea', 'booked entry can be moved back to idea');

-- Done stays Done.
select pg_temp.stay('Hotel C', 'done', 'booked');
select pg_temp.eq(pg_temp.stage_of('Hotel C'), 'done', 'done booked stays done');

select 'booking_stage_test: all checks passed' as result;

rollback;
