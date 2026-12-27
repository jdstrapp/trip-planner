// What another app shares to Trip Planner (V3.4): a link, a text, or both ("Bun Cha 34\nhttps://…"
// from Google Maps). Plain code, tested in tests/share.test.ts; pages are not read (the phone only
// follows a short link to its real address), and what is guessed is marked To check.
import type { Entry } from '@/data/models';
import { parseQuickAdd, titleFromUrl } from './quickAdd';

export type Shared = {
  url: string;
  title: string;
  type: string;
  /** Words shared with the link, beyond its title. */
  note: string;
  /** Guessed from the link's address (not from words shared with it). */
  guessed: boolean;
  /** A map link: the title is a place's name, worth looking up. */
  place: boolean;
};

const URL_RE = /https?:\/\/[^\s<>"]+/i;
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^(www|m)\./, '');
  } catch {
    return '';
  }
};
const isMap = (url: string) => /^(maps\.app\.goo\.gl|maps\.google\.[a-z.]+|maps\.apple(\.com)?|goo\.gl)$/.test(host(url)) || /google\.[a-z.]+\/maps/.test(url);
const FOOD = /(^|\.)(opentable\.[a-z.]+|guide\.michelin\.com|tabelog\.com|thefork\.[a-z.]+|resy\.com|eater\.com|foody\.vn)$/;
const TOURS = /(^|\.)(getyourguide\.[a-z.]+|viator\.com|klook\.com|kkday\.com|eventbrite\.[a-z.]+)$/;
/** Addresses that say nothing about the place: a post's or a short link's code. */
const CODES = /(^|\.)(instagram\.com|tiktok\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|youtu\.be|youtube\.com|threads\.(net|com)|goo\.gl|bit\.ly|t\.co|pin\.it|g\.co|share\.google)$/;

/** The place's name in a full Google Maps link (/maps/place/Name/@…), or an Apple Maps one (?q= or ?name=). */
export function placeFromMapUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const m = /\/maps\/place\/([^/]+)/.exec(u.pathname);
    const name = m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : isMap(url) ? (u.searchParams.get('name') ?? u.searchParams.get('q')) : null;
    return name && !/^[-\d.,\s°'"NSEW]+$/.test(name) ? name.trim() : null;
  } catch {
    return null;
  }
}

/** The first link and the words shared, as a new idea; null when nothing useful was shared. */
export function readShare(values: (string | null | undefined)[], resolved?: string | null): Shared | null {
  const all = values.filter((v): v is string => !!v?.trim());
  const text = all.join('\n');
  // "https://…/page)." in a sentence: the closing marks are not part of the link.
  const url = (URL_RE.exec(text)?.[0] ?? '').replace(/[).,;!?'"]+$/, '');
  const lines = [...new Set(text.split(url || '\u0000').join('\n').split(/\n+/).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s) && !URL_RE.test(s)))];
  if (!url && !lines.length) return null;

  const place = !!url && isMap(url);
  const named = placeFromMapUrl(resolved ?? '') ?? placeFromMapUrl(url);
  const words = lines[0] && lines[0].length <= 120 ? lines[0] : '';
  const fromUrl = url && !CODES.test(host(url)) && !place ? titleFromUrl(url) : '';
  const title = (place ? (named ?? words) : words || fromUrl) || '';
  const guess = title ? parseQuickAdd(title) : null;
  const site = host(url);
  const type = FOOD.test(site) ? 'Restaurants' : TOURS.test(site) ? 'Tours and tickets' : guess?.kind === 'text' && guess.type !== 'Stay' && guess.type !== 'Getting around' ? guess.type : 'Sites';
  return { url, title, type, note: lines.filter((l) => l !== title).join('\n').slice(0, 2000), guessed: !words || title !== words, place };
}

/** The same link already on the trip, so it is not saved twice. */
export function alreadySaved(entries: Entry[], url: string): Entry | null {
  const same = (u: string | null) => !!u && u.replace(/\/+$/, '') === url.replace(/\/+$/, '');
  return url ? (entries.find((e) => !e.archived_at && (same(e.website) || same(e.source_url) || same(e.reserve_url))) ?? null) : null;
}
