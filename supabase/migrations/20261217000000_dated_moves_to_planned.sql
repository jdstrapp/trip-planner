-- Owner rule (doc 16 change B; restated Dec 15, 2026): an entry given a date (time optional) is
-- Planned. The details panel already does this; this trigger makes every save path do it too,
-- the Claude connector included. Applies only when the entry gains a date (insert, or a first
-- date or day), so the owner can still unstar a dated entry on purpose (doc 16 B, Dec 12, 2026).
-- Stays and journeys keep their own stage: a hotel or flight with dates can still be an option.

create function public.dated_moves_to_planned()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.stage in ('idea', 'shortlisted')
     and new.type not in ('Stay', 'Getting around')
     and (new.start_at is not null or new.day_id is not null)
     and (tg_op = 'INSERT' or (old.start_at is null and old.day_id is null)) then
    new.stage := 'planned';
  end if;
  return new;
end;
$$;

create trigger entries_dated_moves_to_planned
before insert or update of start_at, day_id on public.entries
for each row execute function public.dated_moves_to_planned();

-- Entries saved with a date before this rule (by the connector) become Planned now.
update public.entries
set stage = 'planned'
where archived_at is null
  and stage in ('idea', 'shortlisted')
  and type not in ('Stay', 'Getting around')
  and (start_at is not null or day_id is not null);
