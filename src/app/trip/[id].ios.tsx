// iPhone trip (V3.1, doc 14 and the iPhone mockup): a map of the day with a panel under it.
// The panel lists what is next, tonight's hotel and the rest of the day's place, nearest first;
// tap one for its details and the ways to get there. Long-press the map to drop a pin and save it
// as an idea. Everything else is read only.
import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';

import { useEntries, usePlaceGuides, useSaveEntry, useTimeFormat, useTrip } from '@/data/hooks';
import type { Entry, TripDay } from '@/data/models';
import { formatDate, todayIn } from '@/domain/dates';
import { weekdayOf } from '@/domain/hours';
import { localLanguage } from '@/domain/localLanguage';
import { durationText, metresBetween } from '@/domain/route';
import { deviceTimeZone, formatTime, utcToLocal } from '@/domain/time';
import { draftToPayload, newDraft } from '@/features/entries/draft';
import { mapTarget, stayForNight } from '@/features/entries/facts';
import { tripContexts } from '@/features/trip/tripContexts';
import { DayListView } from '@/features/travel/DayListView';
import { EntryView } from '@/features/travel/EntryView';
import { BookingsView, EmergencyView, SettingsView, TripDaysView } from '@/features/travel/MenuScreens';
import { useTravelSettings } from '@/features/travel/settings';
import { chooseGetThere } from '@/features/travel/getThere';
import type { MapMark } from '@/features/travel/mapTypes';
import { Sheet, useSheetHeights, type SheetLevel } from '@/features/travel/Sheet';
import { t } from '@/features/travel/theme';
import {
  centreOf,
  CHIPS,
  countryOf,
  dayOfTrip,
  distanceLabel,
  distanceOrigin,
  hoursOf,
  localStart,
  modeForDistance,
  NEARBY,
  nearbySearchUrl,
  openStatus,
  panelRows,
  pickDay,
  pinOf,
  type Chip,
  type LatLng,
} from '@/features/travel/travel';
import { TravelMap } from '@/features/travel/TravelMap';
import { usualMode, useTravelTimes } from '@/features/travel/useTravelTimes';

/** Where you are, while the screen is open (only with permission; never stored). */
function useYou(): LatLng | null {
  const [you, setYou] = useState<LatLng | null>(null);
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let gone = false;
    void (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted' || gone) return;
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 40 }, (p) =>
        setYou({ lat: p.coords.latitude, lng: p.coords.longitude }),
      );
      if (gone) sub.remove();
    })().catch(() => undefined);
    return () => {
      gone = true;
      sub?.remove();
    };
  }, []);
  return you;
}

/** The time now on this phone, HH:MM, refreshed each minute. */
function useNow(): { date: string; time: string } {
  const zone = deviceTimeZone();
  const read = () => utcToLocal(new Date().toISOString(), zone);
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setNow(read()), 60_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return now;
}

