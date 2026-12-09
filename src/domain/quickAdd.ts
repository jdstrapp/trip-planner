// Local parsing for inline quick add (05-feature-specification §2). Deterministic only:
// a likely title, type and time. Link content is never fetched here.
import type { StandardType } from './entryTypes';

export type QuickAddResult =
  | { kind: 'link'; url: string; title: string }
  | { kind: 'text'; title: string; type: StandardType; time: string; meal: string };

const URL_RE = /^https?:\/\/\S+$/i;

/** Readable title guess from a URL path, e.g. /places/plum-rain-dumplings -> "Plum Rain Dumplings". */
export function titleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const slug = u.pathname.split('/').filter(Boolean).pop() ?? '';
    const words = decodeURIComponent(slug)
      .replace(/\.[a-z0-9]+$/i, '')
      .split(/[-_+]/)
      .filter((w) => w && !/^\d+$/.test(w));
    if (words.length) return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
    return u.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function guessType(lower: string): StandardType {
  if (/dinner|lunch|breakfast|brunch|drinks|restaurant|bistro|noodle|dumpling|\bbar\b|tapas|sushi/.test(lower)) return 'Restaurants';
  if (/hotel|\binn\b|hostel|guesthouse|homestay|apartment|airbnb/.test(lower)) return 'Stay';
  if (/flight|train|\bbus\b|ferry|transfer|taxi|car rental/.test(lower)) return 'Getting around';
  if (/tour|class|workshop|lesson|show|ticket|concert/.test(lower)) return 'Tours and tickets';
  if (/museum|gallery/.test(lower)) return 'Museums and galleries';
  if (/market/.test(lower)) return 'Markets';
  if (/coffee|caf[eé]|bakery|gelato|ice cream|tea house/.test(lower)) return 'Cafés and treats';
  if (/hike|walk|park|garden|beach|trail/.test(lower)) return 'Nature and walks';
  if (/shop|mall|boutique/.test(lower)) return 'Shopping';
  if (/spa|massage/.test(lower)) return 'Activities';
  return 'Sites';
}

export function parseQuickAdd(input: string): QuickAddResult | null {
  const text = input.trim();
  if (!text) return null;
  if (URL_RE.test(text)) return { kind: 'link', url: text, title: titleFromUrl(text) };

  let s = text;
  let time = '';
  const m = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(s) ?? /\b(\d{1,2}):(\d{2})\b/.exec(s);
  if (m) {
    const raw = Number(m[1]);
    const min = Number(m[2] ?? 0);
    const ap = (m[3] ?? '').toLowerCase();
    let h = raw;
    let ok = min < 60;
    if (ap) {
      ok = ok && raw >= 1 && raw <= 12;
      if (ap === 'pm' && h < 12) h += 12;
      if (ap === 'am' && h === 12) h = 0;
    } else {
      ok = ok && h < 24;
    }
    if (ok) {
      time = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      s = s.replace(m[0], ' ');
    }
  }
  s = s
    .replace(/\s+(at|@)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const type = guessType(s.toLowerCase());
  const meal = /^(dinner|lunch|breakfast|brunch|drinks)\s+(at|@)\s+(.+)$/i.exec(s);
  const title = (meal ? meal[3] : s).replace(/[\s,]+$/, '') || 'Untitled';
  return { kind: 'text', title, type, time, meal: meal ? meal[1].toLowerCase() : '' };
}
