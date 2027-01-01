// What another app shares to Trip Planner (V3.4): a link, a text, or both ("Bun Cha 34\nhttps://…"
// from Google Maps). Plain code, tested in tests/share.test.ts. Safari shares only the address of a
// page, so the phone reads that page once for its name and street address (features/capture/page.ts;
// change request 86). What is guessed is marked To check.
import type { Entry } from '@/data/models';
import { normalize } from './addressCheck';
import { parseQuickAdd, titleFromUrl } from './quickAdd';

export type Shared = {
  url: string;
  title: string;
  /** The street address that came with it, or '' (Google Maps gives name and address in one). */
  address: string;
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

/** What was searched for, when a results page is shared ("google.com/search?q=bun+cha+34"). */
function searchWords(url: string): string | null {
  try {
    const u = new URL(url);
    return /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com)$/.test(u.hostname) ? u.searchParams.get('q')?.trim() || null : null;
  } catch {
    return null;
  }
}

/** Reading the page can help: a web page, not a map, a search or a post behind a sign-in. */
export const pageWorthReading = (s: Shared): boolean => !!s.url && !s.place && !CODES.test(host(s.url)) && !searchWords(s.url);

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

/**
 * "Roundhouse Park, 255 Bremner Blvd, Toronto, ON" as its name and address. Only when an address
 * clearly follows: a part with a number after the first comma, or at least two more parts.
 */
export function splitNameAddress(text: string): { name: string; address: string } {
  const at = text.indexOf(',');
  const name = text.slice(0, at).trim();
  const address = text.slice(at + 1).trim();
  // "255 Bremner Blvd, Toronto" is an address with no name of its own.
  if (at < 1 || !/\p{L}/u.test(name) || /^\d/.test(name) || !(/\d/.test(address) || address.split(',').length >= 2)) return { name: text.trim(), address: '' };
  return { name, address };
}

/** What a page says about itself. */
export type PageFacts = { title: string; address: string; /** The page's own picture, shown on the form only. */ image?: string };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç' };
const decode = (s: string) =>
  s
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();

/** Words in a page title that are not the place's name. */
const GENERIC = /^(home ?page|home|welcome|official (web ?)?site|official|index|main|tickets?|book now|visit|just a moment.*|access denied|attention required.*|robot check|(403|404).*|forbidden|not found|page not found|error|untitled)$/i;

/** "Home | CN Tower" -> "CN Tower"; "Bun Cha 34 - Hanoi - MICHELIN Guide" -> "Bun Cha 34". */
function nameInTitle(title: string): string {
  const parts = title
    .split(/\s+[|–—·•»-]\s+|\s*\|\s*/)
    .map((p) => p.trim())
    .filter((p) => p && !GENERIC.test(p));
  return (parts[0] ?? '').replace(/^welcome to\s+(the\s+)?/i, '').slice(0, 120);
}

/** Schema.org types that are the place itself, not the page, its writer or the site. */
const NOT_PLACES = /^(Organization|Person|WebSite|WebPage|CollectionPage|BreadcrumbList|ListItem|ImageObject|Article|NewsArticle|BlogPosting|FAQPage|Question|Answer|SearchAction|VideoObject|ItemList|Review|Offer)$/;

function placesIn(v: unknown, out: Record<string, unknown>[], depth = 0): void {
  if (depth > 6 || !v || typeof v !== 'object') return;
  if (Array.isArray(v)) return v.forEach((x) => placesIn(x, out, depth + 1));
  const o = v as Record<string, unknown>;
  const types = [o['@type']].flat().filter((x): x is string => typeof x === 'string');
  if (types.length && !types.some((x) => NOT_PLACES.test(x)) && typeof o.name === 'string' && o.address) out.push(o);
  Object.values(o).forEach((x) => placesIn(x, out, depth + 1));
}

function addressText(a: unknown): string {
  const v = Array.isArray(a) ? a[0] : a;
  if (typeof v === 'string') return decode(v);
  if (!v || typeof v !== 'object') return '';
  const o = v as Record<string, unknown>;
  const country = o.addressCountry && typeof o.addressCountry === 'object' ? (o.addressCountry as Record<string, unknown>).name : o.addressCountry;
  // Without a street it is only a town, which the trip already knows.
  if (typeof o.streetAddress !== 'string' || !o.streetAddress.trim()) return '';
  return [o.streetAddress, o.addressLocality, o.addressRegion, o.postalCode, country]
    .filter((x): x is string => typeof x === 'string' && !!x.trim())
    .map(decode)
    .join(', ');
}

