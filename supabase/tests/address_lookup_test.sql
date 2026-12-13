-- Two addresses (change G) tests. Runs in one transaction and ROLLS BACK. Made-up data only.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values ('eeeeeeee-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'address-test@example.invalid', now(), now());

select set_config('request.jwt.claims',
  '{"sub":"eeeeeeee-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;

select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Address test', 'exact_start_date', '2030-05-01', 'exact_end_date', '2030-05-03',
  'home_time_zone', 'America/Toronto', 'home_currency', 'CAD'))::text, true);

-- The app saves an entry with its lookup and pin.
select set_config('test.entry', public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'Lunch', 'type', 'Restaurants',
  'booking_status', 'not_needed', 'address', '46A Dinh Cong Trang, Tan Dinh',
  'address_lookup', jsonb_build_object('google', '46A Đinh Công Tráng, Tân Định', 'flag', null, 'at', '2030-01-01T00:00:00Z'),
  'pin_status', 'verified', 'latitude', 10.79, 'longitude', 106.69))::text, true);

do $$
declare e public.entries;
begin
  select * into e from public.entries where id = current_setting('test.entry')::uuid;
  if e.address_lookup ->> 'google' <> '46A Đinh Công Tráng, Tân Định' or e.pin_status <> 'verified' then
    raise exception 'FAIL: lookup not stored on insert';
  end if;

  -- An update without address_lookup keeps it while the address is unchanged.
  perform public.save_entry(jsonb_build_object('id', e.id, 'trip_id', e.trip_id, 'title', 'Lunch out',
    'type', 'Restaurants', 'booking_status', 'not_needed', 'address', e.address,
    'pin_status', 'verified', 'latitude', 10.79, 'longitude', 106.69));
  select * into e from public.entries where id = e.id;
  if e.address_lookup is null or e.pin_status <> 'verified' then
    raise exception 'FAIL: lookup lost on an unrelated change';
  end if;

  -- A new address without a new lookup (as from the connector) clears the lookup and the pin.
  perform public.save_entry(jsonb_build_object('id', e.id, 'trip_id', e.trip_id, 'title', 'Lunch out',
    'type', 'Restaurants', 'booking_status', 'not_needed', 'address', '1 Other Street',
    'pin_status', 'verified', 'latitude', 10.79, 'longitude', 106.69));
  select * into e from public.entries where id = e.id;
  if e.address_lookup is not null or e.pin_status <> 'missing' or e.latitude is not null then
    raise exception 'FAIL: stale lookup kept after the address changed';
  end if;

  -- A new address with its own lookup keeps that lookup.
  perform public.save_entry(jsonb_build_object('id', e.id, 'trip_id', e.trip_id, 'title', 'Lunch out',
    'type', 'Restaurants', 'booking_status', 'not_needed', 'address', '2 Other Street',
    'address_lookup', jsonb_build_object('google', null, 'flag', 'not_found', 'at', '2030-01-02T00:00:00Z'),
    'pin_status', 'missing'));
  select * into e from public.entries where id = e.id;
  if e.address_lookup ->> 'flag' <> 'not_found' then
    raise exception 'FAIL: new lookup not kept';
  end if;

  -- Unknown flags are refused.
  begin
    update public.entries set address_lookup = '{"google": null, "flag": "maybe", "at": "x"}' where id = e.id;
    raise exception 'FAIL: an unknown flag was accepted';
  exception when check_violation then null;
  end;
end $$;

select 'address lookup tests passed' as result;
rollback;
