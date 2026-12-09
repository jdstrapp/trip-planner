-- Owner decision (Dec 9, 2026): marking an Idea or Shortlisted entry as Booked moves it to Planned.
-- Applies only when the entry becomes Booked (insert, or booking status changed to Booked),
-- so the owner can still move a booked entry back to an earlier stage on purpose.

create function public.booked_moves_to_planned()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.booking_status = 'booked'
     and new.stage in ('idea', 'shortlisted')
     and (tg_op = 'INSERT' or old.booking_status is distinct from 'booked') then
    new.stage := 'planned';
  end if;
  return new;
end;
$$;

create trigger entries_booked_moves_to_planned
before insert or update of booking_status on public.entries
for each row execute function public.booked_moves_to_planned();
