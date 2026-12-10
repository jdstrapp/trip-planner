-- Place travel mode tests. Runs in one transaction and ROLLS BACK. Made-up data only.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values ('eeeeeeee-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'mode-test@example.invalid', now(), now());

select set_config('request.jwt.claims',
  '{"sub":"eeeeeeee-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;

select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Mode test', 'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-03',
  'home_time_zone', 'America/Toronto', 'home_currency', 'CAD'))::text, true);

insert into public.place_guides (trip_id, place_key, travel_mode)
values (current_setting('test.trip')::uuid, 'hanoi', 'ride');

do $$
begin
  if (select travel_mode from public.place_guides where place_key = 'hanoi') <> 'ride' then
    raise exception 'FAIL: travel mode not stored';
  end if;
  begin
    update public.place_guides set travel_mode = 'boat' where place_key = 'hanoi';
    raise exception 'FAIL: an unknown travel mode was accepted';
  exception when check_violation then null;
  end;
end $$;

select 'travel mode tests passed' as result;
rollback;
