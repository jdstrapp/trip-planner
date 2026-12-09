-- V1.1 Claude connector (docs/13-claude-connector.md).
--
-- Tokens issued by the Supabase OAuth 2.1 server carry a `client_id` claim; the web app's own
-- sessions do not. The database uses that claim, which cannot be forged by the caller, to
-- 1. record that an entry was created through the connector, and
-- 2. refuse deletes of trips, entries and files from OAuth clients (the connector offers no
--    delete; this keeps it true even for direct API calls made with the same token).

create function public.is_oauth_client()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'client_id', '') <> '';
$$;

grant execute on function public.is_oauth_client() to authenticated;

-- 1. Where an entry came from -----------------------------------------------------------------

alter table public.entries
  add column created_via text not null default 'app'
  check (created_via in ('app', 'claude'));

create function public.set_entry_created_via()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_via := case when public.is_oauth_client() then 'claude' else 'app' end;
  else
    new.created_via := old.created_via;  -- never changes after creation
  end if;
  return new;
end;
$$;

create trigger entries_created_via
before insert or update on public.entries
for each row execute function public.set_entry_created_via();

-- 2. No deletes from OAuth clients -------------------------------------------------------------
-- Restrictive policies are ANDed with the owner policies. Child rows (stays, payments, ...) are
-- still replaced by save_entry as before; only whole trips, entries and files are protected.

create policy trips_no_oauth_delete on public.trips
  as restrictive for delete to authenticated
  using (not public.is_oauth_client());

create policy entries_no_oauth_delete on public.entries
  as restrictive for delete to authenticated
  using (not public.is_oauth_client());

create policy trip_files_no_oauth_delete on storage.objects
  as restrictive for delete to authenticated
  using (bucket_id <> 'trip-files' or not public.is_oauth_client());
