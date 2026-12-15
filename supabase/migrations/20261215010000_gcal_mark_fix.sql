-- Fix for 20261215000000_gcal_sync.sql: the trigger compared old.trip_id on every table, but
-- only entries have that column there (PL/pgSQL does not stop evaluating at the first false
-- AND), so updates to trips, stays, journeys, payments, deadlines and days failed.
create or replace function public.gcal_mark_from_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record := coalesce(new, old);
  v_trip uuid;
begin
  if tg_table_name = 'trips' then
    v_trip := r.id;
  elsif tg_table_name in ('entries', 'trip_days') then
    v_trip := r.trip_id;
  else
    -- entry_stays, entry_transports, payments, cancellation_deadlines: through their entry.
    select e.trip_id into v_trip from public.entries e where e.id = r.entry_id;
  end if;
  if v_trip is not null then
    perform public.gcal_mark_trip(v_trip);
  end if;
  if tg_table_name = 'entries' and tg_op = 'UPDATE' then
    if old.trip_id is distinct from new.trip_id then
      perform public.gcal_mark_trip(old.trip_id);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.gcal_mark_from_row() from public, anon, authenticated;
