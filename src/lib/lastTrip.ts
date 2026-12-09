// The last-opened trip is local UI context only (an id, no trip data). The app still
// always starts on Trips (FR-02.7).
const KEY = 'tp.lastTrip';

export function getLastTrip(): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(KEY) : null;
  } catch {
    return null;
  }
}

export function setLastTrip(id: string | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (id) window.localStorage.setItem(KEY, id);
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage unavailable (private mode): nothing to remember.
  }
}
