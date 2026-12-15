// Google map for the website (Phase 5): numbered pins and route lines. Loads Google's map script
// only when a map is first shown (lazy). Uses the site-locked browser key and Advanced Markers
// (the current marker API; the older google.maps.Marker is deprecated).
/// <reference types="google.maps" />
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { publicConfig } from '@/config/env';
import { colors, font, grey, space, teal } from '@/theme/tokens';
import type { MapLine, MapPoint, TripMapProps } from './tripMapTypes';

export type { MapLine, MapPoint, TripMapProps } from './tripMapTypes';

let loading: Promise<void> | null = null;
let authFailed = false;

function loadGoogleMaps(key: string): Promise<void> {
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    const w = window as unknown as Record<string, unknown>;
    w.__tripMapsReady = () => resolve();
    // Google calls this when the key is refused (wrong site, API not allowed, billing off).
    w.gm_authFailure = () => {
      authFailed = true;
      window.dispatchEvent(new Event('trip-maps-auth-failed'));
    };
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=__tripMapsReady`;
    s.async = true;
    s.onerror = () => {
      loading = null;
      reject(new Error('The map did not load. Check the connection and try again.'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * The look of one pin (the key under each map explains it): hotels filled teal with H, stops
 * white with their number, airports white with a plane; approximate pins dashed grey; the
 * selected entry has a ring. Hotels and airports carry their name beside the pin.
 */
function pinElement(p: MapPoint): HTMLElement {
  const wrap = document.createElement('div');
  // The marker's anchor is the bottom middle of this box: shift it down by half so the dot is
  // centred on the place. The name hangs to the right without moving the dot.
  Object.assign(wrap.style, { position: 'relative', cursor: 'pointer', transform: 'translateY(50%)' });
  const dot = document.createElement('div');
  const hotel = p.kind === 'hotel';
  const small = p.kind === 'small';
  const size = small ? (p.selected ? 16 : 12) : p.selected ? 30 : 24;
  Object.assign(dot.style, {
    width: `${size}px`,
    height: `${size}px`,
    flex: '0 0 auto',
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    font: `700 ${p.selected ? 13 : 12}px ${font.family}`,
    color: hotel ? '#ffffff' : p.color ?? teal[800],
    background: hotel ? teal[700] : '#ffffff',
    border: `2px ${p.approximate ? 'dashed' : 'solid'} ${p.approximate ? grey[500] : hotel ? teal[700] : p.color ?? teal[700]}`,
    opacity: p.approximate ? '0.85' : '1',
    boxShadow: p.selected ? `0 0 0 4px ${teal[200]}` : '0 1px 3px rgba(0,0,0,0.3)',
  });
  if (small) Object.assign(dot.style, { borderColor: p.approximate ? grey[500] : p.color ?? teal[600], boxShadow: p.selected ? `0 0 0 4px ${teal[200]}` : '0 1px 2px rgba(0,0,0,0.25)' });
  if (!small) dot.textContent = p.mark;
  wrap.appendChild(dot);
  if (p.label) {
    const name = document.createElement('div');
    Object.assign(name.style, {
      position: 'absolute',
      left: `${size + 4}px`,
      top: '50%',
      transform: 'translateY(-50%)',
      font: `600 ${small ? 10 : 11}px ${font.family}`,
      color: grey[800],
      background: 'rgba(255,255,255,0.92)',
      border: `1px solid ${grey[300]}`,
      borderRadius: '4px',
      padding: '1px 4px',
      whiteSpace: 'nowrap',
      maxWidth: '180px',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    });
    name.textContent = p.label;
    wrap.appendChild(name);
  }
  wrap.title = p.approximate ? `${p.title} (approximate pin)` : p.title;
  return wrap;
}

/** Street level: a tap on an entry zooms in at least this far (owner, Dec 15, 2026). */
const STREET_ZOOM = 16;

export function TripMap({ points, lines = [], onSelect, height = 280, label, region, fitKey, focus }: TripMapProps) {
  const box = useRef<ComponentRef<typeof View>>(null);
  const map = useRef<google.maps.Map | null>(null);
  const drawn = useRef<{ markers: google.maps.marker.AdvancedMarkerElement[]; lines: google.maps.Polyline[] }>({ markers: [], lines: [] });
  const [ready, setReady] = useState(false);
  /** What the view was last fitted to. */
  const fitted = useRef<string | null>(null);
  const [problem, setProblem] = useState<string | null>(publicConfig.mapsBrowserKey ? null : 'Maps are not set up on this site yet.');
  const select = useRef(onSelect);
  useEffect(() => {
    select.current = onSelect;
  });

  // Load Google's script and create the map once.
  useEffect(() => {
    if (!publicConfig.mapsBrowserKey) return;
    let live = true;
    const onAuth = () => live && setProblem('Google refused the map key for this site.');
    window.addEventListener('trip-maps-auth-failed', onAuth);
    if (authFailed) onAuth();
    loadGoogleMaps(publicConfig.mapsBrowserKey)
      .then(async () => {
        const { Map } = (await google.maps.importLibrary('maps')) as google.maps.MapsLibrary;
        await google.maps.importLibrary('marker');
        await google.maps.importLibrary('geometry');
        const node = box.current as unknown as HTMLElement | null;
        if (!live || !node) return;
        map.current = new Map(node, {
          mapId: publicConfig.mapsMapId,
          center: { lat: 0, lng: 0 },
          zoom: 2,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: true,
          // Bottom right, with the zoom buttons: the app's own buttons use the top right corner.
          fullscreenControlOptions: { position: google.maps.ControlPosition.RIGHT_BOTTOM },
          clickableIcons: false,
          gestureHandling: 'cooperative',
        });
        setReady(true);
      })
      .catch((e: Error) => live && setProblem(e.message));
    return () => {
      live = false;
      window.removeEventListener('trip-maps-auth-failed', onAuth);
    };
  }, []);

  // Draw pins and lines whenever they change, and fit the view to them.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    for (const mk of drawn.current.markers) mk.map = null;
    for (const ln of drawn.current.lines) ln.setMap(null);
    drawn.current = { markers: [], lines: [] };
    for (const p of points) {
      const mk = new google.maps.marker.AdvancedMarkerElement({
        map: m,
        position: { lat: p.lat, lng: p.lng },
        content: pinElement(p),
        title: p.title,
        zIndex: p.selected ? 1000 : p.kind === 'small' ? 5 : p.kind === 'hotel' ? 10 : 100,
        gmpClickable: true,
      });
      mk.addListener('gmp-click', () => select.current?.(p.id));
      drawn.current.markers.push(mk);
    }
    for (const l of lines) drawn.current.lines.push(drawLine(m, l));
    // Only a change in what is on the map refits it; choosing an entry is the focus step below.
    const view = points.length ? points : region ?? [];
    // A fit with no pins (still loading, or all filtered out) is redone once pins appear.
    const sig = fitKey !== undefined ? `${fitKey}#${points.length ? 'pins' : 'none'}` : `${view.map((v) => `${v.lat.toFixed(5)},${v.lng.toFixed(5)}`).join('|')}#${points.length}`;
    if (sig === fitted.current || (fitKey !== undefined && fitted.current === `${fitKey}#pins`)) return;
    fitted.current = sig;
    if (view.length === 1) {
      m.setCenter({ lat: view[0].lat, lng: view[0].lng });
      m.setZoom(points.length ? 15 : 11);
    } else if (view.length > 1) {
      const b = new google.maps.LatLngBounds();
      for (const v of view) b.extend({ lat: v.lat, lng: v.lng });
      m.fitBounds(b, 40);
    }
  }, [ready, points, lines, region, fitKey]);

  // A tap on an entry centres its pin, even after the owner has panned away, and zooms in to
  // street level only when the map is zoomed out further; a closer zoom is kept (owner, Dec 15, 2026).
  const sel = points.find((p) => p.selected);
  const token = sel ? `${focus ?? sel.id}@${sel.lat},${sel.lng}` : null;
  const focused = useRef<string | null>(null);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !sel || !token || token === focused.current) return;
    focused.current = token;
    m.panTo({ lat: sel.lat, lng: sel.lng });
    if ((m.getZoom() ?? 0) < STREET_ZOOM) m.setZoom(STREET_ZOOM);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, token]);

  return (
    <View style={[styles.wrap, { height }]} accessibilityLabel={label}>
      <View ref={box} style={StyleSheet.absoluteFill} />
      {problem ? (
        <View style={styles.cover}>
          <Text style={styles.coverText}>{problem}</Text>
        </View>
      ) : !ready ? (
        <View style={styles.cover} pointerEvents="none">
          <Text style={styles.coverText}>Loading map…</Text>
        </View>
      ) : null}
    </View>
  );
}

function drawLine(m: google.maps.Map, l: MapLine): google.maps.Polyline {
  const path = l.encoded ? google.maps.geometry.encoding.decodePath(l.encoded) : (l.path ?? []).map((p) => new google.maps.LatLng(p.lat, p.lng));
  // Straight lines (no route known) are dashed so they never look like a real road.
  const dashed = !l.encoded;
  return new google.maps.Polyline({
    map: m,
    path,
    geodesic: dashed,
    strokeColor: teal[500],
    strokeOpacity: dashed ? 0 : 0.85,
    strokeWeight: 4,
    icons: dashed ? [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.8, strokeColor: teal[500], scale: 3 }, offset: '0', repeat: '14px' }] : undefined,
  });
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: colors.line, backgroundColor: grey[100] },
  cover: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: space.lg },
  coverText: { fontFamily: font.family, fontSize: 13, color: colors.mute, textAlign: 'center' },
});
