-- Phase 6: publishing (FR-11) and export (FR-12).
--
-- * publish_trip / unpublish_trip: the owner's switch. Each publish gets a new address
--   (trip name + random code), and unpublishing clears it, so old links stop working at once.
-- * public_trip_json: the ONLY place that decides what a visitor can read. Every field is listed
--   by name (an allowlist); nothing private is selected: notes, sources, booking records,
--   payments, cancellation deadlines, booking links, e-mail, seats, flight numbers, Claude's
--   review markers and the owner are left out. Archived entries are never included.
-- * get_public_trip(slug): what an anonymous visitor calls. Returns null unless the trip is
--   published (and not archived). anon still has no table privileges at all.
-- * public_trip_export(trip): the owner downloads exactly what visitors see (published or not).
-- * export_trip(trip): the owner's full private export; runs with the owner's own rights (RLS).

create function public.public_trip_json(p_trip uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'format', 'trip-planner.public',
    'version', 1,
    'trip', jsonb_build_object(
      'name', t.name,
      'exact_start_date', t.exact_start_date,
      'exact_end_date', t.exact_end_date,
      'home_time_zone', t.home_time_zone,
      'default_time_format', t.default_time_format,
      'published_at', t.published_at),
    'places', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'place_key', p.place_key, 'run_index', p.run_index, 'name', p.name,
        'country', p.country, 'first_day', p.first_day, 'last_day', p.last_day,
        'night_count', p.night_count, 'sort_order', p.sort_order) order by p.sort_order)
      from public.places p where p.trip_id = t.id), '[]'::jsonb),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'date', d.date, 'place_id', d.place_id, 'night_covered', d.night_covered) order by d.date)
      from public.trip_days d where d.trip_id = t.id), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', e.title, 'description', e.description, 'type', e.type,
        'stage', e.stage,
        -- Only "Booked" is shown; "to book" is the owner's to-do.
        'booking_status', case when e.booking_status = 'booked' then 'booked' else 'not_needed' end,
        'place_id', e.place_id, 'day_id', e.day_id,
        'start_at', e.start_at, 'end_at', e.end_at,
        'start_time_zone', e.start_time_zone, 'end_time_zone', e.end_time_zone,
        'address', e.address,
        'google_address', e.address_lookup->>'google',
        'google_place_id', e.address_lookup->>'place_id',
        'local_address', e.local_address, 'local_name', e.local_name,
        'phone', e.phone, 'website', e.website,
        'pin_status', e.pin_status, 'latitude', e.latitude, 'longitude', e.longitude,
        'parent_entry_id', e.parent_entry_id, 'breakfast_of', e.breakfast_of,
        'details', jsonb_strip_nulls(jsonb_build_object(
          'opening_hours', e.custom_metadata->'opening_hours',
          'meeting_point', e.custom_metadata->'meeting_point',
          'leg_mode', e.custom_metadata->'leg_mode',
          'breakfast_morning', e.custom_metadata->'breakfast_morning')),
        'stay', (select jsonb_build_object(
            'check_in_day', s.check_in_day, 'check_in_time', s.check_in_time, 'nights', s.nights,
            'check_out_day', s.check_out_day, 'check_out_time', s.check_out_time,
            'accommodation_name', s.accommodation_name, 'place_name', s.place_name,
            'country', s.country, 'breakfast_included', s.breakfast_included)
          from public.entry_stays s where s.entry_id = e.id),
        'transport', (select jsonb_build_object(
            'transport_mode', x.transport_mode, 'origin', x.origin, 'destination', x.destination,
            'departure_at', x.departure_at, 'departure_time_zone', x.departure_time_zone,
            'arrival_at', x.arrival_at, 'arrival_time_zone', x.arrival_time_zone)
          from public.entry_transports x where x.entry_id = e.id)
        ) order by e.created_at)
      from public.entries e where e.trip_id = t.id and e.archived_at is null), '[]'::jsonb),
    'guides', coalesce((
      select jsonb_agg(jsonb_build_object(
        'place_key', g.place_key,
        'visa_border_rules', g.visa_border_rules, 'weather_clothing', g.weather_clothing,
        'currency_exchange', g.currency_exchange, 'language', g.language,
        'ride_apps', g.ride_apps, 'health_advisories', g.health_advisories, 'scams', g.scams,
        'currency_code', g.currency_code, 'time_zone', g.time_zone, 'travel_mode', g.travel_mode))
      from public.place_guides g where g.trip_id = t.id), '[]'::jsonb))
  from public.trips t
  where t.id = p_trip;
