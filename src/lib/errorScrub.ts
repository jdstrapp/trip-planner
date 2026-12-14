// Scrubbing for the error log (Phase 7): what could identify a person, a place or a booking is
// removed before a message leaves the browser. The database scrubs the same way again.

/** E-mail addresses, long numbers (phones, card or booking numbers) and codes go. */
export function scrubError(text: string): string {
  return text
    .replace(/[^\s@]+@[^\s@]+/g, '[email]')
    .replace(/\d[\d\s-]{4,}\d/g, '[number]')
    .replace(/[A-Z0-9]{6,}/g, '[code]')
    .slice(0, 300);
}

/** A route without its ids: "/trip/3f2…" becomes "/trip/[id]", a public link "/p/[slug]". */
export function errorLocation(path: string): string {
  return path
    .replace(/\/trip\/[^/?#]+/, '/trip/[id]')
    .replace(/\/p\/[^/?#]+/, '/p/[slug]')
    .replace(/[?#].*$/, '')
    .slice(0, 120);
}

/** Text of anything thrown. */
export function errorText(e: unknown): string {
  if (e instanceof Error) return `${e.name === 'Error' ? '' : `${e.name}: `}${e.message}`;
  if (typeof e === 'string') return e;
  try {
    return JSON.stringify(e) ?? String(e);
  } catch {
    return String(e);
  }
}

/** Skips repeats: the same message more than once a minute, and more than 20 a page load. */
export function makeLimiter(now: () => number = Date.now) {
  const last = new Map<string, number>();
  let count = 0;
  return (message: string): boolean => {
    const t = now();
    const prev = last.get(message);
    if (count >= 20 || (prev !== undefined && t - prev < 60_000)) return false;
    last.set(message, t);
    count += 1;
    return true;
  };
}
