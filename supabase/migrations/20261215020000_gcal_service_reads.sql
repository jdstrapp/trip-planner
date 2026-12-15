-- V1.2 fix: this project grants table access explicitly, and the service role (used only by the
-- gcal Edge Function) could not read what a trip's calendar is built from. Read access only;
-- every change to entries still goes through gcal_save_entry / gcal_set_archived (save_entry).
grant select on public.trips, public.places, public.trip_days, public.entries, public.entry_stays,
  public.entry_transports, public.payments, public.cancellation_deadlines to service_role;
