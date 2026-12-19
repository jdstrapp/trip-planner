// The directions box (V3.2, change request 31): opened by a row's Directions button or a dropped
// pin. The place, its closing time (amber when it closes within an hour of arriving, red when
// closed by then), Walk, Transit, Car and Ride with icons and times, Ask the way, copy the
// address. The maps app is the one chosen in Settings (owner, Dec 18, 2026). Opening a maps or ride app never books anything.
import * as Clipboard from 'expo-clipboard';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Animated, Linking, Modal, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { OpeningHours } from '@/domain/hours';
import { DriverCard, type DriverText } from './DriverCard';
import { openApp } from './getThere';
import { APP_NAMES, type DirectionsApp, type TravelSettings } from './settings';
import { useReduceMotion } from './a11y';
import { t } from './theme';
import { closingAlert, MODE_ICON, directionsApps, distanceLabel, hoursText, rideApps, shortDuration, type Dest, type LatLng, type TravelChoice } from './travel';
import { usualMode, useTravelTimes } from './useTravelTimes';
import { Tap } from './Tap';

export type BoxTarget = { name: string; dest: Dest; hours: OpeningHours | null; copyText: string; driver: DriverText | null; metres: number | null };

const MODES = [
  { mode: 'walk', label: 'Walk', icon: MODE_ICON.walk, g: 'walking' },
  { mode: 'transit', label: 'Transit', icon: MODE_ICON.transit, g: 'transit' },
  { mode: 'drive', label: 'Car', icon: MODE_ICON.drive, g: 'driving' },
] as const;

const APP_INDEX: Record<DirectionsApp, number> = { google: 0, apple: 1, waze: 2 };

