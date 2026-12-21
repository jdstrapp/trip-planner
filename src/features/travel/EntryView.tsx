// Entry details on the iPhone (mockup screen 4): what, when, distance, the local name and
// address, leave-by, know before you go, the booking, travel times by mode, and the ways to get
// there. Opening a provider's page never books, changes or cancels anything.
import * as Clipboard from 'expo-clipboard';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActionSheetIOS, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Entry } from '@/data/models';
import { BOOKING_LABEL } from '@/domain/entryTypes';
import { formatTime, type TimeFormat } from '@/domain/time';
import { mapTarget, telUrl } from '@/features/entries/facts';
import { DriverCard, driverTextFor, type DriverText } from './DriverCard';
import type { TravelSettings } from './settings';
import { t } from './theme';
import { directions } from './getThere';
import { bufferMinutes, distanceLabel, leaveBy, MODE_ICON, rideApps, shortDuration, type LatLng, type PanelRow, type TravelChoice } from './travel';
import { usualMode, useTravelTimes } from './useTravelTimes';
import { Tap } from './Tap';
import { useMoney } from '@/features/money/money';
import { PhotoRow } from './PhotoRow';

const MODE_WORD = {
  walk: 'walk',
  transit: 'take transit',
  drive: 'drive',
} as const;
const GMODE = {
  walk: 'walking',
  bike: 'bicycling',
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
  onMode,
  onStar,
  onPlan,
  busy,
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
  /** The way of getting there just chosen, remembered for the list's Directions button (change request 41). */
  onMode?: (mode: TravelChoice) => void;
  /** Star on or off (change request 50); absent when the entry cannot change here. */
  onStar?: () => void;
  /** Plan a day and time (change request 49); absent for stays and journeys. */
  onPlan?: () => void;
  /** A change is being saved. */
  busy?: boolean;
}) {
  const money = useMoney();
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

  const askTheWay = () => setDriver(driverTextFor(e, language));
  const dest = {
    query: target.query,
    placeId: target.placeId,
    lat: pin?.lat,
    lng: pin?.lng,
  };
  const copyText = e.local_address || e.address_lookup?.google || e.address || target.query;
  const go = (mode: 'walk' | 'bike' | 'transit' | 'drive') => {
    onMode?.(mode);
    void directions(dest, GMODE[mode], settings.directionsApp);
  };
  // To book: its booking link, else its website (opening it books nothing).
  const bookUrl = e.booking_status === 'to_book' ? e.reserve_url || e.website || null : null;
  const ride = () => {
    onMode?.('ride');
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

  const modeBtn = (mode: 'walk' | 'bike' | 'transit' | 'drive', label: string) => {
    const leg = times.data?.[mode];
    return (
      <Tap key={mode} accessibilityRole="button" accessibilityLabel={`Directions: ${label}`} onPress={() => go(mode)} style={[styles.mode, usual?.mode === mode && styles.modeOn]}>
        <SymbolView name={MODE_ICON[mode]} size={18} tintColor={usual?.mode === mode ? t.blue : t.ink} />
        <Text style={styles.modeLabel} maxFontSizeMultiplier={1.6}>
          {label}
        </Text>
        <Text style={styles.modeTime} maxFontSizeMultiplier={1.6} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {times.isPending && pin ? '…' : leg ? shortDuration(leg.minutes) : '–'}
        </Text>
      </Tap>
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Tap accessibilityRole="button" accessibilityLabel="Back to the list" onPress={onBack} style={styles.back}>
        <SymbolView name="chevron.left" size={15} tintColor={t.blue} />
        <Text style={styles.backText}>List</Text>
      </Tap>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { flex: 1 }]}>{e.title}</Text>
        {onStar ? (
          <Tap
            accessibilityRole="togglebutton"
            accessibilityLabel="Star"
            accessibilityState={{ checked: e.stage !== 'idea', disabled: e.stage === 'done' }}
            accessibilityHint={e.stage === 'done' ? 'Done entries keep their star' : 'Starred places come first on the list'}
            disabled={e.stage === 'done'}
            onPress={onStar}
            hitSlop={6}
            style={styles.star}
          >
            <SymbolView name={e.stage !== 'idea' ? 'star.fill' : 'star'} size={24} tintColor={e.stage !== 'idea' ? t.blue : t.sub} />
          </Tap>
        ) : null}
      </View>
      <View style={styles.metaRow}>
        {e.type ? <Text style={styles.meta}>{e.type} ·</Text> : null}
        {row.time ? (
          <View style={styles.metaRow}>
            {row.fixed ? <SymbolView name="lock.fill" size={12} tintColor={t.sub} accessibilityLabel="Fixed time" /> : null}
            <Text style={styles.meta}>
              {row.fixed ? '' : '~'}
              {fmt(row.time)} ·
            </Text>
          </View>
        ) : null}
        <Text style={styles.meta}>{distanceLabel(row.metres, settings.units) + (row.metres != null && fromHotel ? ' from your hotel' : '')}</Text>
      </View>
      <PhotoRow entry={e} setting={settings.googlePhotos} />
      {e.local_name || e.local_address ? <Text style={styles.local}>{[e.local_name, e.local_address].filter(Boolean).join(' · ')}</Text> : null}
      {leave ? (
        <Text style={styles.leave}>
          Leave by {fmt(leave)} to {MODE_WORD[usual!.mode]}
        </Text>
      ) : null}

      <View style={styles.modes}>
        {modeBtn('walk', 'Walk')}
        {modeBtn('bike', 'Bike')}
        {modeBtn('transit', 'Transit')}
        {modeBtn('drive', 'Car')}
        <Tap accessibilityRole="button" onPress={ride} style={styles.mode}>
          <SymbolView name={MODE_ICON.ride} size={18} tintColor={t.ink} />
          <Text style={styles.modeLabel} maxFontSizeMultiplier={1.6}>
            Ride
          </Text>
          <Text style={styles.modeTime} maxFontSizeMultiplier={1.6} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {times.data?.drive ? shortDuration(times.data.drive.minutes) : '–'}
          </Text>
        </Tap>
      </View>
      {!pin ? <Text style={styles.note}>Not on the map yet: directions search by the address.</Text> : null}

      <View style={styles.small}>
        <Tap accessibilityRole="button" onPress={askTheWay} style={[styles.smallBtn, styles.iconBtn]}>
          <SymbolView name="character.bubble" size={16} tintColor={t.ink} />
          <Text style={styles.smallText}>Ask the way</Text>
        </Tap>
        {onPlan ? (
          <Tap accessibilityRole="button" disabled={busy} onPress={onPlan} style={[styles.smallBtn, styles.iconBtn]}>
            <SymbolView name="calendar.badge.clock" size={16} tintColor={t.ink} />
            <Text style={styles.smallText}>{row.entry.start_at || row.entry.day_id ? 'Change time' : 'Plan'}</Text>
          </Tap>
        ) : null}
        {bookUrl ? (
          <Tap
            accessibilityRole="link"
            accessibilityLabel={`Book ${e.title} on its website`}
            onPress={() => void Linking.openURL(bookUrl)}
            style={[styles.smallBtn, styles.bookBtn, styles.iconBtn]}
          >
            <Text style={[styles.smallText, styles.bookText]}>Book</Text>
            <SymbolView name="arrow.up.right" size={13} tintColor={t.onBlue} />
          </Tap>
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
          <Text style={styles.boxText}>{money.text(e.description)}</Text>
        </View>
      ) : null}
      <View style={styles.links}>
        {e.phone ? (
          <Tap accessibilityRole="link" onPress={() => void Linking.openURL(telUrl(e.phone!))} style={styles.link}>
            <Text style={styles.linkText}>Call</Text>
          </Tap>
        ) : null}
        {e.website ? (
          <Tap accessibilityRole="link" onPress={() => void Linking.openURL(e.website!)} style={styles.link}>
            <Text style={styles.linkText}>Website</Text>
          </Tap>
        ) : null}
        <Tap accessibilityRole="button" onPress={() => void Clipboard.setStringAsync(copyText)} style={styles.link}>
          <Text style={styles.linkText}>Copy address</Text>
        </Tap>
      </View>
      <DriverCard card={driver} onClose={() => setDriver(null)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { paddingBottom: 30, gap: 10 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  backText: { color: t.blue, fontSize: 16, fontWeight: '600' },
  title: { color: t.ink, fontSize: 22, fontWeight: '800' },
  meta: { color: t.sub, fontSize: 14, fontWeight: '600' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  iconBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  local: { color: t.ink, fontSize: 16 },
  leave: { color: t.amber, fontSize: 16, fontWeight: '700' },
  modes: { flexDirection: 'row', gap: 6 },
  mode: {
    flex: 1,
    minHeight: 64,
    borderRadius: 12,
    paddingVertical: 6,
    gap: 2,
    backgroundColor: t.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeOn: { borderWidth: 1.5, borderColor: t.blue },
  modeLabel: { color: t.sub, fontSize: 11, fontWeight: '600' },
  modeTime: { color: t.ink, fontSize: 13, fontWeight: '700' },
  note: { color: t.mute, fontSize: 13 },
  small: { flexDirection: 'row', gap: 8 },
  smallBtn: {
    minHeight: 44,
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
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: t.border,
    justifyContent: 'center',
  },
  linkText: { color: t.ink, fontSize: 14, fontWeight: '600' },
});
