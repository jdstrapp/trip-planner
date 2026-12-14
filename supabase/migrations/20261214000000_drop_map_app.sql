-- Google Maps only (owner decision Dec 14, 2026): the map app preference is no longer used.
alter table public.profiles drop column if exists map_app;
drop type if exists public.map_app;
