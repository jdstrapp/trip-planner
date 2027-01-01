// Pictures on the iPhone's entry details (change request 55). Free photos from Wikimedia Commons
// first: the Wikipedia article within 300 m whose name matches the entry, and its photos; for a
// sight with no such article, Commons photos taken within 50 m. Then, online, Google's photos of
// the place (through the app's maps service). Each photo shows its photographer and licence, as the
// licences require. Plain code; the network calls are in usePhotos.ts. Tested in tests/photos.test.ts.
import type { Entry } from '@/data/models';
import { mapGroup } from '@/domain/entryTypes';

export type EntryPhoto = {
  uri: string;
  /** "Photo: Jane Doe · CC BY-SA 4.0" */
  credit: string;
  /** Where the credit links: the photo's Commons page, or the photographer's Google page. */
  link: string | null;
  /** own: taken or chosen by you, on this phone only. */
  source: 'wikimedia' | 'google' | 'own';
};

const API = 'format=json&formatversion=2&origin=*';
const enc = encodeURIComponent;
/** Wikimedia asks apps to say who they are; nothing personal. */
export const WIKI_HEADERS = { 'Api-User-Agent': 'TripPlanner/1.0 (trip planning app)' };

export const wikiNearbyUrl = (lat: number, lng: number) =>
  `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${lat.toFixed(6)}%7C${lng.toFixed(6)}&gsradius=300&gslimit=15&${API}`;

export const articlePhotosUrl = (title: string) =>
  `https://en.wikipedia.org/w/api.php?action=query&titles=${enc(title)}&generator=images&gimlimit=30&prop=imageinfo&iiprop=url%7Cmime%7Cextmetadata&iiurlwidth=800&${API}`;

export const commonsNearbyUrl = (lat: number, lng: number) =>
  `https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch&ggscoord=${lat.toFixed(6)}%7C${lng.toFixed(6)}&ggsradius=50&ggsnamespace=6&ggslimit=8&prop=imageinfo&iiprop=url%7Cmime%7Cextmetadata&iiurlwidth=800&${API}`;

/** Words that say what a place is, not which one: they never make a match on their own. */
const GENERIC = new Set([
  'the',
  'and',
  'of',
  'museum',
  'temple',
  'pagoda',
  'church',
  'cathedral',
  'park',
  'market',
  'street',
  'road',
  'hotel',
  'restaurant',
  'cafe',
  'coffee',
  'bar',
  'house',
  'hall',
  'tower',
  'bridge',
  'lake',
  'garden',
  'gardens',
  'palace',
  'square',
  'centre',
  'center',
  'station',
  'city',
  'national',
  'old',
  'new',
  'tour',
]);
const words = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !GENERIC.has(w));

/** Whether a Wikipedia article's title names the same place as the entry. */
export function sameName(entryNames: (string | null | undefined)[], title: string): boolean {
  const t = new Set(words(title));
  return entryNames.some((n) => {
    const w = words(n ?? '');
    return w.length > 0 && w.some((x) => t.has(x));
  });
}

/** The nearest article within 300 m that has the entry's name; null when none. */
export function matchingArticle(json: unknown, e: Pick<Entry, 'title' | 'local_name'>): string | null {
  const list = (json as { query?: { geosearch?: { title?: unknown; dist?: unknown }[] } })?.query?.geosearch ?? [];
  const hits = list
    .filter((g): g is { title: string; dist: number } => typeof g.title === 'string' && typeof g.dist === 'number')
    .filter((g) => sameName([e.title, e.local_name], g.title))
    .sort((a, b) => a.dist - b.dist);
  return hits[0]?.title ?? null;
}

/** The English Wikipedia article among an answer's pages, when its title names the place asked about. */
export function articleAmong(sources: { url: string }[], names: (string | null | undefined)[]): string | null {
  for (const s of sources) {
    const m = /^https:\/\/en\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/.exec(s.url);
    if (!m) continue;
    try {
      const title = decodeURIComponent(m[1]).replace(/_/g, ' ');
      if (sameName(names, title)) return title;
    } catch {
      // A broken link names nothing.
    }
  }
  return null;
}

/** A position good to about 100 m: enough to find the article, without saying exactly where you stand. */
export const roughly = (at: { lat: number; lng: number }) => ({ lat: Math.round(at.lat * 1000) / 1000, lng: Math.round(at.lng * 1000) / 1000 });

const stripHtml = (s: string) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

type ImageInfo = { thumburl?: string; url?: string; mime?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: unknown }> };

/** Photos (JPEG only, so no logos, maps or icons) with their photographer and licence. */
export function wikiPhotosFrom(json: unknown, max = 4): EntryPhoto[] {
  const pages = (json as { query?: { pages?: { title?: string; imageinfo?: ImageInfo[] }[] } })?.query?.pages ?? [];
  const out: EntryPhoto[] = [];
  for (const p of pages) {
    const info = p.imageinfo?.[0];
    const uri = info?.thumburl ?? info?.url;
    if (!info || !uri || info.mime !== 'image/jpeg' || !uri.startsWith('https://')) continue;
    const meta = info.extmetadata ?? {};
    const artist = typeof meta.Artist?.value === 'string' ? stripHtml(meta.Artist.value) : '';
    const licence = typeof meta.LicenseShortName?.value === 'string' ? stripHtml(meta.LicenseShortName.value) : '';
    out.push({
      uri,
      credit: (artist ? [`Photo: ${artist}`, licence, 'Wikimedia Commons'] : ['Photo: Wikimedia Commons', licence]).filter(Boolean).join(' · '),
      link: info.descriptionurl ?? null,
      source: 'wikimedia',
    });
    if (out.length >= max) break;
  }
  return out;
}

/** Commons photos taken nearby are only for sights: near a restaurant they would show the street. */
export const nearbyPhotosFit = (e: Pick<Entry, 'type'>) => mapGroup(e.type) === 'see';

/** Google's photos, with the photographer Google asks apps to show. */
export function googlePhotos(list: { uri: string; credit: string | null; creditUrl: string | null }[]): EntryPhoto[] {
  return list.map((p) => ({ uri: p.uri, credit: `Photo: ${p.credit ?? 'Google'} · Google`, link: p.creditUrl, source: 'google' }));
}
