// Journal photos (owner, Dec 26, 2026): on this iPhone only. A smaller copy stays in the app, and a
// photo taken here also goes into the iPhone album "Trip Planner · <trip>", which Google Photos
// Backup uploads by itself. Nothing is sent to the trip's database.
import type { EntryPhoto } from '@/features/travel/photos';
import { Directory, File, Paths } from 'expo-file-system';
import { Album, Asset, requestPermissionsAsync } from 'expo-media-library';

import { albumName } from '@/domain/journal';
import { reduced, type Photo } from '@/features/capture/photo';

const folder = () => new Directory(Paths.document, 'journal');
const fileOf = (momentId: string) => new File(folder(), `${momentId}.jpg`);

/** The app's copy of a moment's photo, when it is on this phone. */
export function photoUri(momentId: string): string | null {
  const f = fileOf(momentId);
  return f.exists ? f.uri : null;
}

export async function keepPhoto(momentId: string, p: Photo): Promise<void> {
  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const to = fileOf(momentId);
  if (to.exists) to.delete();
  await new File(await reduced(p, 2000, 0.8)).move(to);
}

export function removePhoto(momentId: string): void {
  const f = fileOf(momentId);
  if (f.exists) f.delete();
}

/** A photo of yours as the photo rows show it, with its caption where others have a credit. */
export function ownPhoto(id: string, caption: string | null): EntryPhoto | null {
  const uri = photoUri(id);
  return uri ? { uri, credit: caption || 'Your photo', link: null, source: 'own' } : null;
}

/** Photos already put in the album, so one from What's here? saved in the journal is not added twice. */
const filed = new Map<string, Promise<'album' | 'library' | 'off'>>();
export function toAlbum(p: Photo, tripName: string): Promise<'album' | 'library' | 'off'> {
  const before = filed.get(p.uri);
  if (before) return before;
  const now = put(p, tripName);
  filed.set(p.uri, now);
  // Not kept: the next save tries again.
  void now.then(
    (r) => r === 'off' && filed.delete(p.uri),
    () => filed.delete(p.uri),
  );
  return now;
}

/**
 * Saves a photo taken here to the trip's iPhone album, full size. With access only to add photos
 * (or to some of them) it goes to the library without the album: Google Photos still backs it up.
 */
async function put(p: Photo, tripName: string): Promise<'album' | 'library' | 'off'> {
  const full = await requestPermissionsAsync();
  if (full.granted && full.accessPrivileges !== 'limited') {
    const title = albumName(tripName);
    const album = await Album.get(title);
    if (album) await Asset.create(p.uri, album);
    else await Album.create(title, [p.uri]);
    return 'album';
  }
  const add = full.granted ? full : await requestPermissionsAsync(true);
  if (!add.granted) return 'off';
  await Asset.create(p.uri);
  return 'library';
}
