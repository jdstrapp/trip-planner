-- Change request 92 (owner, Dec 27, 2026): what Claude said about the place, kept beside the owner's
-- own journal note: {name, sure, text, sources: [{name, url}], asked_at}. Owner only, like the rest
-- of the row; the private export carries it by itself.

alter table public.journal_moments
  add column about jsonb check (about is null or (jsonb_typeof(about) = 'object' and length(about::text) <= 12000));
grant insert (about), update (about) on public.journal_moments to authenticated;
