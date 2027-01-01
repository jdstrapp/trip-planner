// iPhone trip (V3.1 and V3.2, doc 14 and the iPhone mockup): a map of the day with a panel under
// it, or the whole trip as an Itinerary (chosen in the ☰ menu, beside the search).
// The panel lists the day's flights, trains and ferries and the hotel, then the day's timed
// stops in order, then the starred places and the rest, nearest first; tap one for its details and the ways to get there.
// Long-press the map to drop a pin and save it as an idea. The phone also makes these changes:
// Star, Plan a time and Unplan (change requests 49 and 50), which need a connection, and the
// journal (V3.4), which does not. What's here? (V3.4) asks Claude about what is in front of you.
import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView, type SFSymbol } from 'expo-symbols';

import { useEntries, usePlaceGuides, useSaveEntry, useTimeFormat, useTrip } from '@/data/hooks';
import type { Entry, TripDay } from '@/data/models';
import { formatDate, todayIn } from '@/domain/dates';
import { weekdayOf } from '@/domain/hours';
import { localLanguage } from '@/domain/localLanguage';
import { timeFixed } from '@/domain/timing';
import { durationText, metresBetween, transportQuery } from '@/domain/route';
import { deviceTimeZone, formatTime, utcToLocal } from '@/domain/time';
import { draftToPayload, newDraft } from '@/features/entries/draft';
import { mapTarget } from '@/features/entries/facts';
import { tripContexts } from '@/features/trip/tripContexts';
import { DroppedCard } from '@/features/travel/DroppedCard';
import { spotAt, type Spot } from '@/features/capture/where';
import { findPlaces } from '@/data/maps';
import { DayLine } from '@/features/travel/DayLine';
import { itineraryDays } from '@/features/travel/itinerary';
import { ItineraryView } from '@/features/travel/ItineraryView';
import { EntryView } from '@/features/travel/EntryView';
import { EmergencyView, GuideView, SettingsView, TripDaysView } from '@/features/travel/MenuScreens';
import { AlertsCard, AlertsView, NotificationsCard } from '@/features/travel/AlertsScreens';
import { syncNearby } from '@/features/alerts/nearby';
import { FarRecheck } from '@/features/maps/FarRecheck';
import { useMarkBriefingSeen } from '@/features/widget/WidgetKeeper.ios';
import { widgetMarks } from '@/domain/alertMarks';
import { useBriefings } from '@/data/alerts';
import { EditView } from '@/features/travel/EditView';
import { entryRefs } from '@/features/maps/findAll';
import { PlanView } from '@/features/travel/PlanView';
import { useJournal } from '@/data/journal';
import { stars, withQueued } from '@/domain/journal';
import { ideaDescription, keptAnswer } from '@/features/capture/answer';
import { WhatsThisView, type SavedAnswer } from '@/features/capture/WhatsThisView';
import { JournalView } from '@/features/journal/JournalView';
import { MomentView, type MomentStart } from '@/features/journal/MomentView';
import { keepPhoto, ownPhoto } from '@/features/journal/photos';
import type { EntryPhoto } from '@/features/travel/photos';
import { useSendWaiting, useWaiting } from '@/features/journal/queue';
import { canPlan, pinPayload, planPayload, unplanPayload } from '@/features/travel/edits';
import { useQuickStar } from '@/features/travel/useQuickStar';
import { MoneyProvider, useTripMoney } from '@/features/money/money';
import type { DraftResult } from '@/features/entries/draft';
import { TripMenu, type TripMenuItem } from '@/features/travel/TripMenu';
import { Glass } from '@/features/travel/Glass';
import { Tap } from '@/features/travel/Tap';
import { goDirect } from '@/features/travel/getThere';
import { useSideSwipe } from '@/features/travel/swipe';
import { useTravelSettings } from '@/features/travel/settings';
import { DirectionsBox, type BoxTarget } from '@/features/travel/DirectionsBox';
import { driverTextFor } from '@/features/travel/DriverCard';
import type { MapMark } from '@/features/travel/mapTypes';
import { Sheet, useSheetHeights, type SheetLevel } from '@/features/travel/Sheet';
import { t } from '@/features/travel/theme';
import {
  bookingList,
  centreOf,
  CHIPS,
  countryOf,
  dayHotel,
  dayHotels,
  neighbourId,
  dayOfTrip,
  distanceLabel,
  originFor,
  otherDate,
  emptyMessage,
  hoursOf,
  isStarred,
  localStart,
  MODE_ICON,
  NEARBY,
  nearbySearchUrl,
  openStatus,
  panelRows,
  pickDay,
  pinOf,
  rideApps,
  toggleChip,
  tripMatches,
  type Chip,
  type LatLng,
  type PanelRow,
} from '@/features/travel/travel';
import { TravelMap } from '@/features/travel/TravelMap';
import { usualMode, useTravelTimes } from '@/features/travel/useTravelTimes';
import { usePinPhotos, useTripPhotosOffline } from '@/features/travel/usePhotos';

