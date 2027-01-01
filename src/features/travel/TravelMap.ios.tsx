// iPhone map (V3.1): Google Maps, owner decision Dec 18, 2026. You (blue dot), tonight's hotel
// (H), the next entry (amber pin), numbered stops and nearby entries (grey dots with names).
// Hold the map to drop a pin. A compass always shows where north is (tap it to turn north up),
// and the location button centres the map on you (change requests 60 and 61). The compass is a
// red arrow that points to real north as the phone turns, like a hand-held compass, whatever the
// map does (70); a tap turns north up, a second tap makes the map turn with you (64).
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, Text, useColorScheme, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";

import type { TravelMapProps } from "./mapTypes";
import { GlassButton } from "./Glass";
import { t } from "./theme";
import { clusterMarks, labelShown, zoomOf } from "./mapLayout";
import { fitPoints } from "./travel";
import { compassTap, northOnScreen, type CompassMode } from "./compass";
import { useFacing } from "./useFacing";

// Night map without businesses, like the website's map style (business places hidden). By day:
// Google's standard map, with businesses hidden too (change request 34).
const DARK = [
  { elementType: "geometry", stylers: [{ color: "#121821" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#8793A3" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#0B0E13" }] },
  { featureType: "poi.business", stylers: [{ visibility: "off" }] },
  {
    featureType: "poi",
    elementType: "labels.icon",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: "#15302A" }],
  },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: "#273140" }],
  },
  {
    featureType: "road",
    elementType: "labels.icon",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "transit",
    elementType: "geometry",
    stylers: [{ color: "#1E2633" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#14324A" }],
  },
];

const DAY = [
  { featureType: "poi.business", stylers: [{ visibility: "off" }] },
  {
    featureType: "poi",
    elementType: "labels.icon",
    stylers: [{ visibility: "off" }],
  },
];

export function TravelMap({
  marks,
  selectedId,
  dropped,
  fitKey,
  bottomInset,
  topInset = 100,
  you = null,
  onSelect,
  onDrop,
  onWhatsThis,
  onJournal,
}: TravelMapProps) {
  const ref = useRef<MapView>(null);
  const [zoom, setZoom] = useState(12);
  // The map's rotation in degrees (0 = north up), for the compass needle.
  const [heading, setHeading] = useState(0);
  const readHeading = () =>
    void ref.current?.getCamera().then((c) => {
      const h = Math.round(c.heading ?? 0);
      setHeading((old) => (old === h ? old : h));
    });
  // Follow mode turns the map with the phone (change request 64); moving the map by hand ends it.
  const [mode, setMode] = useState<CompassMode>("free");
  // Starts once location is allowed (the heading needs the same permission).
  const facing = useFacing(you !== null);
  useEffect(() => {
    if (mode !== "follow" || facing === null) return;
    ref.current?.animateCamera({ heading: facing }, { duration: 200 });
  }, [mode, facing]);
  const tapCompass = () => {
    const next = compassTap(mode, heading);
    setMode(next.mode);
    if (next.northUp)
      ref.current?.animateCamera({ heading: 0 }, { duration: 300 });
    else if (facing !== null)
      ref.current?.animateCamera({ heading: facing }, { duration: 300 });
  };
  const centreOnMe = () => {
    if (!you) {
      Alert.alert(
        "Location not available",
        "Allow location for Trip Planner in the iPhone Settings app: Settings > Trip Planner > Location.",
      );
      return;
    }
    void ref.current
      ?.getCamera()
      .then((c) =>
        ref.current?.animateCamera(
          {
            center: { latitude: you.lat, longitude: you.lng },
            zoom: Math.max(c.zoom ?? 15, 15),
          },
          { duration: 300 },
        ),
      );
  };
  // Follows the iPhone's Light/Dark setting; markers are redrawn when it changes.
  const scheme = useColorScheme() === "light" ? "light" : "dark";

  const chosenAt = useRef<{ latitude: number; longitude: number } | null>(null);
  useEffect(() => {
    const m = marks.find((x) => x.id === selectedId);
    chosenAt.current = m ? { latitude: m.at.lat, longitude: m.at.lng } : null;
  }, [marks, selectedId]);

  // Frame the day's marks when the day or the filter changes. mapPadding already keeps the header
  // and the panel clear, so the edge padding is only a margin (adding the panel's height again
  // left no room and sent Google to a whole-continent view). One mark: a street-level view.
  useEffect(() => {
    const pts = fitPoints(
      marks.map((m) => m.at),
      marks.find((m) => m.kind === "hotel")?.at ?? null,
    ).map((p) => ({ latitude: p.lat, longitude: p.lng }));
    if (!pts.length) return;
    const id = setTimeout(() => {
      // An entry opened from outside (Show it, the widget) stays in the middle.
      if (chosenAt.current)
        ref.current?.animateCamera(
          { center: chosenAt.current, zoom: 15 },
          { duration: 300 },
        );
      else if (pts.length === 1)
        ref.current?.animateCamera(
          { center: pts[0], zoom: 15 },
          { duration: 300 },
        );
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
    <View style={StyleSheet.absoluteFill}>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        provider={PROVIDER_GOOGLE}
        customMapStyle={scheme === "light" ? DAY : DARK}
        showsUserLocation
        showsMyLocationButton={false}
        showsCompass={false}
        toolbarEnabled={false}
        mapPadding={{ top: topInset, right: 0, bottom: bottomInset, left: 0 }}
        onRegionChange={readHeading}
        onPanDrag={() => mode === "follow" && setMode("free")}
        onRegionChangeComplete={(r) => {
          setZoom(zoomOf(r.longitudeDelta));
          readHeading();
        }}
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
              key={`${m.id}-${selected ? "on" : "off"}-${label ? "l" : "n"}-${scheme}`}
              zIndex={
                selected ? 10 : m.kind === "next" || m.kind === "hotel" ? 2 : 1
              }
              coordinate={{ latitude: m.at.lat, longitude: m.at.lng }}
              onPress={() => onSelect(m.id)}
              anchor={{ x: 0.5, y: label ? 0.3 : 0.5 }}
              tracksViewChanges={false}
              accessibilityLabel={m.label}
            >
              {/* Drawn at its real size (a scaled pin was cropped by the marker's box). */}
              <View style={[styles.mark, selected && styles.markOn]}>
                {m.kind === "hotel" ? (
                  <View
                    style={[
                      styles.hotel,
                      selected && styles.big,
                      selected && styles.ring,
                    ]}
                  >
                    <Text style={styles.hotelText}>H</Text>
                  </View>
                ) : m.kind === "next" ? (
                  <View
                    style={[
                      styles.next,
                      selected && styles.big,
                      selected && styles.ring,
                    ]}
                  >
                    <Text style={styles.nextText}>{m.number ?? "•"}</Text>
                  </View>
                ) : m.kind === "stop" ? (
                  <View
                    style={[
                      styles.stop,
                      selected && styles.big,
                      selected && styles.ring,
                    ]}
                  >
                    <Text style={styles.stopText}>{m.number}</Text>
                  </View>
                ) : (
                  <View
                    style={[
                      styles.dot,
                      selected && styles.dotOn,
                      selected && styles.ring,
                    ]}
                  />
                )}
                {label ? (
                  <Text
                    style={[styles.label, selected && styles.labelOn]}
                    numberOfLines={1}
                  >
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
        {dropped ? (
          <Marker
            coordinate={{ latitude: dropped.lat, longitude: dropped.lng }}
            pinColor="#1A73E8"
            accessibilityLabel="Dropped pin"
          />
        ) : null}
      </MapView>
      <GlassButton
        accessibilityRole="button"
        accessibilityLabel={
          mode === "follow"
            ? "Compass. The map turns with you. Tap for north up"
            : heading
              ? `Compass. Map turned ${heading} degrees. Tap for north up`
              : "Compass. North is up. Tap to turn the map with you"
        }
        onPress={tapCompass}
        hitSlop={8}
        style={[styles.at, { top: topInset + 10 }]}
        glass={[styles.round, mode === "follow" && styles.compassOn]}
      >
        {/* Real north on the screen: from the phone's compass, else the map's north. */}
        <View
          style={{
            transform: [{ rotate: `${northOnScreen(facing, heading)}deg` }],
          }}
        >
          <SymbolView name="location.north.fill" size={22} tintColor={t.red} />
        </View>
      </GlassButton>
      {onJournal ? (
        <GlassButton
          accessibilityRole="button"
          accessibilityLabel="Add to journal"
          onPress={onJournal}
          style={[styles.at, { bottom: bottomInset + 126 }]}
          glass={styles.named}
        >
          <View>
            <SymbolView name="book.closed" size={20} tintColor={t.ink} />
            <View style={styles.plus}>
              <SymbolView
                name="plus.circle.fill"
                size={12}
                tintColor={t.blue}
              />
            </View>
          </View>
          <Text style={styles.name} maxFontSizeMultiplier={1.2}>
            Add to journal
          </Text>
        </GlassButton>
      ) : null}
      {onWhatsThis ? (
        <GlassButton
          accessibilityRole="button"
          accessibilityLabel="What's here?"
          accessibilityHint="Ask Claude about this place or a photo"
          onPress={onWhatsThis}
          style={[styles.at, { bottom: bottomInset + 66 }]}
          glass={styles.named}
        >
          <SymbolView name="camera.viewfinder" size={20} tintColor={t.ink} />
          <Text style={styles.name} maxFontSizeMultiplier={1.2}>
            {"What's here?"}
          </Text>
        </GlassButton>
      ) : null}
      <GlassButton
        accessibilityRole="button"
        accessibilityLabel="Centre the map on where you are"
        onPress={centreOnMe}
        hitSlop={8}
        style={[styles.at, { bottom: bottomInset + 12 }]}
        glass={styles.round}
      >
        <SymbolView
          name={you ? "location.fill" : "location.slash"}
          size={20}
          tintColor={you ? t.blue : t.sub}
        />
      </GlassButton>
    </View>
  );
}

const styles = StyleSheet.create({
  at: { position: "absolute", right: 12 },
  round: { width: 44, height: 44, borderRadius: 22 },
  named: { width: 92, height: 52, borderRadius: 18 },
  name: { color: t.ink, fontSize: 11, fontWeight: "600", marginTop: 2 },
  plus: { position: "absolute", right: -7, bottom: -3 },
  compassOn: { borderColor: t.blue, borderWidth: 2 },
  mark: { alignItems: "center", width: 150, paddingTop: 4 },
  markOn: { width: 170 },
  big: { width: 38, height: 38, borderRadius: 19 },
  ring: { borderColor: t.blue, borderWidth: 4 },
  hotel: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: t.pin,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: t.onPin,
  },
  hotelText: { color: t.onPin, fontWeight: "800", fontSize: 14 },
  next: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: t.blue,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: t.onPin,
  },
  nextText: { color: t.onBlue, fontWeight: "800", fontSize: 13 },
  stop: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: t.panel,
    borderWidth: 2,
    borderColor: t.pin,
    alignItems: "center",
    justifyContent: "center",
  },
  stopText: { color: t.ink, fontWeight: "700", fontSize: 12 },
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
    fontWeight: "600",
    textShadowColor: t.panel,
    textShadowRadius: 3,
    textAlign: "center",
  },
  labelOn: {
    color: t.blue,
    fontSize: 13,
    fontWeight: "800",
    backgroundColor: t.panel,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    overflow: "hidden",
  },
  cluster: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: t.grey,
    borderWidth: 3,
    borderColor: t.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  clusterText: { color: t.bg, fontWeight: "800", fontSize: 14 },
});
