// iPhone map (V3.1): Google Maps, owner decision Dec 18, 2026. You (blue dot), tonight's hotel
// (H), the next entry (amber pin), numbered stops and nearby entries (grey dots with names).
// Hold the map to drop a pin.
import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';

import type { TravelMapProps } from './mapTypes';
import { t } from './theme';

// Dark map without businesses, like the website's map style (business places hidden).
const DARK = [
  { elementType: 'geometry', stylers: [{ color: '#121821' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8793A3' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0B0E13' }] },
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#15302A' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#273140' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#1E2633' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#14324A' }] },
];

export function TravelMap({ marks, selectedId, dropped, fitKey, bottomInset, onSelect, onDrop }: TravelMapProps) {
  const ref = useRef<MapView>(null);

  // Fit the day's marks when the day changes.
  useEffect(() => {
    const pts = marks.map((m) => ({ latitude: m.at.lat, longitude: m.at.lng }));
    if (!pts.length) return;
    const id = setTimeout(() => ref.current?.fitToCoordinates(pts, { edgePadding: { top: 120, right: 50, bottom: bottomInset + 40, left: 50 }, animated: false }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // Choosing an entry pans the map to it at the current zoom.
  useEffect(() => {
    const m = marks.find((x) => x.id === selectedId);
    if (m) ref.current?.animateCamera({ center: { latitude: m.at.lat, longitude: m.at.lng } }, { duration: 300 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  return (
    <MapView
      ref={ref}
      style={StyleSheet.absoluteFill}
      provider={PROVIDER_GOOGLE}
      customMapStyle={DARK}
      showsUserLocation
      showsMyLocationButton={false}
      showsCompass
      toolbarEnabled={false}
      mapPadding={{ top: 100, right: 0, bottom: bottomInset, left: 0 }}
      onLongPress={(e) => onDrop({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude })}
    >
      {marks.map((m) => {
        const selected = m.id === selectedId;
        return (
          <Marker
            key={m.id}
            coordinate={{ latitude: m.at.lat, longitude: m.at.lng }}
            onPress={() => onSelect(m.id)}
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={false}
            accessibilityLabel={m.label}
          >
            <View style={styles.mark}>
              {m.kind === 'hotel' ? (
                <View style={[styles.hotel, selected && styles.ring]}>
                  <Text style={styles.hotelText}>H</Text>
                </View>
              ) : m.kind === 'next' ? (
                <View style={[styles.next, selected && styles.ring]}>
                  <Text style={styles.nextText}>{m.number ?? '•'}</Text>
                </View>
              ) : m.kind === 'stop' ? (
                <View style={[styles.stop, selected && styles.ring]}>
                  <Text style={styles.stopText}>{m.number}</Text>
                </View>
              ) : (
                <View style={[styles.dot, selected && styles.ring]} />
              )}
              <Text style={styles.label} numberOfLines={1}>
                {m.label}
              </Text>
            </View>
          </Marker>
        );
      })}
      {dropped ? (
        <Marker coordinate={{ latitude: dropped.lat, longitude: dropped.lng }} pinColor={t.blue} accessibilityLabel="Dropped pin" />
      ) : null}
    </MapView>
  );
}

const styles = StyleSheet.create({
  mark: { alignItems: 'center', maxWidth: 140 },
  ring: { borderColor: t.ink, borderWidth: 3 },
  hotel: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#1F8A8A', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF' },
  hotelText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  next: { width: 28, height: 28, borderRadius: 14, backgroundColor: t.amber, alignItems: 'center', justifyContent: 'center' },
  nextText: { color: '#201500', fontWeight: '800', fontSize: 13 },
  stop: { width: 26, height: 26, borderRadius: 13, backgroundColor: t.bg, borderWidth: 2, borderColor: t.amber, alignItems: 'center', justifyContent: 'center' },
  stopText: { color: t.amber, fontWeight: '700', fontSize: 12 },
  dot: { width: 14, height: 14, borderRadius: 7, backgroundColor: t.grey, borderWidth: 2, borderColor: t.bg },
  label: { marginTop: 2, color: t.ink, fontSize: 11, fontWeight: '600', textShadowColor: '#000', textShadowRadius: 3 },
});
