// A small row of photos on the entry details (change request 55), each with its credit under it;
// tapping the credit opens the photo's page. Nothing shows when there are no photos.
import { Image, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Entry } from '@/data/models';
import type { TravelSettings } from './settings';
import { t } from './theme';
import { Tap } from './Tap';
import { usePhotos } from './usePhotos';

export function PhotoRow({ entry, setting }: { entry: Entry; setting: TravelSettings['googlePhotos'] }) {
  const photos = usePhotos(entry, setting).data ?? [];
  if (!photos.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} accessibilityLabel={`${photos.length} photos of ${entry.title}`}>
      {photos.map((p) => (
        <View key={p.uri} style={styles.card}>
          <Image source={{ uri: p.uri }} style={styles.photo} resizeMode="cover" accessibilityIgnoresInvertColors accessible={false} />
          <Tap accessibilityRole="link" disabled={!p.link} onPress={() => p.link && void Linking.openURL(p.link)} hitSlop={4}>
            <Text style={styles.credit} numberOfLines={1}>
              {p.credit}
            </Text>
          </Tap>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: 10 },
  card: { width: 220, gap: 3 },
  photo: { width: 220, height: 150, borderRadius: 12, backgroundColor: t.chip },
  credit: { color: t.mute, fontSize: 11 },
});