$$;

-- The anonymous read: a published, unarchived trip only; null otherwise (no hint whether it exists).
create function public.get_public_trip(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.public_trip_json(t.id)
  from public.trips t
  where t.public_slug = p_slug
    and t.published_at is not null
    and t.archived_at is null;
$$;

-- What visitors see, for the owner to download (works before publishing too).
create function public.public_trip_export(p_trip uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.trips where id = p_trip and owner_id = auth.uid()) then
    raise exception 'Trip not found' using errcode = 'P0002';
  end if;
  return public.public_trip_json(p_trip);
end;
$$;

-- Publishes the trip under a new address: the name in plain letters plus a random code.
create function public.publish_trip(p_trip uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_name text;
  v_slug text;
begin
  select name into v_name from public.trips where id = p_trip and archived_at is null;
  if not found then
    raise exception 'Trip not found (an archived trip cannot be published)' using errcode = 'P0002';
  end if;
  v_name := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  v_name := trim(both '-' from left(v_name, 40));
  v_slug := case when v_name = '' then 'trip' else v_name end || '-'
            || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  update public.trips set public_slug = v_slug, published_at = now() where id = p_trip;
  return v_slug;
end;
$$;

-- Unpublishing removes the address, so the public page stops at once and old links never return.
create function public.unpublish_trip(p_trip uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.trips set published_at = null, public_slug = null where id = p_trip;
  if not found then
    raise exception 'Trip not found' using errcode = 'P0002';
  end if;
end;
$$;

-- The owner's full export: everything, archived entries included, read with the owner's rights.
create function public.export_trip(p_trip uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'format', 'trip-planner.private',
    'version', 1,
    'exported_at', now(),
    'trip', to_jsonb(t) - 'owner_id',
    'places', coalesce((select jsonb_agg(to_jsonb(p) - 'owner_id' order by p.sort_order) from public.places p where p.trip_id = t.id), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(to_jsonb(d) - 'owner_id' order by d.date) from public.trip_days d where d.trip_id = t.id), '[]'::jsonb),
    'guides', coalesce((select jsonb_agg(to_jsonb(g) - 'owner_id') from public.place_guides g where g.trip_id = t.id), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg((to_jsonb(e) - 'owner_id') || jsonb_build_object(
        'stay', (select to_jsonb(s) - 'owner_id' - 'entry_id' from public.entry_stays s where s.entry_id = e.id),
        'transport', (select to_jsonb(x) - 'owner_id' - 'entry_id' from public.entry_transports x where x.entry_id = e.id),
        'booking', (select to_jsonb(b) - 'owner_id' - 'entry_id' from public.entry_bookings b where b.entry_id = e.id),
        'payments', coalesce((select jsonb_agg(to_jsonb(y) - 'owner_id' - 'entry_id' order by y.due_at) from public.payments y where y.entry_id = e.id), '[]'::jsonb),
        'deadlines', coalesce((select jsonb_agg(to_jsonb(c) - 'owner_id' - 'entry_id' order by c.deadline_at) from public.cancellation_deadlines c where c.entry_id = e.id), '[]'::jsonb)
      ) order by e.created_at)
      from public.entries e where e.trip_id = t.id), '[]'::jsonb))
  from public.trips t
  where t.id = p_trip;
$$;

revoke execute on function public.public_trip_json(uuid) from public, anon, authenticated;
revoke execute on function public.get_public_trip(text) from public;
revoke execute on function public.public_trip_export(uuid) from public, anon;
revoke execute on function public.publish_trip(uuid) from public, anon;
revoke execute on function public.unpublish_trip(uuid) from public, anon;
revoke execute on function public.export_trip(uuid) from public, anon;
grant execute on function public.get_public_trip(text) to anon, authenticated;
grant execute on function public.public_trip_export(uuid) to authenticated;
grant execute on function public.publish_trip(uuid) to authenticated;
grant execute on function public.unpublish_trip(uuid) to authenticated;
grant execute on function public.export_trip(uuid) to authenticated;
