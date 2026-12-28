-- V3.4 journal and question-cap tests. Runs in one transaction and ROLLS BACK. Made-up data only.
-- Checks: the owner saves, changes and deletes their own moments; a moment sent twice is one row;
-- another user cannot read them, nor add to the owner's trip; anon sees nothing; the journal is in
-- the private export and never in the public one; the cap counts 24 hours and is server-only.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('eeeeeeee-0000-4000-8000-00000000001d', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'journal-owner@example.invalid', now(), now()),
  ('eeeeeeee-0000-4000-8000-00000000001e', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'journal-other@example.invalid', now(), now());

create function pg_temp.fail_unless(ok boolean, what text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAIL: %', what; end if;
end $$;
grant execute on function pg_temp.fail_unless(boolean, text) to anon, authenticated, service_role;

create function pg_temp.denied(q text, what text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'FAIL: % (was allowed)', what;
exception when insufficient_privilege or foreign_key_violation then null;
end $$;
grant execute on function pg_temp.denied(text, text) to anon, authenticated;

-- ------------------------------------------------------------------ owner
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000001d","role":"authenticated"}', true);
set local role authenticated;

select set_config('test.trip', public.save_trip(jsonb_build_object(
  'name', 'Journal test', 'exact_start_date', '2020-05-01', 'exact_end_date', '2020-05-03',
  'home_time_zone', 'America/Toronto'))::text, true);
select set_config('test.entry', public.save_entry(jsonb_build_object(
  'trip_id', current_setting('test.trip'), 'title', 'Noodle place', 'type', 'Restaurant', 'stage', 'idea', 'booking_status', 'not_needed'))::text, true);

insert into public.journal_moments (id, trip_id, entry_id, happened_at, time_zone, had, rating, has_photo)
values ('aaaaaaaa-0000-4000-8000-000000000001', current_setting('test.trip')::uuid, current_setting('test.entry')::uuid,
        '2020-05-02T05:00:00Z', 'Asia/Ho_Chi_Minh', 'Secret noodles', 5, true)
on conflict (id) do update set had = excluded.had;
insert into public.journal_moments (id, trip_id, entry_id, happened_at, time_zone, had, rating, has_photo)
values ('aaaaaaaa-0000-4000-8000-000000000001', current_setting('test.trip')::uuid, current_setting('test.entry')::uuid,
        '2020-05-02T05:00:00Z', 'Asia/Ho_Chi_Minh', 'Secret noodles and tea', 5, true)
on conflict (id) do update set had = excluded.had;
select pg_temp.fail_unless((select count(*) = 1 and min(had) = 'Secret noodles and tea' from public.journal_moments), 'a moment sent twice is one row');
update public.journal_moments set rating = 4;
select pg_temp.fail_unless((select rating from public.journal_moments) = 4, 'owner changes the rating');
update public.journal_moments set about = '{"name":"Noodle Street","sure":"sure","text":"Secret story","sources":[],"asked_at":"2020-05-02T05:10:00Z"}';
select pg_temp.fail_unless((select about ->> 'text' from public.journal_moments) = 'Secret story', 'owner keeps what Claude said');
select pg_temp.fail_unless(public.export_trip(current_setting('test.trip')::uuid)::text like '%Secret story%', 'private export has it');
select pg_temp.fail_unless(public.public_trip_export(current_setting('test.trip')::uuid)::text not like '%Secret story%', 'public export does not');
select pg_temp.fail_unless(jsonb_array_length(public.export_trip(current_setting('test.trip')::uuid) -> 'journal') = 1, 'private export has the journal');
select pg_temp.fail_unless(public.public_trip_export(current_setting('test.trip')::uuid)::text not like '%Secret noodles%', 'public export has no journal');
select pg_temp.denied('select * from public.claude_questions', 'owner reads the question count');
select pg_temp.denied('select public.take_claude_question(''eeeeeeee-0000-4000-8000-00000000001d'', ''whats_this'', 99)', 'owner takes a question directly');

-- ------------------------------------------------------------------ another user
reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000001e","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.fail_unless((select count(*) from public.journal_moments) = 0, 'other user cannot read the journal');
select pg_temp.denied('insert into public.journal_moments (id, trip_id, happened_at, time_zone) values (''aaaaaaaa-0000-4000-8000-000000000002'', current_setting(''test.trip'')::uuid, now(), ''UTC'')', 'other user adds to the owner''s trip');
delete from public.journal_moments;
update public.journal_moments set note = 'x';

-- ------------------------------------------------------------------ anon
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select pg_temp.denied('select * from public.journal_moments', 'anon reads the journal');

-- ------------------------------------------------------------------ the cap (service role)
reset role;
set local role service_role;
select pg_temp.fail_unless((public.take_claude_question('eeeeeeee-0000-4000-8000-00000000001d', 'whats_this', 2) ->> 'left')::int = 1, 'first question leaves one');
select set_config('test.q', public.take_claude_question('eeeeeeee-0000-4000-8000-00000000001d', 'journal_photo', 2) ->> 'id', true);
select pg_temp.fail_unless(public.take_claude_question('eeeeeeee-0000-4000-8000-00000000001d', 'whats_this', 2) is null, 'the cap stops the third');
select pg_temp.fail_unless(public.take_claude_question('eeeeeeee-0000-4000-8000-00000000001e', 'whats_this', 2) is not null, 'the cap is per owner');
delete from public.claude_questions where id = current_setting('test.q')::uuid;
select pg_temp.fail_unless(public.take_claude_question('eeeeeeee-0000-4000-8000-00000000001d', 'whats_this', 2) is not null, 'a failed question is given back');
reset role;
update public.claude_questions set asked_at = now() - interval '25 hours' where owner_id = 'eeeeeeee-0000-4000-8000-00000000001d';
select pg_temp.fail_unless((public.take_claude_question('eeeeeeee-0000-4000-8000-00000000001d', 'whats_this', 2) ->> 'left')::int = 1, 'a day later the questions are back');

-- ------------------------------------------------------------------ deleting the entry keeps the moment
select pg_temp.fail_unless((select note is null and rating = 4 from public.journal_moments where id = 'aaaaaaaa-0000-4000-8000-000000000001'), 'other user changed nothing');
delete from public.entries where id = current_setting('test.entry')::uuid;
select pg_temp.fail_unless((select entry_id is null and owner_id is not null from public.journal_moments where id = 'aaaaaaaa-0000-4000-8000-000000000001'), 'the moment stays when its entry is deleted');

select 'journal tests passed' as result;
rollback;
