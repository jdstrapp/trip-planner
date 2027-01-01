// Entry details on the iPhone (mockup screen 4): what, when, distance, the local name and
// address, leave-by, know before you go, the booking, travel times by mode, and the ways to get
// there. Opening a provider's page never books, changes or cancels anything.
import * as Clipboard from 'expo-clipboard';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Alert, ActionSheetIOS, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Entry } from '@/data/models';
import { formatTime, type TimeFormat } from '@/domain/time';
import { mapTarget, telUrl } from '@/features/entries/facts';
import { DriverCard, driverTextFor, type DriverText } from './DriverCard';
import type { TravelSettings } from './settings';
import { t } from './theme';
import { directions } from './getThere';
import { bufferMinutes, distanceLabel, leaveBy, MODE_ICON, rideApps, shortDuration, type LatLng, type PanelRow, type TravelChoice } from './travel';
import { usualMode, useTravelTimes } from './useTravelTimes';
import { Head } from './MenuScreens';
import { Tap } from './Tap';
import { durationText } from '@/domain/route';
import { useMoney } from '@/features/money/money';
import { PhotoRow } from './PhotoRow';
import type { EntryPhoto } from './photos';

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
  onUnplan,
  onEdit,
  onWhatsThis,
  onJournal,
  onFind,
  town,
  moments,
  photos,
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
  /** Add or change the date and time (change requests 49 and 73); absent for stays and journeys. */
  onPlan?: () => void;
  /** Remove the date; the star stays (change request 73). */
  onUnplan?: () => void;
  /** Opens the Edit page (change request 110). */
  onEdit?: () => void;
  /** Asks Claude about this place (V3.4). */
  onWhatsThis?: () => void;
  /** Adds a journal moment here (V3.4). */
  onJournal?: () => void;
  /** Looks the place up to put it on the map (change request 86). */
  onFind?: () => void;
  /** The entry's place on the trip, for directions when there is no address. */
  town?: { name: string; country: string | null } | null;
  /** What the journal has for this entry, one line each. */
  moments?: string[];
  /** Your own photos of it: from the journal, and from an idea saved in What's here?. */
  photos?: EntryPhoto[];
  /** A change is being saved. */
  busy?: boolean;
}) {
  const money = useMoney();
  const e: Entry = row.entry;
  const pin = e.latitude != null && e.longitude != null && e.pin_status !== 'missing' ? { lat: e.latitude, lng: e.longitude } : null;
  const times = useTravelTimes(origin, pin);
  const usual = usualMode(times.data);
  const [driver, setDriver] = useState<DriverText | null>(null);
  const target = mapTarget(e, town);
  const fmt = (hhmm: string) => formatTime(hhmm, format);

  const leave = isToday && row.time && usual && !fromHotel ? leaveBy(row.time, usual.minutes, bufferMinutes(e)) : null;
  const confirmation = e.booking?.confirmation_number ?? null;

  const askTheWay = () => setDriver(driverTextFor(e, language));
  const dated = !!(e.start_at || e.day_id);
  // Booked (change request 75): the confirmation and where it was booked, on a tap.
  const showBooking = () =>
    Alert.alert('Booked', [confirmation ? `Confirmation ${confirmation}` : 'No confirmation number saved', e.booking?.booked_through ? `Booked through ${e.booking.booked_through}` : null].filter(Boolean).join('\n'));
  const dest = {
    query: target.query,
    placeId: target.placeId,
    lat: pin?.lat,
    lng: pin?.lng,
  };
  const copyText = e.local_address || e.address_lookup?.google || e.address || target.query;
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void Clipboard.setStringAsync(copyText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const go = (mode: 'walk' | 'bike' | 'transit' | 'drive') => {
    onMode?.(mode);
    void directions(dest, GMODE[mode], settings.directionsApp);
  };
  // To book: its booking link, else its website (opening it books nothing).
  const bookUrl = e.reserve_url || e.website || null;
  const openLink = (url: string) => void Linking.openURL(url).catch(() => Alert.alert('The link did not open', url));
  // Reserve always leads somewhere (change request 100): the booking page, else the website, else a
  // call or a search for it.
  const reserve = () => {
    if (bookUrl) return openLink(bookUrl);
    const q = [e.title, town?.name, 'reservation'].filter(Boolean).join(' ');
    Alert.alert('No booking page saved', `How would you like to reserve ${e.title}?`, [
      ...(e.phone ? [{ text: 'Call', onPress: () => openLink(telUrl(e.phone!)) }] : []),
      { text: 'Search the web', onPress: () => openLink(`https://www.google.com/search?q=${encodeURIComponent(q)}`) },
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };
  const ride = () => {
    onMode?.('ride');
    const apps = pin ? rideApps(country, { ...pin, name: e.title }) : [];
    // No ride app works here (or the place has no pin): show a driver the address instead.
    const options = [...apps.map((a) => `Open ${a.name}`), 'Local (show a driver)', 'Copy the address', 'Cancel'];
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
    <ScrollView
      contentContainerStyle={styles.body}
      alwaysBounceVertical
      // Pull the details down from the top to go back to the list (change request 71).
      onScrollEndDrag={(ev) => {
        if (ev.nativeEvent.contentOffset.y < -70) onBack();
      }}
    >
      <View style={styles.topLine}>
        <Tap accessibilityRole="button" accessibilityLabel="Back to the list" onPress={onBack} style={styles.back}>
          <SymbolView name="chevron.left" size={15} tintColor={t.blue} />
          <Text style={styles.backText}>List</Text>
        </Tap>
        {onEdit ? (
          <Tap accessibilityRole="button" accessibilityLabel={`Edit ${e.title}`} disabled={busy} onPress={onEdit} style={styles.back}>
            <SymbolView name="pencil" size={16} tintColor={t.blue} />
            <Text style={styles.backText}>Edit</Text>
          </Tap>
        ) : null}
      </View>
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
          // Tap the time to change the date and time (change request 73).
          <Tap accessibilityRole="button" accessibilityHint={onPlan ? 'Changes the date and time' : undefined} disabled={!onPlan} onPress={onPlan} style={styles.metaRow}>
            {row.fixed ? <SymbolView name="lock.fill" size={12} tintColor={t.sub} accessibilityLabel="Fixed time" /> : null}
            <Text style={[styles.meta, onPlan && styles.metaLink]}>
              {row.fixed ? '' : '~'}
              {fmt(row.time)}
            </Text>
            <Text style={styles.meta}>·</Text>
          </Tap>
        ) : dated && onPlan ? (
          <Tap accessibilityRole="button" onPress={onPlan} style={styles.metaRow}>
            <Text style={[styles.meta, styles.metaLink]}>Set time</Text>
            <Text style={styles.meta}>·</Text>
          </Tap>
        ) : null}
        <Text style={styles.meta}>{distanceLabel(row.metres, settings.units) + (row.metres != null && fromHotel ? ' from your hotel' : '')}</Text>
      </View>
      <PhotoRow entry={e} setting={settings.googlePhotos} own={photos} />
      {e.local_name || e.local_address ? <Text style={styles.local}>{[e.local_name, e.local_address].filter(Boolean).join(' · ')}</Text> : null}
      {leave ? (
        <Text style={styles.leave}>
          Leave by {fmt(leave)} to {MODE_WORD[usual!.mode]}
          {e.transport?.transport_mode === 'flight' ? `, to be at the airport ${durationText(bufferMinutes(e))} before` : ''}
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
      {!pin ? (
        <View style={styles.noPin}>
          <SymbolView name="mappin.slash" size={20} tintColor={t.amber} />
          <Text style={styles.noPinText}>Not on the map yet. Directions search by {target.query === e.title || !(e.address || e.local_address) ? 'its name' : 'the address'}.</Text>
          {onFind ? (
            <Tap accessibilityRole="button" accessibilityLabel="Find it on the map" disabled={busy} onPress={onFind} style={styles.findBtn}>
              <SymbolView name="mappin.and.ellipse" size={16} tintColor={t.onBlue} />
              <Text style={styles.findText}>Find it</Text>
            </Tap>
          ) : null}
        </View>
      ) : null}

      {e.description ? (
        <View style={styles.box}>
          <Head icon="info.circle">KNOW BEFORE YOU GO</Head>
          <Text style={styles.boxText}>{money.text(e.description)}</Text>
        </View>
      ) : null}
      {moments?.length ? (
        <View style={styles.box}>
          <Head icon="book.closed">JOURNAL</Head>
          {moments.map((m, i) => (
            <Text key={i} style={styles.boxText}>
              {m}
            </Text>
          ))}
        </View>
      ) : null}
      {/* Three groups, each button with an icon and its text (change request 100). */}
      {onPlan || e.booking_status !== 'not_needed' ? (
        <Group icon="calendar" title="PLAN">
          {e.booking_status === 'booked' ? <Action icon="checkmark.seal.fill" label="Booked" hint="Shows the confirmation" look="booked" onPress={showBooking} /> : null}
          {e.booking_status === 'to_book' ? <Action icon="ticket.fill" label="Reserve" spoken={`Reserve ${e.title}`} look="main" onPress={reserve} /> : null}
          {onPlan && !dated ? <Action icon="calendar.badge.plus" label="Add date" disabled={busy} onPress={onPlan} /> : null}
          {onPlan && dated && onUnplan ? <Action icon="calendar.badge.minus" label="Remove date" hint="The star stays on" disabled={busy} onPress={onUnplan} /> : null}
        </Group>
      ) : null}
      <Group icon="phone" title="CONTACT AND FIND">
        {e.phone ? <Action icon="phone.fill" label="Call" spoken={`Call ${e.title}`} link onPress={() => openLink(telUrl(e.phone!))} /> : null}
        {e.website ? <Action icon="safari" label="Website" link onPress={() => openLink(e.website!)} /> : null}
        <Action icon="character.bubble" label="Local" spoken="Local: show the name and address in the local language" onPress={askTheWay} />
        <Action icon={copied ? 'checkmark' : 'doc.on.doc'} label={copied ? 'Copied' : 'Copy address'} onPress={copy} />
      </Group>
      {onJournal || onWhatsThis ? (
        <Group icon="book.closed" title="REMEMBER AND LEARN">
          {onJournal ? <Action icon="book.closed" label="Add to journal" onPress={onJournal} /> : null}
          {onWhatsThis ? <Action icon="camera.viewfinder" label="What's here?" spoken={`What's here? Ask Claude about ${e.title}`} onPress={onWhatsThis} /> : null}
        </Group>
      ) : null}
      <DriverCard card={driver} onClose={() => setDriver(null)} />
    </ScrollView>
  );
}

function Group({ icon, title, children }: { icon: SFSymbol; title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6, marginTop: 4 }}>
      <Head icon={icon}>{title}</Head>
      <View style={styles.grid}>{children}</View>
    </View>
  );
}

function Action({ icon, label, spoken, hint, look, link, disabled, onPress }: { icon: SFSymbol; label: string; spoken?: string; hint?: string; look?: 'main' | 'booked'; link?: boolean; disabled?: boolean; onPress: () => void }) {
  const ink = look === 'main' ? t.onBlue : look === 'booked' ? t.green : t.ink;
  return (
    <Tap
      accessibilityRole={link ? 'link' : 'button'}
      accessibilityLabel={spoken ?? label}
      accessibilityHint={hint}
      disabled={disabled}
      onPress={onPress}
      style={[styles.action, look === 'main' && styles.bookBtn, look === 'booked' && styles.bookedBtn, disabled && { opacity: 0.5 }]}
    >
      <SymbolView name={icon} size={18} tintColor={ink} />
      <Text style={[styles.smallText, { color: ink, flexShrink: 1 }]} numberOfLines={2}>
        {label}
      </Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { paddingBottom: 30, gap: 10 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  backText: { color: t.blue, fontSize: 16, fontWeight: '600' },
  title: { color: t.ink, fontSize: 22, fontWeight: '800' },
  meta: { color: t.sub, fontSize: 15, fontWeight: '600' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  local: { color: t.ink, fontSize: 16 },
  topLine: { flexDirection: 'row', justifyContent: 'space-between' },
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
  noPin: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, backgroundColor: t.amberTint, paddingLeft: 12, paddingRight: 6, paddingVertical: 6 },
  noPinText: { flex: 1, color: t.ink, fontSize: 15, lineHeight: 19 },
  findBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, backgroundColor: t.blue },
  findText: { color: t.onBlue, fontSize: 15, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { width: '48.5%', minHeight: 48, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: t.chip, borderWidth: 1, borderColor: t.border },
  smallText: { color: t.ink, fontSize: 15, fontWeight: '700' },
  bookBtn: { backgroundColor: t.blue, borderColor: t.blue },
  bookedBtn: { backgroundColor: t.greenTint, borderColor: t.green },
  metaLink: { color: t.blue },
  box: { borderRadius: 14, backgroundColor: t.chip, padding: 12, gap: 4 },
  boxText: { color: t.ink, fontSize: 15, lineHeight: 21 },
});
