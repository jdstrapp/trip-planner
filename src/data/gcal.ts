// Google Calendar sync (V1.2, docs/15): calls to the gcal server function and the two status
// reads. Google tokens, channel secrets and sync tokens stay on the server; the browser only
// sends the owner's session and sees status.
import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase/client';

export type GoogleStatus = { connected: boolean; email?: string | null; status?: 'connected' | 'error'; last_error?: string | null };
export type TripCalendar = {
  enabled: boolean;
  calendar_id?: string | null;
  pending?: boolean;
  last_pushed_at?: string | null;
  last_pulled_at?: string | null;
  last_error?: string | null;
  last_error_at?: string | null;
};

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('gcal', { body });
  if (error) {
    let message = 'Google Calendar did not answer. Try again.';
    if (error instanceof FunctionsHttpError) {
      const b = (await error.context.json().catch(() => null)) as { error?: string } | null;
      if (b?.error) message = b.error;
    }
    throw new Error(message);
  }
  return data as T;
}

export async function fetchGoogleStatus(): Promise<GoogleStatus> {
  const { data, error } = await supabase.rpc('google_calendar_status');
  if (error) throw error;
  return data as GoogleStatus;
}

export async function fetchTripCalendar(tripId: string): Promise<TripCalendar> {
  const { data, error } = await supabase.rpc('trip_calendar_status', { p_trip: tripId });
  if (error) throw error;
  return data as TripCalendar;
}

/** Entry id → its Google event id, for the trip's entries that have an event. */
export async function fetchEntryEvents(tripId: string): Promise<Record<string, string>> {
  const { data, error } = await supabase.from('calendar_events').select('source_id,google_event_id').eq('trip_id', tripId).eq('kind', 'entry');
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((r) => [r.source_id as string, r.google_event_id as string]));
}

/** The note an edit in Google leaves on an entry (custom_metadata.gcal_change). */
export type GcalNote = { at: string; fields: string[]; text: string };
export const GCAL_NOTE_KEY = 'gcal_change';
export function gcalNoteOf(meta: Record<string, unknown> | null | undefined): GcalNote | null {
  const n = meta?.[GCAL_NOTE_KEY] as GcalNote | undefined;
  return n && typeof n.text === 'string' ? n : null;
}

/** The Google sign-in address; the page returns to /google-callback. */
export const startGoogleSignIn = () => call<{ url: string }>({ action: 'start' }).then((r) => r.url);
export const finishGoogleSignIn = (code: string, state: string) => call<{ email: string | null }>({ action: 'finish', code, state });
export const disconnectGoogle = () => call<{ ok: true }>({ action: 'disconnect' });
export const setTripCalendar = (tripId: string, on: boolean) => call<{ ok: true }>({ action: on ? 'enable' : 'disable', trip_id: tripId });
export const syncTripCalendar = (tripId: string) => call<{ ok: true }>({ action: 'sync', trip_id: tripId });

/** The trip's calendar in Google Calendar (opens its settings, where it is shared or made public). */
export function calendarUrl(calendarId: string): string {
  return `https://calendar.google.com/calendar/u/0/r/settings/calendar/${btoa(calendarId).replace(/=+$/, '')}`;
}

/** An event in Google Calendar (eid = base64 of "eventId calendarId"). */
export function eventUrl(eventId: string, calendarId: string): string {
  return `https://calendar.google.com/calendar/event?eid=${btoa(`${eventId} ${calendarId}`).replace(/=+$/, '')}`;
}

/** Where the owner was before going to Google, to come back to after the sign-in. */
export const RETURN_KEY = 'gcal-return';

// A save sends the trip to Google a few seconds later (several saves in a row go together);
// the 5-minute schedule catches anything missed.
const timers = new Map<string, ReturnType<typeof setTimeout>>();
export function soonSync(tripId: string, done: () => void, wait = 4000) {
  const t = timers.get(tripId);
  if (t) clearTimeout(t);
  timers.set(
    tripId,
    setTimeout(() => {
      timers.delete(tripId);
      void syncTripCalendar(tripId).catch(() => null).finally(done);
    }, wait),
  );
}
