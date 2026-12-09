-- Place/day derivation and save-function tests. Runs in one transaction and ROLLS BACK.
-- Uses a made-up test trip (not the owner's real plans):
--   2030-05-01 .. 2030-05-12
--   Lisbon 3 nights (May 1-3), Douro Valley tour 2 nights (May 4-5, tour children),
--   Porto 2 nights (May 6-7), May 8 missing, Lisbon again (May 9-11), fly home May 12.
-- Any failed expectation raises an exception starting with FAIL.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values
  ('aaaaaaaa-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'structure-test-a@example.invalid', now(), now()),
  ('bbbbbbbb-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'structure-test-b@example.invalid', now(), now());

create function pg_temp.eq(actual text, expected text, label text)
returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, coalesce(expected, 'NULL'), coalesce(actual, 'NULL');
  end if;
end;
$$;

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

grant execute on function pg_temp.eq(text, text, text) to anon, authenticated;
grant execute on function pg_temp.expect_error(text, text) to anon, authenticated;

select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;

-- Trip --------------------------------------------------------------------------------------
select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Test trip: Portugal and Spain',
  'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-12',
  'interests', jsonb_build_array('Food', 'Culture'),
  'home_time_zone', 'America/Toronto', 'home_currency', 'CAD'))::text, true);

select pg_temp.eq((select count(*)::text from public.trip_days where trip_id = current_setting('test.trip')::uuid),
  '12', 'one day per trip date');
select pg_temp.eq((select count(*)::text from public.places where trip_id = current_setting('test.trip')::uuid),
  '0', 'no places before stays');
select pg_temp.eq((select missing_nights::text from public.trip_summaries where trip_id = current_setting('test.trip')::uuid),
  '11', 'all 11 nights missing before stays');

-- Stays -------------------------------------------------------------------------------------
create function pg_temp.stay(title text, place text, country text, check_in date, nights int,
                             stage text default 'planned', parent uuid default null)
returns uuid language sql as $$
  select public.save_entry(jsonb_build_object(
    'trip_id', current_setting('test.trip'), 'title', title, 'type', 'Stay',
    'stage', stage, 'booking_status', case when parent is null then 'to_book' else 'not_needed' end,
    'parent_entry_id', parent,
    'stay', jsonb_build_object('check_in_day', check_in, 'nights', nights,
                               'check_in_time', '15:00', 'check_out_time', '11:00',
                               'place_name', place, 'country', country)));
$$;
grant execute on function pg_temp.stay(text, text, text, date, int, text, uuid) to authenticated;

select pg_temp.stay('Hotel Alfama', 'Lisbon', 'Portugal', '2030-05-01', 3);

select set_config('test.tour', public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'Douro wine tour', 'type', 'Tours and tickets',
  'stage', 'planned', 'booking_status', 'booked',
  'start_at', '2030-05-04 09:00+01', 'start_time_zone', 'Europe/Lisbon',
  'end_at', '2030-05-06 17:00+01', 'end_time_zone', 'Europe/Lisbon',
  'booking', jsonb_build_object('confirmation_number', 'TEST-123', 'total', 480, 'currency', 'EUR'),
  'payments', jsonb_build_array(jsonb_build_object('label', 'Deposit', 'amount', 100, 'currency', 'EUR',
                                                   'due_at', '2030-03-01T00:00:00Z', 'due_time_zone', 'UTC')),
  'deadlines', jsonb_build_array(jsonb_build_object('deadline_at', '2030-04-20T23:59:00+01:00',
                                                    'deadline_time_zone', 'Europe/Lisbon',
                                                    'description', 'Free cancellation until'))))::text, true);

select pg_temp.stay('Quinta night 1', 'Douro Valley', 'Portugal', '2030-05-04', 1, 'planned', current_setting('test.tour')::uuid);
select pg_temp.stay('Quinta night 2', 'Douro Valley', 'Portugal', '2030-05-05', 1, 'planned', current_setting('test.tour')::uuid);
select pg_temp.stay('Porto flat', 'Porto', 'Portugal', '2030-05-06', 2);
-- An idea that must NOT create a place or cover a night:
select pg_temp.stay('Maybe hotel in Coimbra', 'Coimbra', 'Portugal', '2030-05-08', 1, 'idea');
select pg_temp.stay('Hotel Bairro Alto', '  lisbon ', 'Portugal', '2030-05-09', 3);

