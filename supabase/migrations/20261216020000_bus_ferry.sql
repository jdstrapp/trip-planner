-- Bus and Ferry as ways of travelling (owner, Dec 14, 2026), next to Flight, Train, Ride and
-- Rental car. Add-only: nothing existing changes.
alter type public.transport_mode add value if not exists 'bus' after 'train';
alter type public.transport_mode add value if not exists 'ferry' after 'bus';
