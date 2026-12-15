-- V1.3 Budget and currency, part B (owner OK Dec 14, 2026). The home currency is now one
-- preference for all trips (profiles.home_currency, part A); the app and the server functions no
-- longer read the trip's own column, so it goes. Every trip held CAD.

-- save_trip: as before (20261209010000), without home_currency.
create or replace function public.save_trip(p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
begin
  if v_id is null then
    insert into public.trips (name, exact_start_date, exact_end_date, approximate_timing,
                              interests, home_time_zone, default_time_format)
    values (p ->> 'name',
            nullif(p ->> 'exact_start_date', '')::date,
            nullif(p ->> 'exact_end_date', '')::date,
            case when jsonb_typeof(p -> 'approximate_timing') = 'object' then p -> 'approximate_timing' end,
            coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'interests', '[]'::jsonb))), '{}'),
            p ->> 'home_time_zone',
            coalesce(nullif(p ->> 'default_time_format', ''), '24h')::public.time_format)
    returning id into v_id;
  else
    update public.trips
       set name = p ->> 'name',
           exact_start_date = nullif(p ->> 'exact_start_date', '')::date,
           exact_end_date = nullif(p ->> 'exact_end_date', '')::date,
           approximate_timing = case when jsonb_typeof(p -> 'approximate_timing') = 'object'
                                     then p -> 'approximate_timing' end,
           interests = coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'interests', '[]'::jsonb))), '{}'),
           home_time_zone = p ->> 'home_time_zone',
           default_time_format = coalesce(nullif(p ->> 'default_time_format', ''), '24h')::public.time_format
     where id = v_id;
    if not found then
      raise exception 'Trip not found' using errcode = 'P0002';
    end if;
  end if;
  perform public.recalculate_trip_structure(v_id);
  return v_id;
end;
$$;

alter table public.trips drop column home_currency;