-- Places in trip order: Lisbon, Douro Valley, Porto, Lisbon (run 2).
select pg_temp.eq(
  (select string_agg(name || '#' || run_index || ':' || first_day || '..' || last_day || '/' || night_count, ' | ' order by sort_order)
     from public.places where trip_id = current_setting('test.trip')::uuid),
  'Lisbon#1:2030-05-01..2030-05-03/3 | Douro Valley#1:2030-05-04..2030-05-05/2 | Porto#1:2030-05-06..2030-05-08/2 | lisbon#2:2030-05-09..2030-05-12/3',
  'derived places, dates and night counts');

-- The missing night (May 8) belongs to Porto (previous place) and is flagged.
select pg_temp.eq(
  (select string_agg(d.date::text || '=' || coalesce(d.night_covered::text, 'last'), ',' order by d.date)
     from public.trip_days d where d.trip_id = current_setting('test.trip')::uuid
      and d.date in ('2030-05-07', '2030-05-08', '2030-05-12')),
  '2030-05-07=true,2030-05-08=false,2030-05-12=last', 'night coverage incl. missing and last day');
select pg_temp.eq((select missing_nights::text from public.trip_summaries where trip_id = current_setting('test.trip')::uuid),
  '1', 'one missing night');

-- Guides: one per distinct place name (both Lisbon runs share one).
select pg_temp.eq((select string_agg(place_key, ',' order by place_key) from public.place_guides
                    where trip_id = current_setting('test.trip')::uuid),
  'douro valley,lisbon,porto', 'guide placeholders by place name');

-- Transport: departure in an explicit offset zone lands on its local date.
select public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'Train to Porto', 'type', 'Getting around',
  'stage', 'planned', 'booking_status', 'to_book',
  'transport', jsonb_build_object('transport_mode', 'train', 'origin', 'Pinhão', 'destination', 'Porto São Bento',
     'departure_at', '2030-05-05T23:30:00Z', 'departure_time_zone', '+01:00',
     'arrival_at', '2030-05-06T01:00:00Z', 'arrival_time_zone', '+01:00')));
select pg_temp.eq(
  (select d.date::text || '/' || p.name from public.entries e
     join public.trip_days d on d.id = e.day_id join public.places p on p.id = e.place_id
    where e.title = 'Train to Porto'),
  '2030-05-06/Porto', 'transport day from local departure date (+01:00) and its place');

-- Timed entry: day and place from local start time.
select public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'Dinner at Cervejaria', 'type', 'Restaurants',
  'stage', 'planned', 'booking_status', 'to_book',
  'start_at', '2030-05-02T19:30:00+01:00', 'start_time_zone', 'Europe/Lisbon'));
select pg_temp.eq(
  (select d.date::text || '/' || p.name from public.entries e
     join public.trip_days d on d.id = e.day_id join public.places p on p.id = e.place_id
    where e.title = 'Dinner at Cervejaria'),
  '2030-05-02/Lisbon', 'timed entry gets day and place');

-- Card summary: planned + to book only (ideas and booked entries excluded).
select pg_temp.eq((select to_book_count::text from public.trip_summaries where trip_id = current_setting('test.trip')::uuid),
  '5', 'to-book count: 2 hotels + Porto flat + train + dinner');

-- Archiving the tour archives its nights and removes the Douro Valley place; restore brings it back.
select public.set_entry_archived(current_setting('test.tour')::uuid, true);
select pg_temp.eq(
  (select string_agg(name, ',' order by sort_order) from public.places where trip_id = current_setting('test.trip')::uuid),
  'Lisbon,Porto,lisbon', 'archived tour nights no longer form a place');
select pg_temp.eq((select missing_nights::text from public.trip_summaries where trip_id = current_setting('test.trip')::uuid),
  '3', 'tour nights now missing');
