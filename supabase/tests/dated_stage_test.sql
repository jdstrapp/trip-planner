-- A date makes an entry Planned (doc 16 B). Runs in one transaction and ROLLS BACK.
-- Made-up data only. Any failed expectation raises an exception starting with FAIL.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values ('cccccccc-0000-4000-8000-000000000017', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'dated-test@example.invalid', now(), now());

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
  '{"sub":"cccccccc-0000-4000-8000-000000000017","role":"authenticated"}', true);
set local role authenticated;

select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Dated test', 'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-05',
  'home_time_zone', 'Europe/Lisbon'))::text, true);

create function pg_temp.stage_of(t text) returns text language sql as $$
  select stage::text from public.entries where title = t;
$$;
grant execute on function pg_temp.stage_of(text) to authenticated;

-- Saved as Shortlisted with a time: Planned.
select public.save_entry(jsonb_build_object('trip_id', current_setting('test.trip'), 'title', 'Lunch',
  'type', 'Restaurants', 'stage', 'shortlisted', 'booking_status', 'not_needed',
  'start_at', '2030-05-02T12:00:00Z', 'start_time_zone', 'Europe/Lisbon'));
select pg_temp.eq(pg_temp.stage_of('Lunch'), 'planned', 'new shortlisted entry with a time becomes planned');

-- An Idea with no date stays an Idea; given a time later, it becomes Planned.
select set_config('test.e', public.save_entry(jsonb_build_object('trip_id', current_setting('test.trip'),
  'title', 'Museum', 'type', 'Sites', 'stage', 'idea', 'booking_status', 'not_needed'))::text, true);
select pg_temp.eq(pg_temp.stage_of('Museum'), 'idea', 'idea without a date stays idea');
update public.entries set start_at = '2030-05-03T10:00:00Z', start_time_zone = 'Europe/Lisbon' where id = current_setting('test.e')::uuid;
select pg_temp.eq(pg_temp.stage_of('Museum'), 'planned', 'idea given a time becomes planned');

-- The owner unstars a dated entry on purpose: it stays an Idea (date kept).
update public.entries set stage = 'idea' where id = current_setting('test.e')::uuid;
select pg_temp.eq(pg_temp.stage_of('Museum'), 'idea', 'unstarred dated entry stays idea');
update public.entries set start_at = '2030-05-04T10:00:00Z' where id = current_setting('test.e')::uuid;
select pg_temp.eq(pg_temp.stage_of('Museum'), 'idea', 'moving an unstarred entry to another date keeps it an idea');

-- A hotel option with dates keeps its stage.
select public.save_entry(jsonb_build_object('trip_id', current_setting('test.trip'), 'title', 'Option hotel',
  'type', 'Stay', 'stage', 'shortlisted', 'booking_status', 'to_book',
  'stay', jsonb_build_object('check_in_day', '2030-05-01', 'nights', 2, 'place_name', 'Lisbon')));
select pg_temp.eq(pg_temp.stage_of('Option hotel'), 'shortlisted', 'dated hotel option stays shortlisted');

select 'dated_stage_test: all checks passed' as result;

rollback;
