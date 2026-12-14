-- Publishing tests (Phase 6, FR-11, FR-12). Runs in one transaction and ROLLS BACK. Made-up data only.
-- Checks: only a published trip is readable anonymously, and only allowlisted fields; anon can
-- call nothing else; unpublishing stops access at once; another user can neither publish nor
-- export the owner's trip.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('eeeeeeee-0000-4000-8000-000000000007', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'publish-owner@example.invalid', now(), now()),
  ('eeeeeeee-0000-4000-8000-000000000008', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'publish-other@example.invalid', now(), now());

create function pg_temp.fail_unless(ok boolean, what text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAIL: %', what; end if;
end $$;
grant execute on function pg_temp.fail_unless(boolean, text) to anon, authenticated;

create function pg_temp.denied(q text, what text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'FAIL: % (was allowed)', what;
exception when insufficient_privilege or no_data_found or raise_exception then
  if sqlerrm like 'FAIL:%' then raise; end if;
end $$;
grant execute on function pg_temp.denied(text, text) to anon, authenticated;

-- ------------------------------------------------------------------ owner sets up a trip
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;

select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Été à Lisbon!', 'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-03',
  'home_time_zone', 'America/Toronto', 'home_currency', 'CAD'))::text, true);

select public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'Hotel Alfama', 'type', 'Stay',
  'stage', 'planned', 'booking_status', 'booked', 'notes', 'SECRET-NOTE', 'email', 'secret@example.invalid',
  'reserve_url', 'https://example.invalid/manage?token=SECRET', 'source', 'SECRET-SOURCE',
  'address', 'Rua 1, Lisbon', 'phone', '+351 000', 'website', 'https://hotel.example.invalid',
  'custom_metadata', jsonb_build_object('overlap_ok', jsonb_build_array('x'), 'opening_hours', jsonb_build_object('periods', null)),
  'booking', jsonb_build_object('confirmation_number', 'SECRET-CONF', 'total', 480, 'currency', 'EUR'),
  'payments', jsonb_build_array(jsonb_build_object('label', 'SECRET-PAY', 'amount', 100, 'currency', 'EUR',
                                                   'due_at', '2030-03-01T00:00:00Z', 'due_time_zone', 'UTC')),
  'deadlines', jsonb_build_array(jsonb_build_object('deadline_at', '2030-04-20T23:59:00+01:00',
                                                    'deadline_time_zone', 'Europe/Lisbon', 'description', 'SECRET-DEADLINE')),
  'stay', jsonb_build_object('check_in_day', '2030-05-01', 'nights', 2, 'place_name', 'Lisbon', 'country', 'Portugal')));

select public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'Tram ride', 'type', 'Do and see',
  'stage', 'idea', 'booking_status', 'to_book'));

select public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'Flight home', 'type', 'Getting around',
  'stage', 'planned', 'booking_status', 'booked',
  'transport', jsonb_build_object('transport_mode', 'flight', 'origin', 'LIS', 'destination', 'YYZ',
    'departure_at', '2030-05-03T10:00:00Z', 'departure_time_zone', 'Europe/Lisbon',
    'arrival_at', '2030-05-03T18:00:00Z', 'arrival_time_zone', 'America/Toronto',
    'provider_number', 'SECRET-FLIGHTNO', 'seats', 'SECRET-SEAT')));

select set_config('test.gone', public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'ARCHIVED-ONE', 'type', 'Do and see',
  'stage', 'idea', 'booking_status', 'not_needed'))::text, true);
select public.set_entry_archived(current_setting('test.gone')::uuid, true);

insert into public.place_guides (trip_id, place_key, language, sources, ai_fields)
values (current_setting('test.trip')::uuid, 'lisbon', 'Obrigado = thank you',
        '{"language": "SECRET-GUIDE-SOURCE"}', '{"language": "2030-01-01T00:00:00Z"}')
on conflict (trip_id, place_key) do update set language = excluded.language, sources = excluded.sources, ai_fields = excluded.ai_fields;

-- Not published: the public preview still works for the owner; the slug is unset.
select pg_temp.fail_unless(public.public_trip_export(current_setting('test.trip')::uuid)->>'format' = 'trip-planner.public', 'owner can preview the public version');
select pg_temp.fail_unless((public.export_trip(current_setting('test.trip')::uuid)->'entries') @> '[{"notes":"SECRET-NOTE"}]', 'private export keeps notes');
select pg_temp.fail_unless(jsonb_array_length(public.export_trip(current_setting('test.trip')::uuid)->'entries') = 4, 'private export keeps archived entries');
select pg_temp.fail_unless((public.export_trip(current_setting('test.trip')::uuid)::text) not like '%eeeeeeee-0000-4000-8000-000000000007%', 'private export leaves out the owner id');