/** The name and address on a page: what it says about one place, else its title. Null when neither. */
export function readPage(html: string): PageFacts | null {
  const places: Record<string, unknown>[] = [];
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      placesIn(JSON.parse(m[1]), places);
    } catch {
      // Broken data on the page: its title still counts.
    }
  }
  const metas = [...html.matchAll(/<meta\s[^>]*>/gi)].map((m) => m[0]);
  const meta = (key: string) => {
    const tag = metas.find((x) => new RegExp(`(property|name)\\s*=\\s*["']?${key}["'\\s>]`, 'i').test(x));
    const c = tag && /content\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
    return c ? decode(c[2] ?? c[3] ?? '') : '';
  };
  const title = nameInTitle(meta('og:title')) || nameInTitle(decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '')) || nameInTitle(meta('og:site_name'));
  // Several places on one page (a list of restaurants) say nothing about which one was meant,
  // unless one has the page's own title.
  const names = new Set(places.map((p) => normalize(p.name as string)));
  const own = names.size === 1 ? places[0] : places.find((p) => normalize(p.name as string) === normalize(title));
  const facts = own ? { title: decode(own.name as string).slice(0, 120), address: addressText(own.address) } : { title, address: '' };
  const image = meta('og:image');
  return facts.title ? { ...facts, ...(/^https:\/\/[^\s"<>]+$/.test(image) ? { image } : {}) } : null;
}

/** The share with what its page says: a name in place of the web address, and a street address. */
export function withPage(s: Shared, page: PageFacts | null): Shared {
  if (!page || s.place) return s;
  // Words the owner's app shared with the link stay the name.
  if (!s.guessed) return { ...s, address: s.address || page.address };
  const guess = parseQuickAdd(page.title);
  const type = s.type === 'Sites' && guess?.kind === 'text' && guess.type !== 'Stay' && guess.type !== 'Getting around' ? guess.type : s.type;
  return { ...s, title: page.title, address: page.address, type };
}

type GuessTrip = { id: string; name: string; exact_start_date: string | null; exact_end_date: string | null; archived_at: string | null; places: { name: string }[] };

/** Trips something can be saved to (change request 95): running, coming or without dates yet; the next first. */
export function openTrips<T extends GuessTrip>(trips: T[], today: string): T[] {
  return trips
    .filter((t) => !t.archived_at && (!t.exact_end_date || t.exact_end_date >= today))
    .sort((a, b) => (a.exact_start_date ?? '9999').localeCompare(b.exact_start_date ?? '9999') || a.name.localeCompare(b.name));
}

/** The trip meant: one with a place, or a name such as "Vietnam", in what was shared; else the first. */
export function guessTrip<T extends GuessTrip>(open: T[], s: Pick<Shared, 'title' | 'address' | 'note' | 'url'>): T | null {
  const said = ` ${normalize([s.title, s.address, s.note, s.url].join(' '))} `;
  // "Ha Noi" in an address is the trip's "Hanoi".
  const names = (t: T) => [t.name, ...t.places.map((p) => p.name)].map(normalize).filter((n) => n.length >= 3 && n !== 'in flight');
  const spaced = (n: string) => new RegExp(` ${[...n.replace(/ /g, '')].join(' ?')} `).test(said);
  return open.find((t) => names(t).some(spaced)) ?? open[0] ?? null;
}

/** Is this Google result the place that was shared? Its name is in the other's, word for word. */
export function sameName(a: string, b: string): boolean {
  const [x, y] = [normalize(a), normalize(b)].sort((p, q) => p.length - q.length);
  return x.length >= 3 && ` ${y} `.includes(` ${x} `);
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
  const fromUrl = url && !CODES.test(host(url)) && !place ? (searchWords(url) ?? titleFromUrl(url)) : '';
  // Google Maps gives "Name, street, town" as one text.
  const { name: title, address } = place ? splitNameAddress(named ?? words) : { name: words || fromUrl, address: '' };
  const guess = title ? parseQuickAdd(title) : null;
  const site = host(url);
  const type = FOOD.test(site) ? 'Restaurants' : TOURS.test(site) ? 'Tours and tickets' : guess?.kind === 'text' && guess.type !== 'Stay' && guess.type !== 'Getting around' ? guess.type : 'Sites';
  return { url, title, address, type, note: lines.filter((l) => l !== title && !(place && l === words && splitNameAddress(l).name === title)).join('\n').slice(0, 2000), guessed: !words || splitNameAddress(words).name !== title && words !== title, place };
}

/** The same link already on the trip, so it is not saved twice. */
export function alreadySaved(entries: Entry[], url: string): Entry | null {
  const same = (u: string | null) => !!u && u.replace(/\/+$/, '') === url.replace(/\/+$/, '');
  return url ? (entries.find((e) => !e.archived_at && (same(e.website) || same(e.source_url) || same(e.reserve_url))) ?? null) : null;
}