/** Where you are, while the screen is open (only with permission; never stored). */
function useYou(): LatLng | null {
  const [you, setYou] = useState<LatLng | null>(null);
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let gone = false;
    void (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted' || gone) return;
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 40 }, (p) => setYou({ lat: p.coords.latitude, lng: p.coords.longitude }));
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
  // entry, go and open come from a notification tap (V3.3): an entry (go = its directions) or the briefings.
  const { id, entry: entryParam, go, open } = useLocalSearchParams<{ id: string; entry?: string; go?: string; open?: string }>();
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
  // On Wi-Fi, the trip's Wikimedia photos go into the offline copy in the background (change request 55).
  useTripPhotosOffline(entries.data);

  const [dayId, setDayId] = useState<string | null>(null);
  const [level, setLevel] = useState<SheetLevel>(1);
  const [chips, setChips] = useState<Chip[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [dropped, setDropped] = useState<LatLng | null>(null);
  const [box, setBox] = useState<BoxTarget | null>(null);
  /** Directions lie over the panel, never over the map (change request 35). */
  const showBox = (b: BoxTarget) => {
    setLevel((l) => Math.min(l, 1) as SheetLevel);
    setBox(b);
  };
  const [screen, setScreen] = useState<null | 'tripdays' | 'emergency' | 'settings' | 'guide' | 'alerts' | 'journal'>(null);
  const [asking, setAsking] = useState<{ about: string; at: LatLng | null; entryId?: string } | null>(null);
  const [moment, setMoment] = useState<MomentStart | null>(null);
  const [planFor, setPlanFor] = useState<Entry | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [settings, setSettings] = useTravelSettings();
  const qc = useQueryClient();
  const view = settings.view;
  const topBar = insets.top + 60;

  const days = useMemo(() => [...(trip.data?.days ?? [])].sort((a, b) => a.date.localeCompare(b.date)), [trip.data]);
  const places = trip.data?.places ?? [];
  const today = todayIn(deviceTimeZone());
  const day: TripDay | null = days.find((d) => d.id === dayId) ?? pickDay(days, today);
  const isToday = !!day && day.date === today;
  const live = useMemo(() => (entries.data ?? []).filter((e) => !e.archived_at), [entries.data]);

  const place = places.find((p) => p.id === day?.place_id) ?? null;
  const country = place?.country ?? countryOf(places, day?.place_id ?? null);
  const language = localLanguage(country);
  // This morning's hotel until the day's first flight, train or ferry leaves (change request 53).
  const hotel = day ? dayHotel(live, day, today, now.time) : null;
  // Distances count from the day's hotel closest to each stop (change request 111).
  const hotelPins = (day ? dayHotels(live, day) : []).map(pinOf).filter((p): p is LatLng => !!p);
  const dayPins = live
    .filter((e) => day && e.place_id === day.place_id)
    .map(pinOf)
    .filter((p): p is LatLng => !!p);
  const centre = centreOf(dayPins);
  const originOf = (to: LatLng | null) => originFor(to, you, hotelPins, centre);

  const allRows = day
    ? panelRows({
        day,
        entries: live,
        originOf: (to) => originOf(to).at,
        isToday,
        nowTime: now.time,
        chips,
        today,
      })
    : [];
  const q = search.trim().toLowerCase();
  // The journeys and the hotel stay at the top whatever the search (change requests 47 and 53).
  const rows = q ? allRows.filter((r) => r.group === 'top' || r.entry.title.toLowerCase().includes(q) || (r.entry.local_name ?? '').toLowerCase().includes(q)) : allRows;
  // The search covers the whole trip (change request 43): matches on other days show below.
  const elsewhere = tripMatches(live, q).filter((m) => !rows.some((r) => r.entry.id === m.entry.id));

  const marks: MapMark[] = (() => {
    let n = 0;
    return rows.flatMap((r): MapMark[] => {
      const at = pinOf(r.entry);
      if (!at) return [];
      if (r.role === 'hotel' || r.role === 'checkout') return [{ id: r.entry.id, at, label: r.entry.title, kind: 'hotel' }];
      if (r.role === 'next') return [{ id: r.entry.id, at, label: r.entry.title, kind: 'next' }];
      if (r.time)
        return [
          {
            id: r.entry.id,
            at,
            label: r.entry.title,
            kind: 'stop',
            number: String(++n),
          },
        ];
      return [{ id: r.entry.id, at, label: r.entry.title, kind: 'near' }];
    });
  })();

  // The map's stop numbers, shown in small print on their list rows (change request 66).
  const pinNumber = new Map(marks.flatMap((m) => (m.number ? [[m.id, m.number] as const] : [])));

  // An entry opened from the Itinerary or All bookings may not be in the panel's list (a flight,
  // a check-out): show it all the same, and put it on the map.
  const chosen = selected ? (live.find((e) => e.id === selected) ?? null) : null;
  const chosenStart = chosen ? localStart(chosen) : null;
  const chosenPin = chosen ? pinOf(chosen) : null;
  const chosenFrom = originOf(chosenPin).at;
  const row: PanelRow | null =
    rows.find((r) => r.entry.id === selected) ??
    (chosen
      ? {
          entry: chosen,
          role: 'near',
          group: isStarred(chosen) ? 'starred' : 'other',
          time: chosenStart && chosenStart.date === day?.date ? chosenStart.time : null,
          fixed: timeFixed(chosen),
          metres: chosenFrom && chosenPin ? metresBetween(chosenFrom, chosenPin) : null,
        }
      : null);
  const rowOrigin = originOf(row ? pinOf(row.entry) : null);
  const boxOrigin = originOf(box?.dest.lat != null && box.dest.lng != null ? { lat: box.dest.lat, lng: box.dest.lng } : null);
  const anyFromHotel = rows.some((r) => {
    const at = pinOf(r.entry);
    return !!at && originOf(at).fromHotel;
  });
  const mapMarks: MapMark[] =
    chosen && chosenPin && !marks.some((m) => m.id === chosen.id) ? [...marks, { id: chosen.id, at: chosenPin, label: chosen.title, kind: 'near' }] : marks;

  const pickDay2 = (d: TripDay) => {
    setDayId(d.id);
    setSelected(null);
    setDropped(null);
    setBox(null);
    setScreen(null);
  };
  const dayIndex = day ? days.findIndex((d) => d.id === day.id) : -1;
  const moveDay = (by: number) => {
    const d = days[dayIndex + by];
    if (d) pickDay2(d);
  };
  /** Show an entry on the map: its day (if it has one), else a day in its place, then the entry. */
  const openFromItinerary = (e: Entry, date: string | null) => {
    const d = date ? days.find((x) => x.date === date) : e.place_id && e.place_id !== day?.place_id ? days.find((x) => x.place_id === e.place_id) : undefined;
    if (d) setDayId(d.id);
    setChips([]);
    setSearch('');
    setDropped(null);
    setBox(null);
    setSelected(e.id);
    setLevel((l) => Math.max(l, 1) as SheetLevel);
    setSettings({ view: 'map' });
  };

  // The ☰ menu (change requests 40 and 45): Itinerary (or Map) first; All bookings is gone, as the
  // Itinerary shows every booking.
  // Seven items in three sections (change request 101). Trip days opens from the date, What's here?
  // from the map, and About is in Settings.
  const menuItems: TripMenuItem[] = [
    view === 'map'
      ? { id: 'view', section: 'trip', label: 'Itinerary', icon: 'list.bullet', run: () => setSettings({ view: 'itinerary' }) }
      : { id: 'view', section: 'trip', label: 'Map', icon: 'map', run: () => setSettings({ view: 'map' }) },
    { id: 'journal', section: 'trip', label: 'Journal', icon: 'book.closed', run: () => setScreen('journal') },
    { id: 'guide', section: 'trip', label: 'Guide', icon: 'book', run: () => setScreen('guide') },
    { id: 'alerts', section: 'trip', label: 'Briefings and alerts', icon: 'newspaper', run: () => setScreen('alerts') },
    { id: 'emergency', section: 'help', label: 'Emergency', icon: 'staroflife.fill', red: true, run: () => setScreen('emergency') },
    { id: 'trips', section: 'app', label: 'All trips', icon: 'suitcase', run: () => router.replace('/trips') },
    { id: 'settings', section: 'app', label: 'Settings', icon: 'gearshape', run: () => setScreen('settings') },
  ];
  const refresh = () => {
    for (const key of [['trips'], ['trip', id], ['entries', id], ['guides', id], ['profile'], ['briefings', id], ['trip_alerts', id], ['journal', id]]) void qc.invalidateQueries({ queryKey: key });
  };
  // Offline (or Supabase unreachable): the copy saved on the phone stays on screen.
  const offline = !!(trip.error || entries.error) && !!trip.data && !!entries.data;
  // Star, Plan and Unplan (change requests 49 and 50), with the website's rules.
  const context = () => tripContexts(trip.data!.trip, trip.data!.days, trip.data!.places, guides.data ?? []).ctx;
  const star = useQuickStar(id, context, offline);
  const change = (r: DraftResult, after?: (id: string) => void) => {
    if (offline) return Alert.alert('No connection', 'Changes need a connection. Try again when you are online.');
    if (!r.ok) return Alert.alert('Could not save', Object.values(r.errors).join('\n'));
    save.mutate(r.payload, {
      onSuccess: (saved) => after?.(saved),
      onError: (err) => Alert.alert('Could not save', err.message),
    });
  };
  const planStart = planFor ? (localStart(planFor)?.date ?? days.find((d) => d.id === planFor.day_id)?.date ?? pickDay(days, today)?.date ?? null) : null;
  const planTime = planFor ? (localStart(planFor)?.time ?? null) : null;
  const searchNear = (query: string) => void Linking.openURL(nearbySearchUrl(query, you));
  /** The trip's place an entry is in, for searches by name. */
  const townOf = (e: Entry) => places.find((p) => p.id === e.place_id) ?? null;
  // An entry without a pin (a shared web page, say): look it up and choose (change request 86).
  const findPin = async (e: Entry) => {
    if (offline) return Alert.alert('No connection', 'Finding a place needs a connection. Try again when you are online.');
    try {
      // A flight, train or ferry is found by where it leaves from (change request 110).
      const tr = e.transport;
      const from = tr ? transportQuery(tr.origin, tr.transport_mode) : null;
      const list = (
        from
          ? await findPlaces(from, null, tr!.transport_mode === 'flight' ? 'airport' : tr!.transport_mode === 'train' ? 'train_station' : null)
          : await findPlaces(mapTarget(e, townOf(e)).query, e.place_id === day?.place_id ? centreOf(dayPins) : null)
      ).slice(0, 4);
      if (!list.length) return Alert.alert('Nothing found', `Google found no place for "${e.title}". Tap Edit to give it a fuller name or an address.`);
      const options = [...list.map((f) => (f.address.startsWith(f.name) ? f.address : `${f.name}, ${f.address}`)), 'Cancel'];
      ActionSheetIOS.showActionSheetWithOptions({ options, cancelButtonIndex: list.length, title: `Which place is "${e.title}"?` }, (i) => {
        if (i < list.length) change(pinPayload(e, context(), list[i]));
      });
    } catch (err) {
      Alert.alert('Could not look it up', err instanceof Error ? err.message : 'Try again.');
    }
  };
  /** Asks for a name first: "Dropped pin" says nothing later (change request 87). */
  const nameDropped = (suggested: string) =>
    Alert.prompt(
      'Save as an idea',
      `It goes under ${place?.name ?? 'the trip'}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Save', onPress: (name?: string) => saveDropped(name?.trim() || suggested || 'Dropped pin') },
      ],
      'plain-text',
      suggested,
    );
  const saveDropped = (title: string) => {
    if (!dropped || !trip.data || !day) return;
    const { ctx } = tripContexts(trip.data.trip, trip.data.days, trip.data.places, guides.data ?? []);
    const coords = `${dropped.lat.toFixed(6)}, ${dropped.lng.toFixed(6)}`;
    const draft = newDraft(id, ctx.defaultZone, {
      title: title.slice(0, 200),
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
        Alert.alert('Saved as an idea', `"${title}" is under ${place?.name ?? 'the trip'}.`);
      },
      onError: (e) => Alert.alert('Could not save', e.message),
    });
  };

  // The journal and What's here? (V3.4). One page closes before the next opens: iOS cannot slide
  // two in at once.
  useSendWaiting();
  const journal = useJournal(id);
  const waiting = useWaiting();
  const journalLines = (entryId: string) =>
    withQueued(journal.data ?? [], waiting, id)
      .filter((m) => m.entry_id === entryId)
      .map((m) => [formatDate(utcToLocal(m.happened_at, m.time_zone).date), stars(m.rating), m.had, m.note].filter(Boolean).join(' · '));
  /** Your photos of an entry: its journal's, and the one an idea was saved with (change request 104). */
  const ownPhotos = (entryId: string) =>
    [ownPhoto(entryId, null), ...withQueued(journal.data ?? [], waiting, id).filter((m) => m.entry_id === entryId && m.has_photo).map((m) => ownPhoto(m.id, m.had))].filter((p): p is EntryPhoto => !!p);
  const swap = (close: () => void, open: () => void) => {
    close();
    setTimeout(open, 600);
  };
  const nearNames = (at: LatLng) =>
    live
      .map((e) => ({ name: e.title, at: pinOf(e) }))
      .filter((x): x is { name: string; at: LatLng } => !!x.at)
      .map((x) => ({ name: x.name, metres: metresBetween(at, x.at) }))
      .filter((x) => x.metres <= 400)
      .sort((a, b) => a.metres - b.metres)
      .slice(0, 8);
  /** An answer kept as an idea at its place on the map; everything Claude wrote is marked To check. */
  const saveAnswer = ({ answer, at, photo }: SavedAnswer) => {
    if (!trip.data || !day) return;
    const ctx = context();
    const now2 = new Date().toISOString();
    const draft = newDraft(id, ctx.defaultZone, {
      title: answer.name,
      type: 'Sites',
      place_id: day.place_id,
      description: ideaDescription(answer),
      local_name: answer.local_name ?? '',
      address: at ? `${at.lat.toFixed(6)}, ${at.lng.toFixed(6)}` : '',
      latitude: at?.lat ?? null,
      longitude: at?.lng ?? null,
      pin_status: at ? 'approximate' : 'missing',
      source: "What's this? (Claude)",
      source_url: answer.sources[0]?.url ?? '',
      ai_fields: Object.fromEntries(['title', 'type', 'description', ...(answer.local_name ? ['local_name'] : [])].map((f) => [f, now2])),
    });
    change(draftToPayload(draft, ctx), (entryId) => {
      const told = () => Alert.alert('Saved as an idea', `"${answer.name}" is under ${place?.name ?? 'the trip'}, marked To check.`);
      if (!photo) return told();
      void keepPhoto(entryId, photo).then(told, () => Alert.alert('Saved as an idea', `"${answer.name}" is under ${place?.name ?? 'the trip'}, but its photo could not be kept with it.`));
    });
  };

  // Sideways swipes (change request 37): ← next day, → previous day; on an entry, the next or
  // previous entry (71); on the Itinerary → back to the map. The iPhone's own back swipe is off for this screen.
  const goDay = useCallback(
    (by: number) => {
      const d = days[dayIndex + by];
      if (!d) return;
      setDayId(d.id);
      setSelected(null);
      setDropped(null);
      setBox(null);
    },
    [days, dayIndex],
  );
  const nextDay = useCallback(() => goDay(1), [goDay]);
  const prevDay = useCallback(() => goDay(-1), [goDay]);
  const backToList = useCallback(() => {
    setSelected(null);
    setDropped(null);
    setBox(null);
  }, []);
  const backToMap = useCallback(() => setSettings({ view: 'map' }), [setSettings]);
  // On an entry (change request 71): ← the next entry on the list, → the previous one; nothing at
  // either end. Back to the list: ‹ List, or pull the details down.
  const goEntry = (by: 1 | -1) => {
    const to = neighbourId(
      rows.map((r) => r.entry.id),
      selected,
      by,
    );
    if (to) {
      setBox(null);
      setSelected(to);
    }
  };
  const nextEntry = () => goEntry(1);
  const prevEntry = () => goEntry(-1);
  const listSwipe = useSideSwipe(nextDay, prevDay);
  const entrySwipe = useSideSwipe(nextEntry, prevEntry);
  const itinerarySwipe = useSideSwipe(null, backToMap);
  const edgeSwipe = useSideSwipe(null, view === 'itinerary' ? backToMap : selected ? prevEntry : dropped ? backToList : prevDay);

  // Nearby alerts (V3.3): a running trip's places are watched on the phone.
  useEffect(() => {
    if (trip.data && entries.data) void syncNearby(trip.data.trip, entries.data).catch(() => undefined);
  }, [trip.data, entries.data]);

  // Opening Briefings and alerts takes the briefing mark off the widget (WidgetKeeper).
  const briefings = useBriefings(id);
  const markSeen = useMarkBriefingSeen();
  const { briefingId } = widgetMarks(briefings.data, undefined, today, null);
  useEffect(() => {
    if (screen === 'alerts' && briefingId) markSeen(briefingId);
  }, [screen, briefingId, markSeen]);

  // A notification tap: open the briefings, or the entry (with its directions for Directions).
  const opened = useRef<string | null>(null);
  useEffect(() => {
    const key = `${open ?? ''}|${entryParam ?? ''}|${go ?? ''}`;
    const list = entries.data;
    if (key === '||') opened.current = null;
    if (key === '||' || opened.current === key || !list) return;
    // Run after this render (the tap arrives from outside React, like a link).
    // A new entry may not be in the list yet (Show it, just after sharing): wait for the new list.
    if (entryParam && entries.isFetching && !list.some((x) => x.id === entryParam)) return;
    const timer = setTimeout(() => {
      opened.current = key;
      // Handled: the same notification or widget tap works again later.
      router.setParams({ entry: undefined, go: undefined, open: undefined });
      if (open === 'alerts') return setScreen('alerts');
      // The widget's What's here?: the page opens, and asks only when you tap.
      if (open === 'here') return setAsking({ about: '', at: null });
      if (open === 'journal') return setMoment({});
      const e = list.find((x) => x.id === entryParam && !x.archived_at);
      if (!e) return;
      openFromItinerary(e, localStart(e)?.date ?? null);
      if (!go) return;
      const pin = pinOf(e);
      const target = mapTarget(e, townOf(e));
      showBox({
        name: e.title,
        dest: { query: target.query, placeId: target.placeId, lat: pin?.lat, lng: pin?.lng },
        hours: hoursOf(e),
        copyText: e.local_address || e.address_lookup?.google || e.address || target.query,
        driver: driverTextFor(e, language),
        metres: null,
      });
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entryParam, go, entries.data, entries.isFetching]);

  // Local amounts in descriptions and Guides get an approximate CAD value (change request 67).
  const money = useTripMoney(id, entries.data, trip.data?.places, guides.data);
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
        <Tap onPress={() => router.replace('/trips')} style={styles.chipBtn}>
          <Text style={styles.chipText}>Trips</Text>
        </Tap>
      </View>
    );
  }

  return (
    <MoneyProvider value={money}>
    <View style={styles.page}>
      {view === 'itinerary' ? (
        <View style={{ flex: 1, paddingTop: topBar }} {...itinerarySwipe}>
          <ItineraryView
            days={itineraryDays(trip.data.days, live)}
            today={today}
            format={format}
            search={search}
            topInset={0}
            bottomInset={insets.bottom}
            undated={bookingList(live)
              .filter((b) => !b.date)
              .map((b) => b.entry)}
            onOpen={openFromItinerary}
          />
        </View>
      ) : null}
      {view === 'map' ? (
        <TravelMap
          topInset={topBar}
          marks={mapMarks}
          selectedId={selected}
          dropped={dropped}
          fitKey={day?.place_id ?? day?.id ?? ''}
          bottomInset={heights[box ? 1 : Math.min(level, 1)]}
          you={you}
          onSelect={(mid) => {
            setDropped(null);
            setBox(null);
            setSelected(mid);
            setLevel((l) => Math.max(l, 1) as SheetLevel);
          }}
          onDrop={(at) => {
            setSelected(null);
            setBox(null);
            setDropped(at);
            setLevel((l) => Math.max(l, 1) as SheetLevel);
          }}
          onWhatsThis={() => setAsking({ about: '', at: null })}
          onJournal={() => setMoment({})}
        />
      ) : null}

      {view === 'map' ? (
        <Sheet level={level} onLevel={setLevel} hidden={!!box}>
          {day ? (
            <DayLine
              title={`${formatDate(day.date, { weekday: true })}${isToday ? ' · Today' : ''}`}
              sub={[dayOfTrip(days, day), place?.name, offline ? 'Offline copy' : null].filter(Boolean).join(' · ')}
              hasPrev={dayIndex > 0}
              hasNext={dayIndex < days.length - 1}
              onPrev={() => moveDay(-1)}
              onNext={() => moveDay(1)}
              onPick={() => setScreen('tripdays')}
            />
          ) : null}
          {dropped ? (
            <DroppedView key={`${dropped.lat},${dropped.lng}`} at={dropped} origin={originOf(dropped).at} units={settings.units} onDirections={showBox} saving={save.isPending} onSave={nameDropped} onAsk={() => setAsking({ about: '', at: dropped })} onJournal={() => setMoment({ at: dropped })} onClose={() => setDropped(null)} />
          ) : row ? (
            <View style={styles.fill} {...entrySwipe}>
              <EntryView
                key={row.entry.id}
                row={row}
                origin={rowOrigin.at}
                fromHotel={rowOrigin.fromHotel}
                isToday={isToday}
                country={country}
                language={language}
                format={format}
                settings={settings}
                onBack={() => setSelected(null)}
                onMode={(m) => setSettings({ lastMode: m })}
                onStar={() => star(row.entry)}
                onPlan={canPlan(row.entry) ? () => setPlanFor(row.entry) : undefined}
                onUnplan={canPlan(row.entry) ? () => change(unplanPayload(row.entry, context())) : undefined}
                onWhatsThis={() => setAsking({ about: row.entry.title, at: pinOf(row.entry), entryId: row.entry.id })}
                onJournal={row.entry.stay || row.entry.transport ? undefined : () => setMoment({ entryId: row.entry.id, at: pinOf(row.entry) })}
                onEdit={() => setEditing(row.entry)}
                onFind={row.entry.transport && !row.entry.transport.origin ? undefined : () => void findPin(row.entry)}
                town={townOf(row.entry)}
                moments={journalLines(row.entry.id)}
                photos={ownPhotos(row.entry.id)}
                busy={save.isPending}
              />
            </View>
          ) : (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
                {CHIPS.map((c) => {
                  const on = chips.includes(c.value);
                  return (
                    <Tap
                      key={c.value}
                      accessibilityRole="togglebutton"
                      accessibilityState={{ checked: on }}
                      onPress={() => setChips(toggleChip(chips, c.value))}
                      hitSlop={5}
                      style={[styles.chipBtn, styles.chipIcon, on && styles.chipOn]}
                    >
                      <SymbolView name={(on ? 'checkmark' : c.icon) as SFSymbol} size={13} tintColor={on ? t.onBlue : t.ink} />
                      <Text style={[styles.chipText, on && styles.chipTextOn]}>{c.label}</Text>
                    </Tap>
                  );
                })}
                {NEARBY.map((n) => (
                  <Tap
                    key={n.value}
                    accessibilityRole="link"
                    accessibilityLabel={n.choices ? `${n.label}: hospital, clinic or pharmacy near you` : `${n.label} near you, in Google Maps`}
                    onPress={() => {
                      const choices = n.choices;
                      if (!choices) return searchNear(n.query);
                      // Medical: Hospital, Clinic or Pharmacy, each its own search (change request 52).
                      const options = [...choices.map((c) => c.label), 'Cancel'];
                      ActionSheetIOS.showActionSheetWithOptions({ options, cancelButtonIndex: choices.length, title: 'Near you, in Google Maps' }, (i) => {
                        if (i < choices.length) searchNear(choices[i].query);
                      });
                    }}
                    hitSlop={5}
                    style={[styles.chipBtn, styles.chipNear, styles.chipIcon]}
                  >
                    <SymbolView name={n.icon as SFSymbol} size={13} tintColor={t.ink} />
                    <Text style={styles.chipText}>{n.label}</Text>
                    <SymbolView name="arrow.up.right" size={11} tintColor={t.sub} />
                  </Tap>
                ))}
              </ScrollView>
              {anyFromHotel ? <Text style={styles.note}>You are away from {place?.name ?? 'this place'}: distances are from your {hotelPins.length > 1 ? 'closest hotel that day' : 'hotel'}.</Text> : null}
              <View style={styles.fill} {...listSwipe}>
                <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}>
                  {!q ? <AlertsCard tripId={id} onOpen={() => setScreen('alerts')} /> : null}
                  {rows.length === 0 ? <Text style={styles.note}>{emptyMessage(chips, !!search.trim())}</Text> : null}
                  {rows.map((r, i) => {
                    const lastTop = r.group === 'top' && rows[i + 1] && rows[i + 1].group !== 'top';
                    const status = isToday ? openStatus(hoursOf(r.entry), weekdayOf(day!.date), now.time) : null;
                    const tag = r.role === 'next' ? 'NEXT' : r.role === 'checkout' ? 'CHECK-OUT' : r.role === 'hotel' ? (rows.some((x) => x.role === 'journey') ? 'TONIGHT' : 'HOTEL') : r.role === 'journey' ? (r.entry.transport?.transport_mode ?? '').toUpperCase() : null;
                    const other = otherDate(r.entry, day!, days);
                    const pin = pinOf(r.entry);
                    const target = mapTarget(r.entry, townOf(r.entry));
                    const dest = { query: target.query, placeId: target.placeId, lat: pin?.lat, lng: pin?.lng };
                    const openBox = () =>
                      showBox({
                        name: r.entry.title,
                        dest,
                        hours: hoursOf(r.entry),
                        copyText: r.entry.local_address || r.entry.address_lookup?.google || r.entry.address || target.query,
                        driver: driverTextFor(r.entry, language),
                        metres: r.metres,
                      });
                    // Straight to the way chosen last (change request 41); the box the first time, or when held.
                    const getThere = () => {
                      const rideUrl = pin ? (rideApps(country, { ...pin, name: r.entry.title })[0]?.url ?? null) : null;
                      if (!settings.lastMode || !goDirect(dest, settings.lastMode, settings.directionsApp, rideUrl)) openBox();
                    };
                    return (
                      <View key={r.entry.id} style={[styles.rowWrap, lastTop && styles.topLine]}>
                        <Tap
                          accessibilityRole="button"
                          onPress={() => {
                            setSelected(r.entry.id);
                            setLevel((l) => Math.max(l, 1) as SheetLevel);
                          }}
                          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                        >
                          <View style={styles.rowTime}>
                            {tag ? <Text style={[styles.tag, r.role === 'next' ? styles.tagNext : styles.tagHotel]}>{tag}</Text> : null}
                            {/* The map's stop number on its own small line above the time (66, 68). */}
                            {pinNumber.has(r.entry.id) ? (
                              <Text style={styles.pinNo} accessibilityLabel={`Map stop ${pinNumber.get(r.entry.id)}`}>
                                {pinNumber.get(r.entry.id)}
                              </Text>
                            ) : null}
                            {r.time ? (
                              <View style={styles.timeLine}>
                                {r.fixed ? <SymbolView name="lock.fill" size={11} tintColor={t.sub} accessibilityLabel="Fixed time" /> : null}
                                {/* One line always: a long am/pm time shrinks a little (68). */}
                                <Text style={styles.time} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                                  {`${r.fixed ? '' : '~'}${formatTime(r.time, format)}`}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <View style={styles.rowText}>
                            <View style={styles.nameLine}>
                              {r.group === 'starred' ? <SymbolView name="star.fill" size={12} tintColor={t.blue} accessibilityLabel="Starred" /> : null}
                              <Text style={[styles.name, { flexShrink: 1 }]} numberOfLines={1}>
                                {r.entry.title}
                              </Text>
                            </View>
                            <Text style={styles.sub} numberOfLines={1}>
                              {[other ? formatDate(other, { weekday: true }) : null, r.entry.type, status].filter(Boolean).join(' · ')}
                            </Text>
                          </View>
                          <Text style={styles.dist}>{distanceLabel(r.metres, settings.units)}</Text>
                        </Tap>
                        {r.entry.website ? (
                          <Tap
                            accessibilityRole="link"
                            accessibilityLabel={`${r.entry.title}: website`}
                            onPress={() => void Linking.openURL(r.entry.website!)}
                            style={styles.rowBtn}
                            hitSlop={4}
                          >
                            <SymbolView name="safari" size={20} tintColor={t.sub} />
                          </Tap>
                        ) : null}
                        <Tap
                          accessibilityRole="button"
                          accessibilityLabel={`${r.entry.title}: directions`}
                          accessibilityHint="Hold for all the ways of getting there"
                          onPress={getThere}
                          onLongPress={openBox}
                          style={styles.rowBtn}
                          hitSlop={4}
                        >
                          <SymbolView name="arrow.triangle.turn.up.right.diamond.fill" size={22} tintColor={t.blue} />
                        </Tap>
                      </View>
                    );
                  })}
                  {elsewhere.length ? <Text style={styles.otherHead}>OTHER DAYS</Text> : null}
                  {elsewhere.map((m) => (
                    <Tap
                      key={m.entry.id}
                      accessibilityRole="button"
                      accessibilityHint="Show it on its day"
                      onPress={() => openFromItinerary(m.entry, m.date)}
                      style={({ pressed }) => [styles.row, styles.otherRow, pressed && styles.rowPressed]}
                    >
                      <View style={styles.rowText}>
                        <Text style={styles.name} numberOfLines={1}>
                          {m.entry.title}
                        </Text>
                        <Text style={styles.sub} numberOfLines={1}>
                          {[m.date ? formatDate(m.date, { weekday: true }) : 'No date', m.entry.type].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                    </Tap>
                  ))}
                </ScrollView>
              </View>
            </>
          )}
        </Sheet>
      ) : null}

      <View style={[styles.top, { paddingTop: insets.top + 6 }, view === 'itinerary' && styles.topSolid]}>
        <View style={styles.topRow}>
          <Glass style={styles.searchBox}>
            <SymbolView name="magnifyingglass" size={16} tintColor={t.sub} />
            <TextInput
            value={search}
            onChangeText={setSearch}
            onFocus={() => {
              if (view !== 'map') return;
              setBox(null);
              setLevel(2);
            }}
            placeholder="Search all entries"
            placeholderTextColor={t.mute}
            style={styles.search}
            clearButtonMode="always"
            returnKeyType="search"
            accessibilityLabel="Search all entries of this trip"
            />
          </Glass>
          <TripMenu items={menuItems}>
            <View accessible accessibilityRole="button" accessibilityLabel="Menu">
              <Glass touch style={styles.menuBtn}>
                <SymbolView name="line.3.horizontal" size={20} tintColor={t.ink} />
              </Glass>
            </View>
          </TripMenu>
        </View>
        {view === 'itinerary' && offline ? <Text style={styles.offline}>Offline copy</Text> : null}
      </View>

      <View style={[styles.edge, { top: topBar }]} {...edgeSwipe} />

      <DirectionsBox
        target={view === 'map' ? box : null}
        minHeight={heights[1]}
        origin={boxOrigin.at}
        country={country}
        isToday={isToday}
        weekday={day ? weekdayOf(day.date) : 0}
        nowTime={now.time}
        settings={settings}
        onMode={(m) => setSettings({ lastMode: m })}
        onClose={() => setBox(null)}
      />
      <TripDaysView visible={screen === 'tripdays'} days={days} places={places} today={today} current={day?.id ?? null} onPick={pickDay2} onClose={() => setScreen(null)} />
      <EmergencyView visible={screen === 'emergency'} country={country} hotel={hotel} onClose={() => setScreen(null)} />
      <GuideView visible={screen === 'guide'} places={places} guides={guides.data ?? []} placeKey={place?.place_key ?? null} onClose={() => setScreen(null)} />
      <PlanView
        key={planFor?.id ?? 'none'}
        visible={!!planFor}
        title={planFor?.title ?? ''}
        days={days}
        places={places}
        date={planStart}
        time={planTime}
        planned={!!(planFor && (planFor.start_at || planFor.day_id))}
        saving={save.isPending}
        onSave={(date, time) => planFor && change(planPayload(planFor, context(), date, time), () => setPlanFor(null))}
        onUnplan={() => planFor && change(unplanPayload(planFor, context()), () => setPlanFor(null))}
        onClose={() => setPlanFor(null)}
      />
      {editing ? (
        <EditView
          key={editing.id}
          entry={editing}
          ctx={context()}
          refs={entryRefs(editing, live, days, places)}
          today={(today >= (days[0]?.date ?? '') ? pickDay(days, today)?.date : days[0]?.date) ?? today}
          offline={offline}
          saving={save.isPending}
          onSave={(r) => change(r, () => setEditing(null))}
          onClose={() => setEditing(null)}
        />
      ) : null}
      <SettingsView
        visible={screen === 'settings'}
        settings={settings}
        onChange={setSettings}
        onRefresh={refresh}
        onClose={() => setScreen(null)}
        extra={<NotificationsCard visible={screen === 'settings'} />}
      />
      {asking ? (
        <WhatsThisView
          tripName={trip.data.trip.name}
          about={asking.about}
          at={asking.at}
          here={you}
          near={nearNames}
          offline={offline}
          onJournal={(s) => swap(() => setAsking(null), () => setMoment({ entryId: asking.entryId, at: s.at, title: s.answer.name, photo: s.photo, about: keptAnswer(s.answer, new Date()) }))}
          onIdea={saveAnswer}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {screen === 'journal' ? (
        <JournalView
          tripId={id}
          entries={entries.data}
          format={format}
          onAdd={() => swap(() => setScreen(null), () => setMoment({}))}
          onEdit={(s) => swap(() => setScreen(null), () => setMoment(s))}
          onClose={() => setScreen(null)}
        />
      ) : null}
      {moment ? (
        <MomentView start={moment} tripId={id} tripName={trip.data.trip.name} entries={live} days={days} here={you} near={nearNames} ctx={context()} offline={offline} onClose={() => setMoment(null)} />
      ) : null}
      <FarRecheck tripId={id} entries={entries.data} days={days} places={places} />
      <AlertsView visible={screen === 'alerts'} tripId={id} onClose={() => setScreen(null)} />
    </View>
    </MoneyProvider>
  );
}

/** A dropped pin (mockup screen 6): where it is, how far, and what you can do there. */
function DroppedView({
  at,
  origin,
  units,
  onDirections,
  saving,
  onSave,
  onAsk,
  onJournal,
  onClose,
}: {
  at: LatLng;
  origin: LatLng | null;
  units: 'km' | 'mi';
  onDirections: (b: BoxTarget) => void;
  saving: boolean;
  /** With a name to suggest: the landmark or street, or ''. */
  onSave: (suggested: string) => void;
  onAsk: () => void;
  onJournal: () => void;
  onClose: () => void;
}) {
  const times = useTravelTimes(origin, at);
  const usual = usualMode(times.data);
  const coords = `${at.lat.toFixed(6)}, ${at.lng.toFixed(6)}`;
  // Where the pin is, in words (Apple's own address lookup, as for the journal).
  const [spot, setSpot] = useState<Spot | null>(null);
  const pictures = usePinPhotos(at, spot?.name ?? null, !!spot);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let gone = false;
    void spotAt(at).then((x) => !gone && setSpot(x));
    return () => {
      gone = true;
    };
    // The view starts anew for each pin (its key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const title = spot?.name ?? spot?.address?.split(',')[0] ?? null;
  const metres = origin ? metresBetween(origin, at) : null;
  return (
    <DroppedCard
      title={title}
      sub={title ? [...(spot?.address?.split(', ').slice(1) ?? []), spot?.town].filter((x, i, all) => x && all.indexOf(x) === i).join(', ') || coords : coords}
      distance={distanceLabel(metres, units)}
      trip={usual ? { icon: MODE_ICON[usual.mode], text: durationText(usual.minutes), spoken: `${durationText(usual.minutes)} ${usual.mode === 'walk' ? 'walk' : usual.mode === 'transit' ? 'by transit' : 'by car'}` } : null}
      photos={pictures.photos}
      photosNear={pictures.near}
      copied={copied}
      saving={saving}
      onDirections={() => onDirections({ name: title ?? 'Dropped pin', dest: { query: coords, lat: at.lat, lng: at.lng }, hours: null, copyText: coords, driver: null, metres })}
      onSave={() => onSave(title ?? '')}
      onAsk={onAsk}
      onJournal={onJournal}
      onCopy={() => {
        void Clipboard.setStringAsync(coords);
        setCopied(true);
      }}
      onClose={onClose}
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: t.bg },
  centre: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 12,
    paddingBottom: 8,
    gap: 8,
  },
  topSolid: {
    backgroundColor: t.bg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.line,
  },
  topRow: { flexDirection: 'row', gap: 8 },
  menuBtn: { width: 48, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  offline: {
    color: t.amber,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  chipRow: { flexGrow: 0, flexShrink: 0 },
  searchBox: { flex: 1, height: 46, borderRadius: 23, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 8 },
  search: { flex: 1, height: 46, color: t.ink, fontSize: 17 },
  chips: { gap: 8, paddingVertical: 10 },
  chipBtn: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    backgroundColor: t.chip,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipOn: { backgroundColor: t.blue },
  chipNear: {
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: 'transparent',
  },
  chipText: { color: t.ink, fontSize: 15, fontWeight: '600' },
  chipTextOn: { color: t.onBlue },
  note: { color: t.mute, fontSize: 13, paddingVertical: 6 },
  topLine: { borderBottomWidth: 2, borderBottomColor: t.border },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.line,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 56,
  },
  rowBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeLine: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  pinNo: {
    alignSelf: 'flex-start',
    minWidth: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: t.pin,
    color: t.sub,
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 12,
    textAlign: 'center',
    overflow: 'hidden',
  },
  rowPressed: { backgroundColor: t.line },
  rowTime: { width: 86, gap: 2, paddingRight: 4 },
  tag: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  tagNext: { color: t.blue },
  tagHotel: { color: t.sub },
  time: { color: t.ink, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  rowText: { flex: 1 },
  name: { color: t.ink, fontSize: 16, fontWeight: '600' },
  sub: { color: t.sub, fontSize: 13, marginTop: 1 },
  dist: { color: t.sub, fontSize: 13, fontWeight: '600' },
  fill: { flex: 1 },
  edge: { position: 'absolute', left: 0, bottom: 0, width: 16 },
  otherHead: { color: t.mute, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, marginTop: 16, marginBottom: 4 },
  otherRow: { paddingLeft: 0 },
  chipIcon: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
