-- Time-zone validation triggers run as the signed-in user, who must be able to call the checker.
grant execute on function public.is_valid_time_zone(text) to authenticated;
