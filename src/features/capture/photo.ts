// Taking or choosing a photo on the iPhone (V3.4). Used by What's this? and the journal.
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

export type Photo = { uri: string; width: number; height: number; exif: Record<string, unknown> | null; fromLibrary: boolean };

const one = (r: ImagePicker.ImagePickerResult, fromLibrary: boolean): Photo | null => {
  const a = r.canceled ? null : r.assets[0];
  return a ? { uri: a.uri, width: a.width, height: a.height, exif: (a.exif as Record<string, unknown> | null) ?? null, fromLibrary } : null;
};

/** The iPhone's camera. Null when cancelled; an error in plain words when the camera is off for this app. */
export async function takePhoto(): Promise<Photo | null> {
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  if (!granted) throw new Error('The camera is off for Trip Planner. Turn it on in the iPhone Settings app, under Trip Planner.');
  return one(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9, exif: true }), false);
}

/** One photo from the library (the iPhone's own picker: the app sees only the photo chosen). */
export async function choosePhoto(): Promise<Photo | null> {
  return one(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, exif: true }), true);
}

/** A smaller JPEG copy, its longest side at most `side` points. */
export async function reduced(p: Pick<Photo, 'uri' | 'width' | 'height'>, side: number, compress = 0.7): Promise<string> {
  const work = ImageManipulator.manipulate(p.uri);
  if (Math.max(p.width, p.height) > side) work.resize(p.width >= p.height ? { width: side } : { height: side });
  const image = await work.renderAsync();
  return (await image.saveAsync({ format: SaveFormat.JPEG, compress })).uri;
}

/** The photo as Claude gets it: at most 1,400 pixels a side, without its location data. */
export async function forClaude(p: Pick<Photo, 'uri' | 'width' | 'height'>): Promise<string> {
  return new File(await reduced(p, 1400)).base64();
}
