-- V3.4 (docs/06 V3.4; owner decisions Dec 26, 2026): the journal, and the daily cap on questions
-- to Claude.
--
--   * journal_moments: what the owner had, a note, a rating and when, for an entry. The photo is
--     never here: it stays on the iPhone (and in its Google Photos backup). Owner only; nothing of
--     it is in a published trip. The phone makes the id, so a moment saved offline and sent twice
--     is saved once.
--   * claude_questions: one row for each question asked (no text, photo or place), so the
--     `whats-this` function can stop at 40 in 24 hours. No client access.
--   * export_trip: the owner's private export now carries the journal.

create table public.journal_moments (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  trip_id uuid not null,
  entry_id uuid,
  happened_at timestamptz not null,
  time_zone text not null check (public.is_valid_time_zone(time_zone)),
  had text check (length(had) <= 500),
  note text check (length(note) <= 4000),
  rating smallint check (rating between 1 and 5),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  has_photo boolean not null default false,
  ai_fields jsonb not null default '{}'::jsonb check (jsonb_typeof(ai_fields) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (trip_id, owner_id) references public.trips (id, owner_id) on delete cascade,
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete set null (entry_id)
);
create index journal_moments_trip on public.journal_moments (trip_id, happened_at);
create index journal_moments_entry on public.journal_moments (entry_id);

alter table public.journal_moments enable row level security;
revoke all on public.journal_moments from anon, authenticated;
-- The two-column foreign keys above already refuse another owner's trip or entry.
create policy journal_moments_owner on public.journal_moments
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
grant select, delete on public.journal_moments to authenticated;
grant insert (id, trip_id, entry_id, happened_at, time_zone, had, note, rating, latitude, longitude, has_photo, ai_fields) on public.journal_moments to authenticated;
grant update (id, trip_id, entry_id, happened_at, time_zone, had, note, rating, latitude, longitude, has_photo, ai_fields, updated_at) on public.journal_moments to authenticated;

create table public.claude_questions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('whats_this', 'journal_photo')),
  asked_at timestamptz not null default now()
);
create index claude_questions_owner on public.claude_questions (owner_id, asked_at desc);
alter table public.claude_questions enable row level security;
revoke all on public.claude_questions from anon, authenticated;
grant select, insert, delete on public.claude_questions to service_role;

-- Takes one of the day's questions, or answers null when none is left. One caller at a time per
-- owner, so two questions at once cannot both take the last one. A question that fails is given
-- back by deleting its row.
create function public.take_claude_question(p_owner uuid, p_kind text, p_limit integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_used integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('claude_questions:' || p_owner::text, 0));
  delete from public.claude_questions where owner_id = p_owner and asked_at < now() - interval '30 days';
  select count(*) into v_used from public.claude_questions where owner_id = p_owner and asked_at > now() - interval '24 hours';
  if v_used >= p_limit then
    return null;
  end if;
  insert into public.claude_questions (owner_id, kind) values (p_owner, p_kind) returning id into v_id;
  return jsonb_build_object('id', v_id, 'left', p_limit - v_used - 1);
end;
$$;
revoke execute on function public.take_claude_question(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.take_claude_question(uuid, text, integer) to service_role;

-- As before (20261213030000), plus the journal.
create or replace function public.export_trip(p_trip uuid)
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
    'journal', coalesce((select jsonb_agg(to_jsonb(j) - 'owner_id' order by j.happened_at) from public.journal_moments j where j.trip_id = t.id), '[]'::jsonb),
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
