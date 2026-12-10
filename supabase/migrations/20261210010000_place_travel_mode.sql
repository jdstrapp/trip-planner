-- Phase 5 (owner approved Dec 10, 2026): each place's way of getting around when a walk takes
-- more than an hour (05-feature-specification §6). Kept on the place guide, which survives
-- place re-derivation (keyed by place_key). Null means the app default, Transit.
-- Leg overrides need no column: they live in entries.custom_metadata.leg_mode.

alter table public.place_guides
  add column travel_mode text check (travel_mode in ('transit', 'ride', 'drive'));

comment on column public.place_guides.travel_mode is
  'Default mode for legs longer than an hour''s walk: transit, ride or drive. Null = transit.';
