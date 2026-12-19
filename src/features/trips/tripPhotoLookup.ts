// A picture for each trip on the Trips page, iPhone and website (change request 56): the iconic
// photo Wikidata gives the trip's name (a country such as "Vietnam") or else its first place with
// one (Toronto: its skyline with the CN Tower). Free Wikimedia Commons photos only, credited as the
// licence requires. Plain code plus one query; tested in tests/photos.test.ts.
import { useQuery } from '@tanstack/react-query';

import type { TripWithPlaces } from '@/data/models';
import { WIKI_HEADERS, wikiPhotosFrom, type EntryPhoto } from '@/features/travel/photos';

const API = 'format=json&formatversion=2&origin=*';
const enc = encodeURIComponent;

/** Names to try, in order: the trip's name, then its places in trip order (not "In flight"), each once. */
export function photoNames(trip: Pick<TripWithPlaces, 'name' | 'places'>): string[] {
  const places = [...trip.places].sort((a, b) => a.sort_order - b.sort_order).map((p) => p.name);
  return [trip.name, ...places].map((n) => n.trim()).filter((n, i, all) => n && !/^in flight$/i.test(n) && all.indexOf(n) === i);
}

export const articleUrl = (name: string) =>
  `https://en.wikipedia.org/w/api.php?action=query&titles=${enc(name)}&redirects=1&prop=pageprops&ppprop=wikibase_item%7Cdisambiguation&${API}`;
export const imageClaimUrl = (item: string) => `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${enc(item)}&property=P18&format=json&origin=*`;
export const fileUrl = (file: string) =>
  `https://commons.wikimedia.org/w/api.php?action=query&titles=${enc(`File:${file}`)}&prop=imageinfo&iiprop=url%7Cmime%7Cextmetadata&iiurlwidth=1200&${API}`;

/** The Wikidata item of the article with that name; null when there is none or it is a disambiguation page. */
export function itemFrom(json: unknown): string | null {
  const page = (json as { query?: { pages?: { missing?: boolean; pageprops?: { wikibase_item?: string; disambiguation?: string } }[] } })?.query?.pages?.[0];
  if (!page || page.missing || page.pageprops?.disambiguation !== undefined) return null;
  const item = page.pageprops?.wikibase_item;
  return item && /^Q\d+$/.test(item) ? item : null;
}

/** The file name of the item's main image (Wikidata's "image", P18). */
export function imageFileFrom(json: unknown): string | null {
  const claim = (json as { claims?: { P18?: { mainsnak?: { datavalue?: { value?: unknown } } }[] } })?.claims?.P18?.[0];
  const v = claim?.mainsnak?.datavalue?.value;
  return typeof v === 'string' && v ? v : null;
}

const getJson = async (url: string): Promise<unknown> => {
  const res = await fetch(url, { headers: WIKI_HEADERS });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};

async function findTripPhoto(names: string[]): Promise<EntryPhoto | null> {
  for (const name of names) {
    const item = itemFrom(await getJson(articleUrl(name)).catch(() => null));
    if (!item) continue;
    const file = imageFileFrom(await getJson(imageClaimUrl(item)).catch(() => null));
    if (!file) continue;
    const photo = wikiPhotosFrom(await getJson(fileUrl(file)).catch(() => null), 1)[0];
    if (photo) return photo;
  }
  return null;
}

/** Kept in the iPhone's offline copy (key 'tripphoto'); the image itself is cached on disk. */
export function useTripPhoto(trip: TripWithPlaces) {
  const names = photoNames(trip);
  return useQuery({
    queryKey: ['tripphoto', trip.id, names.join('|')],
    queryFn: () => findTripPhoto(names),
    staleTime: 30 * 24 * 60 * 60_000,
    retry: false,
  });
}
