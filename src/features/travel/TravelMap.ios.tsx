// iPhone map (V3.1): Google Maps, owner decision Dec 18, 2026. You (blue dot), tonight's hotel
// (H), the next entry (amber pin), numbered stops and nearby entries (grey dots with names).
// Hold the map to drop a pin.
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';

import type { TravelMapProps } from './mapTypes';
import { t } from './theme';
import { clusterMarks, labelShown, zoomOf } from './mapLayout';
import { fitPoints } from './travel';

// Night map without businesses, like the website's map style (business places hidden). By day:
// Google's standard map, with businesses hidden too (change request 34).
const DARK = [
  { elementType: 'geometry', stylers: [{ color: '#121821' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8793A3' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0B0E13' }] },
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  {
    featureType: 'poi',
    elementType: 'labels.icon',
    stylers: [{ visibility: 'off' }],
  },
  {
    featureType: 'poi.park',
    elementType: 'geometry',
    stylers: [{ color: '#15302A' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry',
    stylers: [{ color: '#273140' }],
  },
  {
    featureType: 'road',
    elementType: 'labels.icon',
    stylers: [{ visibility: 'off' }],
  },
  {
    featureType: 'transit',
    elementType: 'geometry',
    stylers: [{ color: '#1E2633' }],
  },
  {
    featureType: 'water',
    elementType: 'geometry',
    stylers: [{ color: '#14324A' }],
  },
];

const DAY = [
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
];

export function TravelMap({ marks, selectedId, dropped, fitKey, bottomInset, topInset = 100, onSelect, onDrop }: TravelMapProps) {
  const ref = useRef<MapView>(null);
  const [zoom, setZoom] = useState(12);
  // Follows the iPhone's Light/Dark setting; markers are redrawn when it changes.
  const scheme = useColorScheme() === 'light' ? 'light' : 'dark';

  // Frame the day's marks when the day or the filter changes. mapPadding already keeps the header
  // and the panel clear, so the edge padding is only a margin (adding the panel's height again
  // left no room and sent Google to a whole-continent view). One mark: a street-level view.
  useEffect(() => {
    const pts = fitPoints(
      marks.map((m) => m.at),
      marks.find((m) => m.kind === 'hotel')?.at ?? null,
    ).map((p) => ({ latitude: p.lat, longitude: p.lng }));
    if (!pts.length) return;
    const id = setTimeout(() => {
      if (pts.length === 1) ref.current?.animateCamera({ center: pts[0], zoom: 15 }, { duration: 300 });
      else
        ref.current?.fitToCoordinates(pts, {
          edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
          animated: true,
        });
    }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // Choosing an entry brings it to the middle, at street level if the map is zoomed far out.
  useEffect(() => {
    const m = marks.find((x) => x.id === selectedId);
    if (!m) return;
    void ref.current?.getCamera().then((c) =>
      ref.current?.animateCamera(
        {
          center: { latitude: m.at.lat, longitude: m.at.lng },
          zoom: Math.max(c.zoom ?? 15, 14),
        },
        { duration: 300 },
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // Names and clusters change only by whole zoom steps, so markers are not redrawn on every pan.
  const step = Math.floor(zoom);
  const { marks: shown, clusters } = clusterMarks(marks, step, selectedId);

  return (
    <MapView
      ref={ref}
      style={StyleSheet.absoluteFill}
      provider={PROVIDER_GOOGLE}
      customMapStyle={scheme === 'light' ? DAY : DARK}
      showsUserLocation
      showsMyLocationButton={false}
      showsCompass
      toolbarEnabled={false}
      mapPadding={{ top: topInset, right: 0, bottom: bottomInset, left: 0 }}
      onRegionChangeComplete={(r) => setZoom(zoomOf(r.longitudeDelta))}
      onLongPress={(e) =>
        onDrop({
          lat: e.nativeEvent.coordinate.latitude,
          lng: e.nativeEvent.coordinate.longitude,
        })
      }
    >
      {shown.map((m) => {
        const selected = m.id === selectedId;
        const label = labelShown(m, step, selectedId);
        return (
          <Marker
            // A new key redraws the marker when it is chosen or its name shows (markers are drawn once, for speed).
            key={`${m.id}-${selected ? 'on' : 'off'}-${label ? 'l' : 'n'}-${scheme}`}
            zIndex={selected ? 10 : m.kind === 'next' || m.kind === 'hotel' ? 2 : 1}
            coordinate={{ latitude: m.at.lat, longitude: m.at.lng }}
            onPress={() => onSelect(m.id)}
            anchor={{ x: 0.5, y: label ? 0.3 : 0.5 }}
            tracksViewChanges={false}
            accessibilityLabel={m.label}
          >
            {/* Drawn at its real size (a scaled pin was cropped by the marker's box). */}
            <View style={[styles.mark, selected && styles.markOn]}>
              {m.kind === 'hotel' ? (
                <View style={[styles.hotel, selected && styles.big, selected && styles.ring]}>
                  <Text style={styles.hotelText}>H</Text>
                </View>
              ) : m.kind === 'next' ? (
                <View style={[styles.next, selected && styles.big, selected && styles.ring]}>
                  <Text style={styles.nextText}>{m.number ?? '•'}</Text>
                </View>
              ) : m.kind === 'stop' ? (
                <View style={[styles.stop, selected && styles.big, selected && styles.ring]}>
                  <Text style={styles.stopText}>{m.number}</Text>
                </View>
              ) : (
                <View style={[styles.dot, selected && styles.dotOn, selected && styles.ring]} />
              )}
              {label ? (
                <Text style={[styles.label, selected && styles.labelOn]} numberOfLines={1}>
                  {m.label}
                </Text>
              ) : null}
            </View>
          </Marker>
        );
      })}
      {clusters.map((c) => (
        <Marker
          key={`${c.id}-${c.count}-${scheme}`}
          coordinate={{ latitude: c.at.lat, longitude: c.at.lng }}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={false}
          accessibilityLabel={`${c.count} places here, tap to zoom in`}
          onPress={() =>
            ref.current?.animateCamera(
              {
                center: { latitude: c.at.lat, longitude: c.at.lng },
                zoom: step + 2,
              },
              { duration: 300 },
            )
          }
        >
          <View style={styles.cluster}>
            <Text style={styles.clusterText}>{c.count}</Text>
          </View>
        </Marker>
      ))}
      {dropped ? <Marker coordinate={{ latitude: dropped.lat, longitude: dropped.lng }} pinColor="#1A73E8" accessibilityLabel="Dropped pin" /> : null}
    </MapView>
  );
}

const styles = StyleSheet.create({
  mark: { alignItems: 'center', width: 150, paddingTop: 4 },
  markOn: { width: 170 },
  big: { width: 38, height: 38, borderRadius: 19 },
  ring: { borderColor: t.blue, borderWidth: 4 },
  hotel: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: t.pin,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: t.onPin,
  },
  hotelText: { color: t.onPin, fontWeight: '800', fontSize: 14 },
  next: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: t.blue,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: t.onPin,
  },
  nextText: { color: t.onBlue, fontWeight: '800', fontSize: 13 },
  stop: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: t.panel,
    borderWidth: 2,
    borderColor: t.pin,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopText: { color: t.ink, fontWeight: '700', fontSize: 12 },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: t.grey,
    borderWidth: 2,
    borderColor: t.bg,
  },
  dotOn: { width: 26, height: 26, borderRadius: 13, backgroundColor: t.grey },
  label: {
    marginTop: 2,
    color: t.ink,
    fontSize: 11,
    fontWeight: '600',
    textShadowColor: t.panel,
    textShadowRadius: 3,
    textAlign: 'center',
  },
  labelOn: {
    color: t.blue,
    fontSize: 13,
    fontWeight: '800',
    backgroundColor: t.panel,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    overflow: 'hidden',
  },
  cluster: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: t.grey,
    borderWidth: 3,
    borderColor: t.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clusterText: { color: t.bg, fontWeight: '800', fontSize: 14 },
});
