-- Stay planned times (the entry's start, change O) and breakfast-included tests. Runs in one transaction and ROLLS BACK.
-- Made-up data only. Any failed expectation raises an exception starting with FAIL.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values ('dddddddd-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'breakfast-test@example.invalid', now(), now());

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
  '{"sub":"dddddddd-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;

select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Breakfast test', 'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-06',
  'home_time_zone', 'America/Toronto', 'home_currency', 'CAD'))::text, true);

-- Saves the test hotel: check-in May 1, `nights` nights, breakfast on or off.
create function pg_temp.hotel(nights int, breakfast boolean, stage text default 'planned', entry_id uuid default null)
returns uuid language sql as $$
  select public.save_entry(jsonb_build_object(
    'id', entry_id, 'trip_id', current_setting('test.trip'), 'title', 'Hotel Lisboa', 'type', 'Stay',
    'stage', stage, 'booking_status', 'booked', 'address', 'Rua Augusta 1',
    'breakfast_time_zone', 'Europe/Lisbon',
    -- Planned arrival 13:30 Lisbon on the check-in day: the entry's own start (change O).
    'start_at', '2030-05-01T12:30:00Z', 'start_time_zone', 'Europe/Lisbon',
    'stay', jsonb_build_object('check_in_day', '2030-05-01', 'nights', nights, 'place_name', 'Lisbon',
                               'breakfast_included', breakfast)));
$$;
grant execute on function pg_temp.hotel(int, boolean, text, uuid) to authenticated;
create function pg_temp.active() returns text language sql as $$
  select coalesce(string_agg(custom_metadata ->> 'breakfast_morning', ',' order by custom_metadata ->> 'breakfast_morning'), '')
    from public.entries where breakfast_of is not null and archived_at is null;
$$;
grant execute on function pg_temp.active() to authenticated;

-- Planned arrival is stored; no breakfast without the tick.
select set_config('test.h', pg_temp.hotel(2, false)::text, true);
select pg_temp.eq((select to_char(start_at at time zone start_time_zone, 'YYYY-MM-DD HH24:MI') from public.entries where id = current_setting('test.h')::uuid),
  '2030-05-01 13:30', 'planned arrival stored as the entry start');
select pg_temp.eq((select td.date::text from public.entries en join public.trip_days td on td.id = en.day_id
                    where en.id = current_setting('test.h')::uuid), '2030-05-01', 'stay still sits on its check-in day');
select pg_temp.eq(pg_temp.active(), '', 'no breakfast while not included');

-- Tick: one breakfast per morning (May 2 and 3), 07:00 Lisbon, 45 min, Restaurants, Planned, no booking.
select pg_temp.hotel(2, true, 'planned', current_setting('test.h')::uuid);
select pg_temp.eq(pg_temp.active(), '2030-05-02,2030-05-03', 'a breakfast on each morning');
select pg_temp.eq((select to_char(start_at at time zone 'Europe/Lisbon', 'YYYY-MM-DD HH24:MI') || ' ' || start_time_zone
                     || ' ' || extract(epoch from end_at - start_at)::int / 60 || ' ' || type || ' ' || stage || ' ' || booking_status
                     || ' ' || title || ' ' || address
                     from public.entries where custom_metadata ->> 'breakfast_morning' = '2030-05-02'),
  '2030-05-02 07:00 Europe/Lisbon 45 Restaurants planned not_needed Breakfast at Hotel Lisboa Rua Augusta 1', 'breakfast details');
select pg_temp.eq((select td.date::text from public.entries en join public.trip_days td on td.id = en.day_id
                    where en.custom_metadata ->> 'breakfast_morning' = '2030-05-03'),
  '2030-05-03', 'breakfast sits on its trip day');

-- Owner moves a breakfast; saving the stay again keeps it.
update public.entries set start_at = start_at + interval '1 hour', end_at = end_at + interval '1 hour'
 where custom_metadata ->> 'breakfast_morning' = '2030-05-02';
select pg_temp.hotel(2, true, 'planned', current_setting('test.h')::uuid);
select pg_temp.eq((select to_char(start_at at time zone 'Europe/Lisbon', 'HH24:MI') from public.entries
                    where custom_metadata ->> 'breakfast_morning' = '2030-05-02'), '08:00', 'moved breakfast keeps its time');
select pg_temp.eq((select count(*)::text from public.entries where breakfast_of is not null), '2', 'no duplicates');

-- Longer stay adds a morning; shorter archives one.
select pg_temp.hotel(3, true, 'planned', current_setting('test.h')::uuid);
select pg_temp.eq(pg_temp.active(), '2030-05-02,2030-05-03,2030-05-04', 'extra night adds a breakfast');
select pg_temp.hotel(1, true, 'planned', current_setting('test.h')::uuid);
select pg_temp.eq(pg_temp.active(), '2030-05-02', 'fewer nights archive breakfasts');

-- Untick archives; tick again restores (no new rows).
select pg_temp.hotel(2, false, 'planned', current_setting('test.h')::uuid);
select pg_temp.eq(pg_temp.active(), '', 'untick archives breakfasts');
select pg_temp.hotel(2, true, 'planned', current_setting('test.h')::uuid);
select pg_temp.eq(pg_temp.active(), '2030-05-02,2030-05-03', 'tick again restores');
select pg_temp.eq((select count(*)::text from public.entries where breakfast_of is not null), '3', 'restored, not recreated');

-- Archiving the stay archives its breakfasts; restoring brings back only those.
select public.set_entry_archived(current_setting('test.h')::uuid, true);
select pg_temp.eq(pg_temp.active(), '', 'archived stay archives breakfasts');
select public.set_entry_archived(current_setting('test.h')::uuid, false);
select pg_temp.eq(pg_temp.active(), '2030-05-02,2030-05-03', 'restored stay restores its breakfasts');

-- An Idea stay has no breakfasts.
select pg_temp.hotel(2, true, 'idea', current_setting('test.h')::uuid);
select pg_temp.eq(pg_temp.active(), '', 'idea stay has no breakfasts');

-- Keys left out keep their values (older clients, connector).
select public.save_entry(jsonb_build_object(
  'id', current_setting('test.h'), 'trip_id', current_setting('test.trip'), 'title', 'Hotel Lisboa', 'type', 'Stay',
  'stage', 'planned', 'booking_status', 'booked',
  'stay', jsonb_build_object('check_in_day', '2030-05-01', 'nights', 2, 'place_name', 'Lisbon')));
select pg_temp.eq((select breakfast_included::text from public.entry_stays
                    where entry_id = current_setting('test.h')::uuid), 'true', 'absent keys keep values');
select pg_temp.eq(pg_temp.active(), '2030-05-02,2030-05-03', 'back to planned restores breakfasts');

-- Breakfast time preference.
update public.profiles set ui_preferences = ui_preferences || '{"breakfast_time":"06:30"}' where id = 'dddddddd-0000-4000-8000-000000000004';
select pg_temp.hotel(4, true, 'planned', current_setting('test.h')::uuid);
select pg_temp.eq((select to_char(start_at at time zone 'Europe/Lisbon', 'HH24:MI') from public.entries
                    where custom_metadata ->> 'breakfast_morning' = '2030-05-05'), '06:30', 'breakfast time preference (new morning)');

select 'breakfast_test: all checks passed' as result;

rollback;
