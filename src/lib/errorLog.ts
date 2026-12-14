// The error log (Phase 7, owner's choice Dec 13, 2026): errors in the signed-in owner's browser
// are saved, scrubbed, and listed on the Status page. Visitors to a public page are not logged.
import { publicConfig } from '@/config/env';
import { supabase } from '@/data/supabase/client';
import { errorLocation, errorText, makeLimiter, scrubError } from './errorScrub';

const allow = makeLimiter();

/** Saves one error; never throws (a failing log must not cause another error). */
export function logError(e: unknown, where?: string): void {
  try {
    const message = scrubError(errorText(e));
    if (!message || !allow(message)) return;
    const path = where ?? (typeof window !== 'undefined' ? window.location.pathname : '');
    void supabase.auth.getSession().then(({ data }) => {
      if (!data.session) return;
      void supabase.rpc('log_client_error', { p_message: message, p_location: errorLocation(path), p_version: publicConfig.buildSha }).then(
        () => undefined,
        () => undefined,
      );
    });
  } catch {
    // Nothing to do.
  }
}

let installed = false;

/** Catches errors nothing else handled (web only). */
export function installErrorLog(): void {
  if (installed || typeof window === 'undefined' || !window.addEventListener) return;
  installed = true;
  window.addEventListener('error', (ev) => logError(ev.error ?? ev.message));
  window.addEventListener('unhandledrejection', (ev) => logError(ev.reason));
}
