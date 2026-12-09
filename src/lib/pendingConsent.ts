// Remembers a Claude connector approval request across the email sign-in link (V1.1).
// The sign-in link may open in a new tab, so this uses localStorage. It holds only the
// opaque authorization id from Supabase Auth, never a token, and expires quickly.

const KEY = 'tp.pendingConsent';
const MAX_AGE_MS = 15 * 60 * 1000;

type Stored = { id: string; at: number };

export function savePendingConsent(id: string, now = Date.now()): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ id, at: now } satisfies Stored));
  } catch {
    // Storage unavailable: the owner can start the connection again from Claude.
  }
}

export function readPendingConsent(now = Date.now()): string | null {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(KEY) : null;
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Stored>;
    if (typeof v.id !== 'string' || typeof v.at !== 'number' || now - v.at > MAX_AGE_MS || v.at > now) {
      window.localStorage.removeItem(KEY);
      return null;
    }
    return v.id;
  } catch {
    return null;
  }
}

export function clearPendingConsent(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