select set_config('test.slug', public.publish_trip(current_setting('test.trip')::uuid), true);
select pg_temp.fail_unless(current_setting('test.slug') ~ '^ete-lisbon-[0-9a-f]{10}$' or current_setting('test.slug') ~ '^t-lisbon-[0-9a-f]{10}$' or current_setting('test.slug') ~ '^[a-z0-9-]+-[0-9a-f]{10}$', 'slug is name plus code: ' || current_setting('test.slug'));

-- ------------------------------------------------------------------ another user
reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-000000000008","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.denied(format('select public.unpublish_trip(%L)', current_setting('test.trip')), 'another user cannot unpublish');
select pg_temp.denied(format('select public.publish_trip(%L)', current_setting('test.trip')), 'another user cannot publish');
select pg_temp.denied(format('select public.public_trip_export(%L)', current_setting('test.trip')), 'another user cannot export the public version');
select pg_temp.fail_unless(public.export_trip(current_setting('test.trip')::uuid) is null, 'another user gets nothing from the private export');

-- ------------------------------------------------------------------ anonymous visitor
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select set_config('test.pub', public.get_public_trip(current_setting('test.slug'))::text, true);
select pg_temp.fail_unless(current_setting('test.pub')::jsonb->'trip'->>'name' = 'Été à Lisbon!', 'visitor reads the published trip');
select pg_temp.fail_unless(jsonb_array_length(current_setting('test.pub')::jsonb->'entries') = 3, 'visitor sees the 3 entries that are not archived (ideas included)');
select pg_temp.fail_unless(current_setting('test.pub') not like '%SECRET%', 'no private value reaches the visitor: ' || current_setting('test.pub'));
select pg_temp.fail_unless(current_setting('test.pub') not like '%ARCHIVED-ONE%', 'archived entries stay private');
select pg_temp.fail_unless(current_setting('test.pub') not like '%eeeeeeee-0000-4000-8000-000000000007%', 'owner id stays private');
select pg_temp.fail_unless(current_setting('test.pub') not like '%overlap_ok%', 'only allowlisted details');
select pg_temp.fail_unless(current_setting('test.pub') not like '%to_book%', 'to book is not shown');
select pg_temp.fail_unless(current_setting('test.pub') not like '%ai_fields%', 'review markers stay private');
select pg_temp.fail_unless((current_setting('test.pub')::jsonb->'entries') @> '[{"title":"Hotel Alfama","phone":"+351 000","booking_status":"booked"}]', 'place facts are shown');
select pg_temp.fail_unless((current_setting('test.pub')::jsonb->'guides') @> '[{"language":"Obrigado = thank you"}]', 'guide text is shown');
select pg_temp.fail_unless(public.get_public_trip('no-such-trip-0000000000') is null, 'unknown address gives nothing');

select pg_temp.denied(format('select public.publish_trip(%L)', current_setting('test.trip')), 'anon cannot publish');
select pg_temp.denied(format('select public.unpublish_trip(%L)', current_setting('test.trip')), 'anon cannot unpublish');
select pg_temp.denied(format('select public.export_trip(%L)', current_setting('test.trip')), 'anon cannot export');
select pg_temp.denied(format('select public.public_trip_export(%L)', current_setting('test.trip')), 'anon cannot call the owner preview');
select pg_temp.denied(format('select public.public_trip_json(%L)', current_setting('test.trip')), 'anon cannot call the inner function');
select pg_temp.denied('select count(*) from public.trips', 'anon still cannot read trips');

-- ------------------------------------------------------------------ owner unpublishes
reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.denied(format('select public.public_trip_json(%L)', current_setting('test.trip')), 'owner cannot call the inner function directly');
select public.unpublish_trip(current_setting('test.trip')::uuid);
select set_config('test.slug2', public.publish_trip(current_setting('test.trip')::uuid), true);
select pg_temp.fail_unless(current_setting('test.slug2') <> current_setting('test.slug'), 'publishing again gives a new address');
select public.unpublish_trip(current_setting('test.trip')::uuid);

reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.fail_unless(public.get_public_trip(current_setting('test.slug')) is null, 'old address dead after unpublishing');
select pg_temp.fail_unless(public.get_public_trip(current_setting('test.slug2')) is null, 'unpublishing stops access at once');

reset role;
select 'publishing tests passed' as result;
rollback;
