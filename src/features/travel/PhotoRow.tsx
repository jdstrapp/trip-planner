// A small row of photos on the entry details (change request 55), each with its credit under it;
// tapping the credit opens the photo's page. Nothing shows when there are no photos. Wikimedia
// images come from the phone's disk when offline; Google's are shown, never stored. Tapping a
// photo opens it full screen (change request 63).
import { Image } from 'expo-image';
import { useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Entry } from '@/data/models';
import type { TravelSettings } from './settings';
import { sidewaysRowTouch } from './swipe';
import { t } from './theme';
import { Tap } from './Tap';
import type { EntryPhoto } from './photos';
import { usePhotos } from './usePhotos';
import { PhotoViewer } from './PhotoViewer';

/** An entry's photos: yours first (change request 104), then Wikimedia's and Google's. */
export function PhotoRow({ entry, setting, own = [] }: { entry: Entry; setting: TravelSettings['googlePhotos']; own?: EntryPhoto[] }) {
  const found = usePhotos(entry, setting);
  return <PhotoStrip photos={[...own, ...found]} name={entry.title} />;
}

export function PhotoStrip({ photos, name }: { photos: EntryPhoto[]; name: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!photos.length) return null;
  return (
    // The row keeps its own sideways swipe; the entry's back swipe works elsewhere (58).
    <View {...sidewaysRowTouch}>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} accessibilityLabel={`${photos.length} ${photos.length === 1 ? 'photo' : 'photos'} of ${name}`}>
      {photos.map((p, i) => (
        <View key={p.uri} style={styles.card}>
          <Tap accessibilityRole="imagebutton" accessibilityLabel={`Photo ${i + 1}, open full screen`} onPress={() => setOpen(i)}>
            <Image source={{ uri: p.uri }} style={styles.photo} contentFit="cover" cachePolicy={p.source === 'wikimedia' ? 'disk' : 'memory'} transition={150} accessible={false} />
          </Tap>
          <Tap accessibilityRole="link" disabled={!p.link} onPress={() => p.link && void Linking.openURL(p.link)} hitSlop={4}>
            <Text style={styles.credit} numberOfLines={1}>
              {p.credit}
            </Text>
          </Tap>
        </View>
      ))}
    </ScrollView>
    {open !== null ? <PhotoViewer photos={photos} start={open} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: 10 },
  card: { width: 220, gap: 3 },
  photo: { width: 220, height: 150, borderRadius: 12, backgroundColor: t.chip },
  credit: { color: t.mute, fontSize: 11 },
});
