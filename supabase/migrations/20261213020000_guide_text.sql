-- Change L (Dec 12, 2026): the place Guide becomes seven plain-text sections.
--   Visa and border, Weather and clothing, Local currency, Language and key phrases,
--   Ride apps, Health advisory, Scams.
-- Removed: Airport arrival, Airport departure, Official links; phrases merge into Language.
-- Anything already in a removed field is folded into a section that stays, so nothing is lost
-- (on Dec 13, 2026 every guide was still empty).
-- New: sources, the source Claude gave for each section it filled ("gov.uk"); shown with the
-- To check date until the owner checks or edits that section.
-- Kept: currency_code (used by change I), time_zone (used for entry times), travel_mode.

alter table public.place_guides add column sources jsonb not null default '{}'::jsonb
  check (jsonb_typeof(sources) = 'object');

comment on column public.place_guides.sources is
  'Where Claude found each section''s text, by column name, e.g. {"visa_border_rules": "gov.uk"}.';

alter table public.place_guides alter column ride_apps drop default, alter column ride_apps drop not null;
alter table public.place_guides alter column ride_apps type text
  using nullif(array_to_string(ride_apps, E'\n'), '');

update public.place_guides g
   set language = nullif(concat_ws(E'\n', g.language,
         (select string_agg(coalesce(x->>'phrase', '') || coalesce(' = ' || (x->>'meaning'), ''), E'\n')
            from jsonb_array_elements(g.phrases) x)), ''),
       ride_apps = nullif(concat_ws(E'\n', g.ride_apps,
         'Airport arrival: ' || g.airport_arrival,
         'Airport departure: ' || g.airport_departure), ''),
       health_advisories = nullif(concat_ws(E'\n', g.health_advisories,
         nullif(array_to_string(g.official_links, E'\n'), '')), ''),
       ai_fields = g.ai_fields - array['phrases', 'airport_arrival', 'airport_departure', 'official_links']
 where jsonb_array_length(g.phrases) > 0
    or g.airport_arrival is not null
    or g.airport_departure is not null
    or cardinality(g.official_links) > 0
    or g.ai_fields ?| array['phrases', 'airport_arrival', 'airport_departure', 'official_links'];

alter table public.place_guides
  drop column phrases,
  drop column airport_arrival,
  drop column airport_departure,
  drop column official_links;
