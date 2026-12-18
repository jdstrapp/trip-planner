// Entry details on the iPhone (mockup screen 4): what, when, distance, the local name and
// address, leave-by, know before you go, the booking, travel times by mode, and the ways to get
// there. Opening a provider's page never books, changes or cancels anything.
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { ActionSheetIOS, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Entry } from '@/data/models';
import { BOOKING_LABEL } from '@/domain/entryTypes';
import { durationText } from '@/domain/route';
import { formatTime, type TimeFormat } from '@/domain/time';
import { mapTarget, telUrl } from '@/features/entries/facts';
import { DriverCard, type DriverText } from './DriverCard';
import type { TravelSettings } from './settings';
import { t } from './theme';
import { directions } from './getThere';
import { bufferMinutes, distanceLabel, leaveBy, rideApps, takeMePhrase, type LatLng, type PanelRow } from './travel';
import { usualMode, useTravelTimes } from './useTravelTimes';

const MODE_WORD = {
  walk: 'walk',
  transit: 'take transit',
  drive: 'drive',
} as const;
const GMODE = {
  walk: 'walking',
  transit: 'transit',
  drive: 'driving',
} as const;

export function EntryView({
  row,
  origin,
  fromHotel,
  isToday,
  country,
  language,
  format,
  settings,
  onBack,
}: {
  row: PanelRow;
  origin: LatLng | null;
  fromHotel: boolean;
  isToday: boolean;
  country: string | null;
  language: string | null;
  format: TimeFormat;
  settings: TravelSettings;
  onBack: () => void;
}) {
  const e: Entry = row.entry;
  const pin = e.latitude != null && e.longitude != null && e.pin_status !== 'missing' ? { lat: e.latitude, lng: e.longitude } : null;
  const times = useTravelTimes(origin, pin);
  const usual = usualMode(times.data);
  const [driver, setDriver] = useState<DriverText | null>(null);
  const target = mapTarget(e);
  const fmt = (hhmm: string) => formatTime(hhmm, format);

  const leave = isToday && row.time && usual && !fromHotel ? leaveBy(row.time, usual.minutes, bufferMinutes(e)) : null;
  const booking = e.booking_status === 'booked' || e.booking_status === 'to_book' ? BOOKING_LABEL[e.booking_status] : null;
  const confirmation = e.booking?.confirmation_number ?? null;

  const askTheWay = () =>
    setDriver({
      phrase: takeMePhrase(language),
      name: e.local_name || e.title,
      address: e.local_address || e.address_lookup?.google || e.address || '',
      english: [e.title, e.address_lookup?.google || e.address].filter(Boolean).join('\n'),
      phone: e.phone,
    });
  const dest = {
    query: target.query,
    placeId: target.placeId,
    lat: pin?.lat,
    lng: pin?.lng,
  };
  const copyText = e.local_address || e.address_lookup?.google || e.address || target.query;
  const go = (mode: 'walk' | 'transit' | 'drive') => void directions(dest, GMODE[mode], settings.directionsApp);
  // To book: its booking link, else its website (opening it books nothing).
  const bookUrl = e.booking_status === 'to_book' ? e.reserve_url || e.website || null : null;
  const ride = () => {
    const apps = pin ? rideApps(country, { ...pin, name: e.title }) : [];
    // No ride app works here (or the place has no pin): show a driver the address instead.
    const options = [...apps.map((a) => `Open ${a.name}`), 'Ask the way (show a driver)', 'Copy the address', 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options,
        cancelButtonIndex: options.length - 1,
        title: apps.length ? 'Ride' : 'No ride app for this country: show a driver or a taxi the address',
      },
      (i) => {
        if (i < apps.length) void Linking.openURL(apps[i].url);
        else if (i === apps.length) askTheWay();
        else if (i === apps.length + 1) void Clipboard.setStringAsync(copyText);
      },
    );
  };

  const modeBtn = (mode: 'walk' | 'transit' | 'drive', label: string) => {
    const leg = times.data?.[mode];
    return (
      <Pressable
        key={mode}
        accessibilityRole="button"
        accessibilityLabel={`Directions: ${label}`}
        onPress={() => go(mode)}
        style={[styles.mode, usual?.mode === mode && styles.modeOn]}
      >
        <Text style={styles.modeLabel}>{label}</Text>
        <Text style={styles.modeTime}>{times.isPending && pin ? '…' : leg ? durationText(leg.minutes) : '–'}</Text>
      </Pressable>
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back to the list" onPress={onBack} hitSlop={10} style={styles.back}>
        <Text style={styles.backText}>‹ List</Text>
      </Pressable>
      <Text style={styles.title}>{e.title}</Text>
      <Text style={styles.meta}>
        {[
          e.type,
          row.time ? `${row.fixed ? '🔒 ' : '~'}${fmt(row.time)}` : null,
          distanceLabel(row.metres, settings.units) + (row.metres != null && fromHotel ? ' from your hotel' : ''),
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      {e.local_name || e.local_address ? <Text style={styles.local}>{[e.local_name, e.local_address].filter(Boolean).join(' · ')}</Text> : null}
      {leave ? (
        <Text style={styles.leave}>
          Leave by {fmt(leave)} to {MODE_WORD[usual!.mode]}
        </Text>
      ) : null}

      <View style={styles.modes}>
        {modeBtn('walk', 'Walk')}
        {modeBtn('transit', 'Transit')}
        {modeBtn('drive', 'Car')}
        <Pressable accessibilityRole="button" onPress={ride} style={styles.mode}>
          <Text style={styles.modeLabel}>Ride</Text>
          <Text style={styles.modeTime}>{times.data?.drive ? durationText(times.data.drive.minutes) : '–'}</Text>
        </Pressable>
      </View>
      {!pin ? <Text style={styles.note}>Not on the map yet: directions search by the address.</Text> : null}

      <View style={styles.small}>
        <Pressable accessibilityRole="button" onPress={askTheWay} style={styles.smallBtn}>
          <Text style={styles.smallText}>🗣 Ask the way</Text>
        </Pressable>
        {bookUrl ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`Book ${e.title} on its website`}
            onPress={() => void Linking.openURL(bookUrl)}
            style={[styles.smallBtn, styles.bookBtn]}
          >
            <Text style={[styles.smallText, styles.bookText]}>Book ↗</Text>
          </Pressable>
        ) : null}
      </View>

      {booking || confirmation ? (
        <View style={styles.box}>
          <Text style={styles.boxHead}>BOOKING</Text>
          <Text style={styles.boxText}>{[booking, confirmation ? `Confirmation ${confirmation}` : null, e.booking?.booked_through].filter(Boolean).join(' · ')}</Text>
        </View>
      ) : null}
      {e.description ? (
        <View style={styles.box}>
          <Text style={styles.boxHead}>KNOW BEFORE YOU GO</Text>
          <Text style={styles.boxText}>{e.description}</Text>
        </View>
      ) : null}
      <View style={styles.links}>
        {e.phone ? (
          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(telUrl(e.phone!))} style={styles.link}>
            <Text style={styles.linkText}>Call</Text>
          </Pressable>
        ) : null}
        {e.website ? (
          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(e.website!)} style={styles.link}>
            <Text style={styles.linkText}>Website</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" onPress={() => void Clipboard.setStringAsync(copyText)} style={styles.link}>
          <Text style={styles.linkText}>Copy address</Text>
        </Pressable>
      </View>
      <DriverCard card={driver} onClose={() => setDriver(null)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { paddingBottom: 30, gap: 10 },
  back: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { color: t.blue, fontSize: 16, fontWeight: '600' },
  title: { color: t.ink, fontSize: 22, fontWeight: '800' },
  meta: { color: t.sub, fontSize: 14, fontWeight: '600' },
  local: { color: t.ink, fontSize: 16 },
  leave: { color: t.amber, fontSize: 16, fontWeight: '700' },
  modes: { flexDirection: 'row', gap: 8 },
  mode: {
    flex: 1,
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: t.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeOn: { borderWidth: 1.5, borderColor: t.blue },
  modeLabel: { color: t.sub, fontSize: 12, fontWeight: '600' },
  modeTime: { color: t.ink, fontSize: 15, fontWeight: '700' },
  note: { color: t.mute, fontSize: 13 },
  small: { flexDirection: 'row', gap: 8 },
  smallBtn: {
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: t.chip,
    borderWidth: 1,
    borderColor: t.border,
    justifyContent: 'center',
  },
  smallText: { color: t.ink, fontSize: 15, fontWeight: '700' },
  bookBtn: { backgroundColor: t.blue, borderColor: t.blue },
  bookText: { color: t.onBlue },
  box: { borderRadius: 14, backgroundColor: t.chip, padding: 12, gap: 4 },
  boxHead: {
    color: t.mute,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  boxText: { color: t.ink, fontSize: 15, lineHeight: 21 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  link: {
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: t.border,
    justifyContent: 'center',
  },
  linkText: { color: t.ink, fontSize: 14, fontWeight: '600' },
});
