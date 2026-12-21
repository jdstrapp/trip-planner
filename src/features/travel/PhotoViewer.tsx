// Full-screen photos (change request 63): a tapped photo opens on black. Pinch to zoom, swipe sideways
// to the next photo, X or a pull down to go back. The credit stays at the bottom and opens the
// photo's page.
import { Image } from 'expo-image';
import { useState } from 'react';
import { Linking, Modal, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { EntryPhoto } from './photos';
import { Tap } from './Tap';

export function PhotoViewer({ photos, start, onClose }: { photos: EntryPhoto[]; start: number | null; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(start ?? 0);
  const shown = photos[index];
  return (
    <Modal visible={start !== null} animationType="fade" presentationStyle="overFullScreen" transparent onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.back}>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          contentOffset={{ x: (start ?? 0) * width, y: 0 }}
          onMomentumScrollEnd={(ev) => setIndex(Math.round(ev.nativeEvent.contentOffset.x / width))}
        >
          {photos.map((p) => (
            <ScrollView
              key={p.uri}
              style={{ width, height }}
              contentContainerStyle={styles.page}
              maximumZoomScale={4}
              minimumZoomScale={1}
              centerContent
              alwaysBounceVertical
              showsVerticalScrollIndicator={false}
              showsHorizontalScrollIndicator={false}
              onScrollEndDrag={(ev) => {
                // A pull down at normal size closes the viewer.
                if ((ev.nativeEvent.zoomScale ?? 1) <= 1 && ev.nativeEvent.contentOffset.y < -90) onClose();
              }}
            >
              <Image
                source={{ uri: p.uri }}
                style={{ width, height }}
                contentFit="contain"
                cachePolicy={p.source === 'wikimedia' ? 'disk' : 'memory'}
                accessibilityLabel={p.credit}
              />
            </ScrollView>
          ))}
        </ScrollView>
        <Tap accessibilityRole="button" accessibilityLabel="Close photo" onPress={onClose} hitSlop={10} style={[styles.close, { top: insets.top + 8 }]}>
          <SymbolView name="xmark" size={18} tintColor="#FFFFFF" />
        </Tap>
        {shown ? (
          <View style={[styles.foot, { paddingBottom: insets.bottom + 10 }]}>
            {photos.length > 1 ? <Text style={styles.count}>{`${index + 1} of ${photos.length}`}</Text> : null}
            <Tap accessibilityRole="link" disabled={!shown.link} onPress={() => shown.link && void Linking.openURL(shown.link)}>
              <Text style={styles.credit} numberOfLines={2}>
                {shown.credit}
              </Text>
            </Tap>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  back: { flex: 1, backgroundColor: '#000000' },
  page: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  close: {
    position: 'absolute',
    right: 14,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(40,40,40,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 10, backgroundColor: 'rgba(0,0,0,0.55)', gap: 2 },
  count: { color: '#C9CED6', fontSize: 12 },
  credit: { color: '#FFFFFF', fontSize: 12 },
});
