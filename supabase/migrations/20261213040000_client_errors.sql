-- Phase 7: the app's error log (owner's choice, Dec 13, 2026). When something breaks in the
-- owner's browser, the app saves a short, scrubbed message here; the Status page lists the
-- latest. No addresses, e-mail or booking numbers: the app scrubs them first and this function
-- scrubs again. Only the signed-in owner can write or read; visitors to a public page cannot.
-- Rows older than 90 days are removed on each new error.

create table public.client_errors (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  message text not null check (length(message) <= 300),
  location text check (length(location) <= 120),
  version text check (length(version) <= 60)
);

create index client_errors_owner_at on public.client_errors (owner_id, at desc);

alter table public.client_errors enable row level security;

create policy client_errors_owner_read on public.client_errors
  for select to authenticated using (owner_id = (select auth.uid()));

revoke all on public.client_errors from anon, authenticated;
grant select on public.client_errors to authenticated;

-- Removes what could identify a place, a person or a booking from a message.
create function public.scrub_error_text(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(
    regexp_replace(
      regexp_replace(
        regexp_replace(coalesce(p, ''), '[^\s@]+@[^\s@]+', '[email]', 'g'),
        '\d[\d\s\-]{4,}\d', '[number]', 'g'),
      '[A-Z0-9]{6,}', '[code]', 'g'),
    300);
$$;

create function public.log_client_error(p_message text, p_location text, p_version text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  insert into public.client_errors (message, location, version)
  values (public.scrub_error_text(p_message), left(public.scrub_error_text(p_location), 120), left(p_version, 60));
  delete from public.client_errors where owner_id = auth.uid() and at < now() - interval '90 days';
end;
$$;

-- The insert and delete above run as the owner: allow exactly those through RLS.
create policy client_errors_owner_insert on public.client_errors
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy client_errors_owner_delete on public.client_errors
  for delete to authenticated using (owner_id = (select auth.uid()));
grant insert (message, location, version), delete on public.client_errors to authenticated;

revoke execute on function public.scrub_error_text(text) from public, anon;
revoke execute on function public.log_client_error(text, text, text) from public, anon;
grant execute on function public.scrub_error_text(text) to authenticated;
grant execute on function public.log_client_error(text, text, text) to authenticated;
