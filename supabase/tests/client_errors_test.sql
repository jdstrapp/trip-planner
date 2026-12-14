-- Error log tests (Phase 7). Runs in one transaction and ROLLS BACK. Made-up data only.

begin;

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('eeeeeeee-0000-4000-8000-000000000009', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'errlog-owner@example.invalid', now(), now()),
  ('eeeeeeee-0000-4000-8000-00000000000a', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'errlog-other@example.invalid', now(), now());

create function pg_temp.fail_unless(ok boolean, what text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAIL: %', what; end if;
end $$;
grant execute on function pg_temp.fail_unless(boolean, text) to anon, authenticated;

select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-000000000009","role":"authenticated"}', true);
set local role authenticated;

select public.log_client_error('Saving the entry: guest a.b@example.invalid booking ABC123XYZ phone +84 912 345 678 failed', '/trip/[id]', 'test');
select pg_temp.fail_unless((select count(*) from public.client_errors) = 1, 'owner logs an error');
select pg_temp.fail_unless((select message from public.client_errors) = 'Saving the entry: guest [email] booking [code] phone +[number] failed', 'message is scrubbed: ' || (select message from public.client_errors));
select pg_temp.fail_unless((select location from public.client_errors) = '/trip/[id]', 'location kept');

do $$
begin
  update public.client_errors set message = 'changed';
  if exists (select 1 from public.client_errors where message = 'changed') then
    raise exception 'FAIL: an error row can be changed';
  end if;
exception when insufficient_privilege then null;
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.fail_unless((select count(*) from public.client_errors) = 0, 'another user cannot read the owner''s errors');

reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
begin
  perform public.log_client_error('x', 'y', 'z');
  raise exception 'FAIL: anon can log errors';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform count(*) from public.client_errors;
  raise exception 'FAIL: anon can read errors';
exception when insufficient_privilege then null;
end $$;

reset role;
select 'client error tests passed' as result;
rollback;
