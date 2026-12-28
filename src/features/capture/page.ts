// Reads a shared web page once for the place's name and address (change request 86). The phone asks
// the site itself, as Safari just did, and sends nothing about you or the trip. A site that does
// not answer in time, or refuses, leaves the name guessed from the web address.
import { readPage, type PageFacts } from '@/domain/share';

const WAIT_MS = 6000;
/** Names and addresses are near the top; a longer page is cut here. */
const MAX_CHARS = 600_000;

export async function pageFacts(url: string): Promise<PageFacts | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), WAIT_MS);
  try {
    const res = await fetch(url, { signal: stop.signal, credentials: 'omit', headers: { Accept: 'text/html' } });
    if (!res.ok || !/html/i.test(res.headers.get('content-type') ?? '')) return null;
    return readPage((await res.text()).slice(0, MAX_CHARS));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