export function DirectionsBox({
  target,
  origin,
  country,
  isToday,
  weekday,
  nowTime,
  settings,
  onMode,
  onClose,
}: {
  target: BoxTarget | null;
  origin: LatLng | null;
  country: string | null;
  isToday: boolean;
  weekday: number;
  nowTime: string;
  settings: TravelSettings;
  /** The way of getting there just chosen (change request 41). */
  onMode?: (mode: TravelChoice) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const dest = target?.dest;
  const pin = dest && dest.lat != null && dest.lng != null ? { lat: dest.lat, lng: dest.lng } : null;
  const times = useTravelTimes(origin, pin);
  const usual = usualMode(times.data);
  const [driver, setDriver] = useState<DriverText | null>(null);
  // Swipe down to close (HIG, Sheets: "Support swiping to dismiss a sheet").
  const [drag] = useState(() => new Animated.Value(0));
  const reduceMotion = useReduceMotion();
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dy > 10 && g.dy > Math.abs(g.dx) * 1.5,
        onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_e, g) => {
          if (g.dy > 90 || g.vy > 0.8) onClose();
          Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [drag, onClose],
  );
  if (!target || !dest) return null;

  const closing = isToday ? closingAlert(target.hours, weekday, nowTime, usual?.minutes ?? null) : null;
  const dayHours = !isToday ? hoursText(target.hours, weekday) : null;
  const rides = pin ? rideApps(country, { ...pin, name: target.name }) : [];
  const go = (g: 'walking' | 'transit' | 'driving') => {
    onMode?.(MODES.find((m) => m.g === g)!.mode);
    const a = directionsApps(dest, g)[APP_INDEX[settings.directionsApp]];
    void openApp(a.app, a.web);
    onClose();
  };
  const ride = () => {
    onMode?.('ride');
    if (rides[0]) {
      void Linking.openURL(rides[0].url);
      onClose();
    } else if (target.driver) setDriver(target.driver);
  };
  const tile = (icon: string, label: string, time: string, onPress: () => void, on: boolean, key: string) => (
    <Tap key={key} accessibilityRole="button" accessibilityLabel={`${label}${time ? `, ${time}` : ''}`} onPress={onPress} style={[styles.tile, on && styles.tileOn]}>
      <SymbolView name={icon as SFSymbol} size={20} tintColor={on ? t.blue : t.ink} />
      <Text style={styles.tileLabel} maxFontSizeMultiplier={1.6}>
        {label}
      </Text>
      <Text style={styles.tileTime} maxFontSizeMultiplier={1.6} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {time}
      </Text>
    </Tap>
  );

  return (
    <Modal visible transparent animationType={reduceMotion ? 'fade' : 'slide'} onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.backdrop} onPress={onClose} />
      <Animated.View style={[styles.box, { paddingBottom: insets.bottom + 12, transform: [{ translateY: drag }] }]} {...swipe.panHandlers}>
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={2}>
              {target.name}
            </Text>
            {target.metres != null ? <Text style={styles.sub}>{distanceLabel(target.metres, settings.units)}</Text> : null}
          </View>
          <Tap accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10} style={styles.close}>
            <SymbolView name="xmark.circle.fill" size={28} tintColor={t.mute} />
          </Tap>
        </View>
        {closing ? (
          <View style={[styles.alert, closing.level === 'soon' && styles.soon, closing.level === 'closed' && styles.closed]}>
            {closing.level !== 'ok' ? (
              <SymbolView name="exclamationmark.triangle.fill" size={16} tintColor={closing.level === 'soon' ? t.amber : t.red} accessibilityLabel="Alert" />
            ) : (
              <SymbolView name="clock" size={16} tintColor={t.sub} />
            )}
            <Text style={[styles.alertText, closing.level === 'soon' && { color: t.amber }, closing.level === 'closed' && { color: t.red }]}>{closing.text}</Text>
          </View>
        ) : dayHours ? (
          <View style={styles.alert}>
            <SymbolView name="clock" size={16} tintColor={t.sub} />
            <Text style={styles.alertText}>Hours that day: {dayHours}</Text>
          </View>
        ) : null}
        <View style={styles.tiles}>
          {MODES.map((m) => {
            const leg = times.data?.[m.mode];
            return tile(m.icon, m.label, times.isPending && pin ? '…' : leg ? shortDuration(leg.minutes) : '', () => go(m.g), usual?.mode === m.mode, m.mode);
          })}
          {tile(MODE_ICON.ride, rides[0]?.name ?? 'Ride', times.data?.drive ? shortDuration(times.data.drive.minutes) : '', ride, false, 'ride')}
        </View>
        <Text style={styles.note}>Opens {APP_NAMES[settings.directionsApp]}</Text>
        <View style={styles.row}>
          {target.driver ? (
            <Tap accessibilityRole="button" onPress={() => setDriver(target.driver)} style={[styles.small, styles.iconBtn]}>
              <SymbolView name="character.bubble" size={16} tintColor={t.ink} />
              <Text style={styles.smallText}>Ask the way</Text>
            </Tap>
          ) : null}
          <Tap
            accessibilityRole="button"
            onPress={() => {
              void Clipboard.setStringAsync(target.copyText);
              onClose();
            }}
            style={styles.small}
          >
            <Text style={styles.smallText}>Copy address</Text>
          </Tap>
        </View>
      </Animated.View>
      <DriverCard card={driver} onClose={() => setDriver(null)} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: t.overlay },
  box: { backgroundColor: t.panel, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 14, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { color: t.ink, fontSize: 20, fontWeight: '800' },
  sub: { color: t.sub, fontSize: 14, marginTop: 2 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  alert: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: t.chip, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  soon: { backgroundColor: t.amberTint },
  closed: { backgroundColor: t.redTint },
  alertText: { flex: 1, color: t.ink, fontSize: 15, fontWeight: '700' },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, minHeight: 68, borderRadius: 14, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 8 },
  tileOn: { borderWidth: 1.5, borderColor: t.blue, backgroundColor: t.blueTint },
  tileLabel: { color: t.sub, fontSize: 11, fontWeight: '600' },
  tileTime: { color: t.ink, fontSize: 13, fontWeight: '700', minHeight: 16 },
  note: { color: t.mute, fontSize: 12, textAlign: 'center', marginTop: -4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  small: { minHeight: 44, paddingHorizontal: 14, borderRadius: 20, backgroundColor: t.chip, borderWidth: 1, borderColor: t.border, justifyContent: 'center' },
  iconBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  smallText: { color: t.ink, fontSize: 14, fontWeight: '700' },
});
