-- Place Guide text tests (change L). Runs in one transaction and ROLLS BACK. Made-up data only.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values ('eeeeeeee-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'guide-test@example.invalid', now(), now());

select set_config('request.jwt.claims',
  '{"sub":"eeeeeeee-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;

select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Guide test', 'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-03',
  'home_time_zone', 'America/Toronto', 'home_currency', 'CAD'))::text, true);

insert into public.place_guides (trip_id, place_key, ride_apps, language, sources, ai_fields)
values (current_setting('test.trip')::uuid, 'hanoi', E'Grab\nBe', E'Vietnamese\nXin chào = Hello',
        '{"ride_apps": "grab.com"}', '{"ride_apps": "2030-01-01T00:00:00Z"}');

do $$
begin
  if (select ride_apps from public.place_guides where place_key = 'hanoi') <> E'Grab\nBe' then
    raise exception 'FAIL: ride apps text not stored';
  end if;
  if (select sources->>'ride_apps' from public.place_guides where place_key = 'hanoi') <> 'grab.com' then
    raise exception 'FAIL: source not stored';
  end if;
  begin
    update public.place_guides set sources = '["gov.uk"]' where place_key = 'hanoi';
    raise exception 'FAIL: sources that are not an object were accepted';
  exception when check_violation then null;
  end;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'place_guides'
             and column_name in ('phrases', 'airport_arrival', 'airport_departure', 'official_links')) then
    raise exception 'FAIL: a removed guide field is still there';
  end if;
end $$;

select 'guide text tests passed' as result;
rollback;
