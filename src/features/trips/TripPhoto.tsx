// The trip's picture at the top of its card on the Trips page, with its credit (change request 56).
import { Image } from 'expo-image';
import { Linking, Pressable, StyleSheet, Text, View, type ColorValue } from 'react-native';

import type { TripWithPlaces } from '@/data/models';
import { useTripPhoto } from './tripPhotoLookup';

export function TripPhoto({ trip, height = 140, creditColor }: { trip: TripWithPlaces; height?: number; creditColor: ColorValue }) {
  const photo = useTripPhoto(trip).data;
  if (!photo) return null;
  return (
    <View style={styles.wrap}>
      <Image source={{ uri: photo.uri }} style={[styles.photo, { height }]} contentFit="cover" cachePolicy="disk" transition={150} accessible={false} />
      <Pressable accessibilityRole="link" disabled={!photo.link} onPress={() => photo.link && void Linking.openURL(photo.link)}>
        <Text style={[styles.credit, { color: creditColor }]} numberOfLines={1}>
          {photo.credit}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 3 },
  photo: { width: '100%', borderRadius: 8 },
  credit: { fontSize: 11 },
});