export default function TripIos() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const trip = useTrip(id);
  const entries = useEntries(id);
  const guides = usePlaceGuides(id);
  const format = useTimeFormat();
  const save = useSaveEntry();
  const you = useYou();
  const now = useNow();
  const heights = useSheetHeights();

  const [dayId, setDayId] = useState<string | null>(null);
  const [level, setLevel] = useState<SheetLevel>(1);
  const [chip, setChip] = useState<Chip>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [dropped, setDropped] = useState<LatLng | null>(null);
  const [screen, setScreen] = useState<null | 'list' | 'tripdays' | 'bookings' | 'emergency' | 'settings'>(null);
  const [settings, setSettings] = useTravelSettings();
  const qc = useQueryClient();

  const days = useMemo(() => [...(trip.data?.days ?? [])].sort((a, b) => a.date.localeCompare(b.date)), [trip.data]);
  const places = trip.data?.places ?? [];
  const today = todayIn(deviceTimeZone());
  const day: TripDay | null = days.find((d) => d.id === dayId) ?? pickDay(days, today);
  const isToday = !!day && day.date === today;
  const live = useMemo(() => (entries.data ?? []).filter((e) => !e.archived_at), [entries.data]);

  const place = places.find((p) => p.id === day?.place_id) ?? null;
  const country = place?.country ?? countryOf(places, day?.place_id ?? null);
  const language = localLanguage(country);
  const hotel = day ? stayForNight(live, day.date) : null;
  const hotelPin = hotel ? pinOf(hotel) : null;
  const dayPins = live.filter((e) => day && e.place_id === day.place_id).map(pinOf).filter((p): p is LatLng => !!p);
  const origin = distanceOrigin(you, hotelPin, centreOf(dayPins));

  const allRows = day ? panelRows({ day, entries: live, origin: origin.at, isToday, nowTime: now.time, chip }) : [];
  const q = search.trim().toLowerCase();
  const rows = q ? allRows.filter((r) => r.entry.title.toLowerCase().includes(q) || (r.entry.local_name ?? '').toLowerCase().includes(q)) : allRows;

  const marks: MapMark[] = (() => {
    let n = 0;
    return rows.flatMap((r): MapMark[] => {
      const at = pinOf(r.entry);
      if (!at) return [];
      if (r.role === 'hotel') return [{ id: r.entry.id, at, label: r.entry.title, kind: 'hotel' }];
      if (r.role === 'next') return [{ id: r.entry.id, at, label: r.entry.title, kind: 'next' }];
      if (r.time) return [{ id: r.entry.id, at, label: r.entry.title, kind: 'stop', number: String(++n) }];
      return [{ id: r.entry.id, at, label: r.entry.title, kind: 'near' }];
    });
  })();

  const row = rows.find((r) => r.entry.id === selected) ?? null;

  const pickDay2 = (d: TripDay) => {
    setDayId(d.id);
    setSelected(null);
    setDropped(null);
    setScreen(null);
  };
  const menu = () => {
    const items: { label: string; run: () => void }[] = [
      { label: 'Trip days', run: () => setScreen('tripdays') },
      { label: 'All bookings', run: () => setScreen('bookings') },
      { label: 'Emergency', run: () => setScreen('emergency') },
      { label: 'Day by day list', run: () => setScreen('list') },
      { label: 'Settings', run: () => setScreen('settings') },
      { label: 'Trips', run: () => router.replace('/trips') },
    ];
    ActionSheetIOS.showActionSheetWithOptions({ options: [...items.map((i) => i.label), 'Cancel'], cancelButtonIndex: items.length }, (i) => {
      if (i < items.length) items[i].run();
    });
  };
  const refresh = () => {
    for (const key of [['trips'], ['trip', id], ['entries', id], ['guides', id], ['profile']]) void qc.invalidateQueries({ queryKey: key });
  };
  /** Show a booking on the map: its day, then the entry. */
  const openBooking = (e: Entry) => {
    const s = localStart(e);
    const date = s?.date ?? e.stay?.check_in_day ?? null;
    const d = days.find((x) => x.date === date);
    if (d) setDayId(d.id);
    setChip('all');
    setSearch('');
    setDropped(null);
    setSelected(e.id);
    setLevel(1);
    setScreen(null);
  };

  const saveDropped = () => {
    if (!dropped || !trip.data || !day) return;
    const { ctx } = tripContexts(trip.data.trip, trip.data.days, trip.data.places, guides.data ?? []);
    const coords = `${dropped.lat.toFixed(6)}, ${dropped.lng.toFixed(6)}`;
    const draft = newDraft(id, ctx.defaultZone, {
      title: 'Dropped pin',
      type: 'Sites',
      place_id: day.place_id,
      address: coords,
      latitude: dropped.lat,
      longitude: dropped.lng,
      pin_status: 'verified',
      source: 'iPhone map',
    });
    const r = draftToPayload(draft, ctx);
    if (!r.ok) return Alert.alert('Could not save', Object.values(r.errors).join('\n'));
    save.mutate(r.payload, {
      onSuccess: () => {
        setDropped(null);
        Alert.alert('Saved as an idea', `It is under ${place?.name ?? 'the trip'} as "Dropped pin". Rename it on the website.`);
      },
      onError: (e) => Alert.alert('Could not save', e.message),
    });
  };

  // Offline (or Supabase unreachable): the copy saved on the phone stays on screen.
  const offline = !!(trip.error || entries.error) && !!trip.data && !!entries.data;
  if (trip.isPending || entries.isPending) {
    return (
      <View style={[styles.page, styles.centre]}>
        <ActivityIndicator color={t.blue} accessibilityLabel="Loading the trip" />
      </View>
    );
  }
  if (!trip.data || !entries.data) {
    return (
      <View style={[styles.page, styles.centre, { padding: 24 }]}>
        <Text style={styles.sub}>Could not load the trip: {(trip.error ?? entries.error)?.message ?? 'not found'}</Text>
        <Pressable onPress={() => router.replace('/trips')} style={styles.chipBtn}>
          <Text style={styles.chipText}>Trips</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.page}>
      <TravelMap
        marks={marks}
        selectedId={selected}
        dropped={dropped}
        fitKey={`${day?.id}-${chip}`}
        bottomInset={heights[Math.min(level, 1)]}
        onSelect={(mid) => {
          setDropped(null);
          setSelected(mid);
          setLevel(1);
        }}
        onDrop={(at) => {
          setSelected(null);
          setDropped(at);
          setLevel(1);
        }}
      />

      <View style={[styles.header, { top: insets.top + 6 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Choose the day" onPress={() => setScreen('tripdays')} style={styles.headerMain}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {day ? `${formatDate(day.date, { weekday: true })}${isToday ? ' · Today' : ''}` : trip.data.trip.name} ▾
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {[day ? dayOfTrip(days, day) : null, place?.name, offline ? 'Offline copy' : null].filter(Boolean).join(' · ')}
          </Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Menu" onPress={menu} style={styles.menuBtn} hitSlop={6}>
          <Text style={styles.menuText}>☰</Text>
        </Pressable>
      </View>

      <Sheet level={level} onLevel={setLevel}>
        {dropped ? (
          <DroppedView at={dropped} origin={origin.at} country={country} saving={save.isPending} onSave={saveDropped} onClose={() => setDropped(null)} />
        ) : row ? (
          <EntryView
            key={row.entry.id}
            row={row}
            origin={origin.at}
            fromHotel={origin.fromHotel}
            isToday={isToday}
            country={country}
            language={language}
            format={format}
            settings={settings}
            onBack={() => setSelected(null)}
          />
        ) : (
          <>
            <TextInput
              value={search}
              onChangeText={setSearch}
              onFocus={() => setLevel(2)}
              placeholder={`Search ${place?.name ?? 'this day'}`}
              placeholderTextColor={t.mute}
              style={styles.search}
              clearButtonMode="while-editing"
              returnKeyType="search"
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
              {CHIPS.map((c) => (
                <Pressable key={c.value} accessibilityRole="button" accessibilityState={{ selected: chip === c.value }} onPress={() => setChip(c.value)} style={[styles.chipBtn, chip === c.value && styles.chipOn]}>
                  <Text style={[styles.chipText, chip === c.value && styles.chipTextOn]}>{c.label}</Text>
                </Pressable>
              ))}
              {NEARBY.map((n) => (
                <Pressable key={n.value} accessibilityRole="link" accessibilityLabel={`${n.label} near you, in Google Maps`} onPress={() => void Linking.openURL(nearbySearchUrl(n.value, you))} style={[styles.chipBtn, styles.chipNear]}>
                  <Text style={styles.chipText}>{n.label} ↗</Text>
                </Pressable>
              ))}
            </ScrollView>
            {origin.fromHotel ? <Text style={styles.note}>You are away from {place?.name ?? 'this place'}: distances are from your hotel.</Text> : null}
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}>
              {rows.length === 0 ? <Text style={styles.note}>{search ? 'Nothing matches.' : 'Nothing saved for this day yet.'}</Text> : null}
              {rows.map((r) => {
                const status = isToday ? openStatus(hoursOf(r.entry), weekdayOf(day!.date), now.time) : null;
                const tag = r.role === 'next' ? 'NEXT' : r.role === 'hotel' ? 'HOTEL' : null;
                const pin = pinOf(r.entry);
                const target = mapTarget(r.entry);
                const getThere = () =>
                  chooseGetThere({
                    dest: { query: target.query, placeId: target.placeId, lat: pin?.lat, lng: pin?.lng },
                    mode: modeForDistance(r.metres),
                    name: r.entry.title,
                    country,
                    copyText: r.entry.local_address || r.entry.address_lookup?.google || r.entry.address || target.query,
                  });
                return (
                  <View key={r.entry.id} style={styles.rowWrap}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setSelected(r.entry.id);
                      setLevel(1);
                    }}
                    style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                  >
                    <View style={styles.rowTime}>
                      {tag ? <Text style={[styles.tag, r.role === 'next' ? styles.tagNext : styles.tagHotel]}>{tag}</Text> : null}
                      {r.time ? (
                        <View style={styles.timeLine}>
                          {r.fixed ? <SymbolView name="lock.fill" size={11} tintColor={t.sub} accessibilityLabel="Fixed time" /> : null}
                          <Text style={styles.time}>{`${r.fixed ? '' : '~'}${formatTime(r.time, format)}`}</Text>
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.rowText}>
                      <Text style={styles.name} numberOfLines={1}>
                        {r.entry.title}
                      </Text>
                      <Text style={styles.sub} numberOfLines={1}>
                        {[r.entry.type, status].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    <Text style={styles.dist}>{distanceLabel(r.metres, settings.units)}</Text>
                  </Pressable>
                  {r.entry.website ? (
                    <Pressable accessibilityRole="link" accessibilityLabel={`${r.entry.title}: website`} onPress={() => void Linking.openURL(r.entry.website!)} style={styles.rowBtn} hitSlop={4}>
                      <SymbolView name="safari" size={20} tintColor={t.sub} />
                    </Pressable>
                  ) : null}
                  <Pressable accessibilityRole="button" accessibilityLabel={`${r.entry.title}: directions`} onPress={getThere} style={styles.rowBtn} hitSlop={4}>
                    <SymbolView name="arrow.triangle.turn.up.right.diamond.fill" size={22} tintColor={t.blue} />
                  </Pressable>
                  </View>
                );
              })}
            </ScrollView>
          </>
        )}
      </Sheet>

      <DayListView
        visible={screen === 'list'}
        title={trip.data.trip.name}
        days={trip.data.days}
        places={trip.data.places}
        entries={live}
        format={format}
        onClose={() => setScreen(null)}
      />
      <TripDaysView visible={screen === 'tripdays'} days={days} places={places} today={today} current={day?.id ?? null} onPick={pickDay2} onClose={() => setScreen(null)} />
      <BookingsView visible={screen === 'bookings'} entries={live} format={format} onOpen={openBooking} onClose={() => setScreen(null)} />
      <EmergencyView visible={screen === 'emergency'} country={country} hotel={hotel} onClose={() => setScreen(null)} />
      <SettingsView visible={screen === 'settings'} settings={settings} onChange={setSettings} onRefresh={refresh} onClose={() => setScreen(null)} />
    </View>
  );
}

/** A dropped pin (mockup screen 6): how far, how long, directions, and Save as idea. */
function DroppedView({ at, origin, country, saving, onSave, onClose }: { at: LatLng; origin: LatLng | null; country: string | null; saving: boolean; onSave: () => void; onClose: () => void }) {
  const times = useTravelTimes(origin, at);
  const usual = usualMode(times.data);
  const coords = `${at.lat.toFixed(6)}, ${at.lng.toFixed(6)}`;
  const go = () =>
    chooseGetThere({
      dest: { query: coords, lat: at.lat, lng: at.lng },
      mode: usual?.mode === 'drive' ? 'driving' : usual?.mode === 'transit' ? 'transit' : usual ? 'walking' : modeForDistance(origin ? metresBetween(origin, at) : null),
      name: 'Dropped pin',
      country,
      copyText: coords,
    });
  return (
    <View style={{ gap: 10 }}>
      <Pressable accessibilityRole="button" onPress={onClose} hitSlop={10} style={{ alignSelf: 'flex-start' }}>
        <Text style={styles.back}>‹ List</Text>
      </Pressable>
      <Text style={styles.title}>Dropped pin</Text>
      <Text style={styles.sub}>
        {[coords, origin ? distanceLabel(metresBetween(origin, at)) : null, usual ? `${durationText(usual.minutes)} ${usual.mode === 'walk' ? 'walk' : usual.mode === 'transit' ? 'by transit' : 'by car'}` : null]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable accessibilityRole="button" onPress={onSave} disabled={saving} style={[styles.primary, { flex: 1 }]}>
          <Text style={styles.primaryText}>{saving ? 'Saving…' : 'Save as idea'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={go} style={[styles.chipBtn, styles.bigBtn]}>
          <Text style={styles.chipText}>Directions</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => void Clipboard.setStringAsync(coords)} style={[styles.chipBtn, styles.bigBtn]}>
          <Text style={styles.chipText}>Copy</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: t.bg },
  centre: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  header: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', gap: 8 },
  headerMain: { flex: 1, backgroundColor: t.panel, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: t.line },
  headerTitle: { color: t.ink, fontSize: 16, fontWeight: '700' },
  headerSub: { color: t.sub, fontSize: 13, marginTop: 1 },
  menuBtn: { width: 52, borderRadius: 16, backgroundColor: t.panel, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: t.line },
  menuText: { color: t.ink, fontSize: 20 },
  search: { minHeight: 40, borderRadius: 12, backgroundColor: t.chip, color: t.ink, paddingHorizontal: 12, fontSize: 16 },
  chips: { gap: 8, paddingVertical: 10 },
  chipBtn: { minHeight: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: t.chip, justifyContent: 'center', alignItems: 'center' },
  chipOn: { backgroundColor: t.blue },
  chipNear: { borderWidth: 1, borderColor: t.border, backgroundColor: 'transparent' },
  chipText: { color: t.ink, fontSize: 14, fontWeight: '600' },
  chipTextOn: { color: t.onBlue },
  bigBtn: { minHeight: 48, borderRadius: 24 },
  note: { color: t.mute, fontSize: 13, paddingVertical: 6 },
  rowWrap: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.line },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56 },
  rowBtn: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  timeLine: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  rowPressed: { backgroundColor: t.line },
  rowTime: { width: 62, gap: 2 },
  tag: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  tagNext: { color: t.amber },
  tagHotel: { color: '#3CC7B5' },
  time: { color: t.ink, fontSize: 14, fontWeight: '700' },
  rowText: { flex: 1 },
  name: { color: t.ink, fontSize: 16, fontWeight: '600' },
  sub: { color: t.sub, fontSize: 13, marginTop: 1 },
  dist: { color: t.sub, fontSize: 13, fontWeight: '600' },
  back: { color: t.blue, fontSize: 16, fontWeight: '600' },
  title: { color: t.ink, fontSize: 22, fontWeight: '800' },
  primary: { minHeight: 48, borderRadius: 24, backgroundColor: t.blue, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: t.onBlue, fontSize: 16, fontWeight: '800' },
});