select public.set_entry_archived(current_setting('test.tour')::uuid, false);
select pg_temp.eq(
  (select string_agg(name, ',' order by sort_order) from public.places where trip_id = current_setting('test.trip')::uuid),
  'Lisbon,Douro Valley,Porto,lisbon', 'restore brings the tour place back');
select pg_temp.eq(
  (select count(*)::text from public.entry_bookings b join public.entries e on e.id = b.entry_id
    where e.id = current_setting('test.tour')::uuid and b.confirmation_number = 'TEST-123'),
  '1', 'booking kept through archive/restore');

-- Changing type keeps the booking (stage and booking independent).
select public.save_entry(jsonb_build_object(
  'id', current_setting('test.tour'), 'trip_id', current_setting('test.trip'),
  'title', 'Douro wine tour', 'type', 'Activities', 'stage', 'shortlisted', 'booking_status', 'booked',
  'start_at', '2030-05-04 09:00+01', 'start_time_zone', 'Europe/Lisbon',
  'end_at', '2030-05-06 17:00+01', 'end_time_zone', 'Europe/Lisbon'));
select pg_temp.eq(
  (select e.type || '/' || e.stage || '/' || e.booking_status || '/' || b.confirmation_number || '/' ||
          (select count(*) from public.payments where entry_id = e.id) || '/' ||
          (select count(*) from public.cancellation_deadlines where entry_id = e.id)
     from public.entries e join public.entry_bookings b on b.entry_id = e.id
    where e.id = current_setting('test.tour')::uuid),
  'Activities/shortlisted/booked/TEST-123/1/1', 'type change keeps booking, payments and deadlines');

-- Shrinking the trip removes days; entries on removed days lose their day.
select public.save_trip(jsonb_build_object(
  'id', current_setting('test.trip'), 'name', 'Test trip: Portugal and Spain',
  'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-07',
  'home_time_zone', 'America/Toronto', 'home_currency', 'CAD'));
select pg_temp.eq((select count(*)::text from public.trip_days where trip_id = current_setting('test.trip')::uuid),
  '7', 'days follow new dates');
select pg_temp.eq(
  (select coalesce(day_id::text, 'none') from public.entries where title = 'Hotel Bairro Alto'),
  'none', 'stay outside the trip has no day');

-- Approximate-timing trip: no days, no places.
select set_config('test.trip2', public.save_trip(jsonb_build_object(
  'name', 'Someday Japan', 'approximate_timing', jsonb_build_object('mode', 'season', 'season', 'Spring', 'year', 2031),
  'home_time_zone', 'America/Toronto', 'home_currency', 'CAD'))::text, true);
select pg_temp.eq((select count(*)::text from public.trip_days where trip_id = current_setting('test.trip2')::uuid),
  '0', 'approximate trip has no days');

-- Delete only works for archived entries.
select pg_temp.expect_error(
  format('select public.delete_entry(%L)', (select id from public.entries where title = 'Porto flat')),
  'cannot delete an active entry');

reset role;

-- B cannot write into A's trip through the save functions.
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.expect_error(
  format($q$select public.save_entry(jsonb_build_object('trip_id', %L, 'title', 'x', 'type', 'Sites',
           'stage', 'idea', 'booking_status', 'not_needed'))$q$, current_setting('test.trip')),
  'B cannot add entries to A trip');
select pg_temp.expect_error(
  format($q$select public.recalculate_trip_structure(%L)$q$, current_setting('test.trip')),
  'B cannot recalculate A trip');
select pg_temp.eq((select count(*)::text from public.trip_summaries), '0', 'B sees no summaries');
reset role;

-- Anonymous visitors cannot call the save functions or read summaries.
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.expect_error(
  $q$select public.save_trip('{"name":"x","home_time_zone":"UTC","home_currency":"CAD"}')$q$,
  'anon cannot save trips');
select pg_temp.expect_error($q$select count(*) from public.trip_summaries$q$, 'anon cannot read summaries');
reset role;

select 'ALL STRUCTURE TESTS PASSED' as result;

rollback;
