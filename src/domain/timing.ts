// Fixed times versus planned times (status.md item 20, owner Dec 15, 2026). A fixed time must
// happen then: a booking, a flight, a reservation. A planned time only shapes the day ("the
// park around 13:00") and can move. Kept in the entry's extra details, so no database change;
// the Claude connector runs this file as it is (no imports).

export const TIME_FIXED_KEY = 'time_fixed';

type Timed = {
  booking_status?: string | null;
  transport?: unknown;
  custom_metadata?: Record<string, unknown> | null;
};

/** The owner's choice if set, else: journeys and Booked entries are fixed, the rest planned. */
export function timeFixed(e: Timed): boolean {
  const v = e.custom_metadata?.[TIME_FIXED_KEY];
  if (v === true || v === false) return v;
  return !!e.transport || e.booking_status === 'booked';
}

/** Whether the owner (or Claude) chose it, rather than the default. */
export function timeFixedChosen(e: Timed): boolean {
  const v = e.custom_metadata?.[TIME_FIXED_KEY];
  return v === true || v === false;
}

/** The extra details with the choice set; null goes back to the default. */
export function withTimeFixed(meta: Record<string, unknown> | null | undefined, v: boolean | null): Record<string, unknown> {
  const next = { ...(meta ?? {}) };
  if (v === null) delete next[TIME_FIXED_KEY];
  else next[TIME_FIXED_KEY] = v;
  return next;
}

/** Asked before a fixed entry moves (owner, Dec 15, 2026). The app never changes the booking itself. */
export const FIXED_WARNING = 'This is a fixed time (a booking, reservation or journey). Moving it here changes only your plan, not the booking with the provider.';

/** A time as shown: planned times carry "~" (a mark, never colour alone). */
export function timeShown(text: string, fixed: boolean): string {
  return fixed ? text : `~${text}`;
}
