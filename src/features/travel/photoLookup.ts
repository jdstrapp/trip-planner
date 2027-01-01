// Network lookups for entry photos, shared by the iPhone (usePhotos.ts, change request 55) and the
// website (useEntryPhotos.ts, change request 57). Wikimedia Commons first; Google's place photos
// through the app's maps service (no key in the app). The rules for matching and credits are in
// photos.ts.
import { placePhotos } from '@/data/maps';
import type { Entry } from '@/data/models';
import { articleAmong, articlePhotosUrl, commonsNearbyUrl, googlePhotos, matchingArticle, nearbyPhotosFit, roughly, WIKI_HEADERS, wikiNearbyUrl, wikiPhotosFrom, type EntryPhoto } from './photos';

const getJson = async (url: string): Promise<unknown> => {
  const res = await fetch(url, { headers: WIKI_HEADERS });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};

export const pinOf = (e: Entry) => (e.latitude != null && e.longitude != null && e.pin_status !== 'missing' ? { lat: e.latitude, lng: e.longitude } : null);

/** Free Wikimedia Commons photos of the entry; [] when it has no exact pin or nothing matches. */
export async function wikimediaPhotos(e: Entry): Promise<EntryPhoto[]> {
  const pin = pinOf(e);
  if (!pin) return [];
  const title = matchingArticle(await getJson(wikiNearbyUrl(pin.lat, pin.lng)), e);
  let photos: EntryPhoto[] = [];
  if (title) photos = wikiPhotosFrom(await getJson(articlePhotosUrl(title)));
  if (!photos.length && nearbyPhotosFit(e)) photos = wikiPhotosFrom(await getJson(commonsNearbyUrl(pin.lat, pin.lng)));
  return photos;
}

export type PlaceAsked = { name: string; local_name?: string | null; sources?: { url: string }[]; at: { lat: number; lng: number } | null };

/** Wikimedia photos of a place Claude named, or of the landmark at a pin: only from its own article. */
export async function photosOfPlace(q: PlaceAsked): Promise<EntryPhoto[]> {
  const names = [q.name, q.local_name];
  let title = articleAmong(q.sources ?? [], names);
  if (!title && q.at && q.name) {
    const p = roughly(q.at);
    title = matchingArticle(await getJson(wikiNearbyUrl(p.lat, p.lng)), { title: q.name, local_name: q.local_name ?? null });
  }
  return title ? wikiPhotosFrom(await getJson(articlePhotosUrl(title))) : [];
}

/** Commons photos taken within 50 m of a pin you dropped. They show what is around, not one place. */
export const photosNear = async (at: { lat: number; lng: number }): Promise<EntryPhoto[]> => wikiPhotosFrom(await getJson(commonsNearbyUrl(at.lat, at.lng)));

/** Google's photos of the place (shown, never stored; each one is billed to the Google Maps account). */
export const googlePlacePhotos = async (placeId: string): Promise<EntryPhoto[]> => googlePhotos(await placePhotos(placeId));
