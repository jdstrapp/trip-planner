// Photos on the website's entry details (change request 57, owner Dec 19, 2026: "same approach" as
// the iPhone's, change request 55). Free Wikimedia Commons photos first, then Google's place photos
// unless turned off in Account and preferences (each Google photo is billed to the Google Maps
// account; shown, never stored). Each photo is credited; the credit opens the photo's page.
// Nothing shows when there are no photos or a lookup fails.
import { useQuery } from '@tanstack/react-query';
import { Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useProfile } from '@/data/hooks';
import type { Entry } from '@/data/models';
import { mapTarget } from '@/features/entries/facts';
import { googlePlacePhotos, pinOf, wikimediaPhotos } from '@/features/travel/photoLookup';
import { colors, font, space } from '@/theme/tokens';

const DAY = 24 * 60 * 60_000;

function useEntryPhotos(e: Entry) {
  const profile = useProfile();
  const google = profile.data?.ui_preferences?.google_photos !== 'off';
  const placeId = mapTarget(e).placeId ?? null;
  const wiki = useQuery({
    queryKey: ['wikiphotos', e.id],
    enabled: !!pinOf(e),
    staleTime: 30 * DAY,
    retry: false,
    queryFn: () => wikimediaPhotos(e).catch(() => []),
  });
  const goo = useQuery({
    queryKey: ['gphotos', e.id, 'web'],
    enabled: !!placeId && google && !!profile.data,
    staleTime: DAY,
    retry: false,
    queryFn: () => googlePlacePhotos(placeId!).catch(() => []),
  });
  return [...(wiki.data ?? []), ...(google ? (goo.data ?? []) : [])].slice(0, 8);
}

export function EntryPhotos({ entry }: { entry: Entry }) {
  const photos = useEntryPhotos(entry);
  if (!photos.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.row} accessibilityLabel={`${photos.length} photos of ${entry.title}`}>
      {photos.map((p) => (
        <View key={p.uri} style={styles.card}>
          <Image source={{ uri: p.uri }} style={styles.photo} resizeMode="cover" accessible={false} />
          <Pressable accessibilityRole="link" disabled={!p.link} onPress={() => p.link && void Linking.openURL(p.link)} {...({ title: p.credit } as object)}>
            <Text style={styles.credit} numberOfLines={1}>
              {p.credit}
            </Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: space.sm, paddingBottom: 4 },
  card: { width: 200, gap: 2 },
  photo: { width: 200, height: 134, borderRadius: 8, backgroundColor: colors.hover },
  credit: { fontFamily: font.family, fontSize: 11, color: colors.mute },
});
