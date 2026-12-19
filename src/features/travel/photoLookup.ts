// Network lookups for entry photos, shared by the iPhone (usePhotos.ts, change request 55) and the
// website (useEntryPhotos.ts, change request 57). Wikimedia Commons first; Google's place photos
// through the app's maps service (no key in the app). The rules for matching and credits are in
// photos.ts.
import { placePhotos } from '@/data/maps';
import type { Entry } from '@/data/models';
import { articlePhotosUrl, commonsNearbyUrl, googlePhotos, matchingArticle, nearbyPhotosFit, WIKI_HEADERS, wikiNearbyUrl, wikiPhotosFrom, type EntryPhoto } from './photos';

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

/** Google's photos of the place (shown, never stored; each one is billed to the Google Maps account). */
export const googlePlacePhotos = async (placeId: string): Promise<EntryPhoto[]> => googlePhotos(await placePhotos(placeId));
