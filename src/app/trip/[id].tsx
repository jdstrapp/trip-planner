import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { AppBar } from '@/components/AppBar';
import { Splitter } from '@/components/Splitter';
import { Button, ConfirmDialog, IconButton, MenuChip, Notice, Segmented } from '@/components/ui';
import { MoneyProvider, useTripMoney } from '@/features/money/money';
import { BudgetView } from '@/features/budget/BudgetView';
import { useEntries, usePlaceGuides, useSaveEntry, useSavePlaceGuide, useTimeFormat, useTrip, useTripCalendar } from '@/data/hooks';
import type { Entry, EntryPayload } from '@/data/models';
import { autoZone, placeAt, type ZoneContext } from '@/domain/zones';
import { type QuickFix } from '@/domain/alerts';
import { addDays, formatDate, todayIn } from '@/domain/dates';
import { applyFilters, defaultFilters, entryStage, typeOptions, type Filters } from '@/domain/filters';
import { markAiFilled } from '@/domain/review';
import type { SearchResult } from '@/domain/search';
import { deviceTimeZone, formatTime, parseTypedTime } from '@/domain/time';
import { FIXED_WARNING, timeFixed } from '@/domain/timing';
import { AddDialog, type AddStart } from '@/features/entries/AddDialog';
import { findPlaces, localForPlace, pinForAddress, refreshPlaceId } from '@/data/maps';
import { needsLocal } from '@/domain/localLanguage';
import { lookUp, outcomeOf, placeIdStale, withPlaceId } from '@/domain/addressCheck';
import { AutoLookup } from '@/features/maps/AutoLookup';
import { hotelRef, judge, keepPin, needsAutoLookup, needsPin, pinQuery } from '@/features/maps/findAll';
import { hoursPlace, needsHours, withGoogleHours } from '@/features/entries/hoursFetch';
import { draftToPayload, entryToDraft, newDraft, type DraftContext, type EntryDraft } from '@/features/entries/draft';
import { toggleStar } from '@/features/entries/panel';
import { LEG_MODES, type LegMode, type PlaceMode } from '@/domain/route';
import { EntryDetails } from '@/features/entries/EntryDetails';
import { QuickAdd, type QuickAddScope } from '@/features/entries/QuickAdd';
import { fixDoneText, fixPayloads } from '@/features/plan/fixes';
import { GuideView } from '@/features/plan/GuideView';
import { Itinerary, type ItineraryProps } from '@/features/plan/Itinerary';
import { type MainView } from '@/features/plan/itineraryRules';
import { SearchDialog } from '@/features/plan/SearchDialog';
import { Toast } from '@/features/plan/shared';
import { CalendarView } from '@/features/calendar/CalendarView';
import { calendarSpan, mondayOf } from '@/domain/calendar';
import { movePayloads, type Move } from '@/features/calendar/moves';
import { reorderPayloads, type DropSpot } from '@/features/plan/reorder';
import { MapHidden } from '@/features/maps/ScopeMap';
import { TripMapPanel } from '@/features/maps/TripMapPanel';
import { ShareDialog } from '@/features/trip/ShareDialog';
import { AlertsDialog, useAlertCount } from '@/features/alerts/AlertsDialog';
import { readEntry, readScope, readView, screenParams } from '@/features/trip/screenState';
import { Sidebar, type Scope } from '@/features/trip/Sidebar';
import { TopBanner } from '@/features/trip/TopBanner';
import { TripEditor } from '@/features/trips/TripEditor';
import { setLastTrip } from '@/lib/lastTrip';
import { canPopOut, openWindow, post, readLastWindows, useWindowMessages, withoutWindow, withWindow, writeLastWindows, type OpenWindow, type WindowKind } from '@/lib/windows';
import { clampPane, PANE_LIMITS, readMapHidden, readPanes, writeMapHidden, writePanes, type Panes } from '@/lib/panes';
import { colors, font, space } from '@/theme/tokens';

const WIDE = 1180;
const MEDIUM = 760;
/** The middle column never gets narrower than this when the side panes are open. */
const MIN_MAIN = 420;

const VIEWS: { value: MainView; label: string }[] = [
  { value: 'itinerary', label: 'Itinerary' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];

/** "February – March 2027": the months the trip covers. */
function monthRange(first: string, last: string): string {
  const name = (d: string, year: boolean) => new Date(`${d.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('en', { month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
  if (first.slice(0, 7) === last.slice(0, 7)) return name(first, true);
  return `${name(first, first.slice(0, 4) !== last.slice(0, 4))} – ${name(last, true)}`;
}

/** True while the owner is typing, so single-key shortcuts do not fire. */
function typingInField(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

export default function TripScreen() {
  const { id, ...params } = useLocalSearchParams<{ id: string; s?: string; v?: string; e?: string }>();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const trip = useTrip(id);
  const entries = useEntries(id);
  const guides = usePlaceGuides(id);
  // Keeps the Google Calendar status at hand, so saves reach Google within seconds (V1.2).
  useTripCalendar(id);
  const format = useTimeFormat();
  const save = useSaveEntry();
  const saveGuide = useSavePlaceGuide(id);

  // The place or day, view and open entry come back from the address after a refresh.
  const [chosenScope, setScope] = useState<Scope>(() => readScope(params.s));
  const [view, setView] = useState<MainView>(() => readView(params.v));
  // One filter for every view and the map (change M).
  const [filters, setFilters] = useState<Filters>(() => defaultFilters('shared'));
  const [calDate, setCalDate] = useState<string | null>(null);
  const [guideOf, setGuideOf] = useState<string | null>(null);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [mapHidden, setMapHidden] = useState(() => readMapHidden());
  const [addAt, setAddAt] = useState<{ date: string; time: string } | null>(null);
  /** Where a new entry goes when added from a place's list or a missing night (else the scope). */
  const [addFor, setAddFor] = useState<{ placeId: string | null; date?: string } | null>(null);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string | null>(() => readEntry(params.e));
  /** Counts entry taps: each one re-centres the map, even on the same entry (owner, Dec 15, 2026). */
  const [taps, setTaps] = useState(0);
  const [newEntry, setNewEntry] = useState<EntryDraft | null>(null);
  const [adding, setAdding] = useState<{ tab?: 'link' | 'manual'; url?: string; title?: string; type?: string } | null>(null);
  const [editingTrip, setEditingTrip] = useState(false);
  const [searching, setSearching] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const alertCount = useAlertCount(id);
  const [toast, setToast] = useState<{ message: string; undo?: EntryPayload } | null>(null);
  const [fixedMove, setFixedMove] = useState<{ e: Entry; m: Move } | null>(null);
  const [panes, setPanes] = useState<Panes>(() => readPanes());
  const [findingPins, setFindingPins] = useState<string | null>(null);
  // The layout never scrolls sideways. A browser may still slide it to show a focused box that is
  // partly outside the window, pushing the sidebar off screen: put it straight back.
  const columnsRef = useRef<ComponentRef<typeof View>>(null);
  /** The width the columns really have (the window less any scroll bar), measured on screen. */
  const [colsWidth, setColsWidth] = useState<number | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    // Nothing from the columns up to the page itself ever scrolls (only the panes inside do).
    const fix = () => {
      let el = columnsRef.current as unknown as HTMLElement | null;
      while (el) {
        if (el.scrollLeft !== 0) el.scrollLeft = 0;
        if (el.scrollTop !== 0) el.scrollTop = 0;
        el = el.parentElement;
      }
      const page = document.scrollingElement;
      if (page && (page.scrollLeft || page.scrollTop)) page.scrollTo(0, 0);
    };
    document.addEventListener('scroll', fix, true);
    window.addEventListener('focusin', fix);
    window.addEventListener('resize', fix);
    return () => {
      window.removeEventListener('resize', fix);
      document.removeEventListener('scroll', fix, true);
      window.removeEventListener('focusin', fix);
    };
  }, []);

  useEffect(() => {
    if (id) setLastTrip(id);
  }, [id]);

  // Keep the address in step with the screen (replaces the address; no new Back step).
  const paramKey = JSON.stringify(screenParams(chosenScope, view, selected));
  useEffect(() => {
    router.setParams(JSON.parse(paramKey) as Record<string, string | undefined>);
    // router is stable; paramKey stands for the screen state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramKey]);

  useEffect(() => {
    writePanes(panes);
  }, [panes]);

  const t = trip.data?.trip;
  const places = useMemo(() => trip.data?.places ?? [], [trip.data]);
  const days = useMemo(() => trip.data?.days ?? [], [trip.data]);
  const all = useMemo(() => entries.data ?? [], [entries.data]);
  // Rates for the CAD amount on every price (V1.3).
  const money = useTripMoney(id, entries.data, trip.data?.places, guides.data);
  // Fall back to the whole trip if the chosen place or day no longer exists after a save.
  const scope = useMemo<Scope>(
    () =>
      (chosenScope.kind === 'place' && !places.some((p) => p.id === chosenScope.id)) ||
      (chosenScope.kind === 'day' && !days.some((d) => d.id === chosenScope.id))
        ? { kind: 'trip' }
        : chosenScope,
    [chosenScope, places, days],
  );
  const scopeDay = scope.kind === 'day' ? days.find((d) => d.id === scope.id) : undefined;
  const scopePlace =
    scope.kind === 'place' ? places.find((p) => p.id === scope.id) : scopeDay?.place_id ? places.find((p) => p.id === scopeDay.place_id) : undefined;
  const guideFor = (key?: string) => (key ? guides.data?.find((g) => g.place_key === key) : undefined);
  // New timed entries use their place's zone: the guide's choice, else worked out from its country or town.
  const zoneCtx: ZoneContext = { days, places, guides: guides.data ?? [], homeZone: t?.home_time_zone || 'UTC' };
  const zone = autoZone(zoneCtx, scopeDay?.date, scopePlace?.id);

  const closeDetails = useCallback(() => {
    setSelected(null);
    setNewEntry(null);
  }, []);

  // Pop-out windows (change H): which are open, the last set for Restore windows, and what
  // the main window tells them (scope, open entry, filter).
  const [wins, setWins] = useState<OpenWindow[]>([]);
  const [lastWins, setLastWins] = useState<OpenWindow[]>(() => (Platform.OS === 'web' ? readLastWindows() : []));
  const [findAsked, setFindAsked] = useState(0);
  const popOut = canPopOut(width);
  const isOpen = (k: WindowKind) => wins.some((w) => w.kind === k);
  useWindowMessages(id, (m) => {
    // The last set (for Restore windows) is what was open before the last window closed.
    if (m.type === 'hello') {
      setWins((w) => withWindow(w, m.win));
      setLastWins(withWindow(wins, m.win));
    }
    if (m.type === 'bye') {
      setWins((w) => withoutWindow(w, m.kind));
      const rest = withoutWindow(wins, m.kind);
      if (rest.length) setLastWins(rest);
      // Closing the details window closes them; the next click shows them here again.
      if (m.kind === 'details') setSelected(null);
    }
    if (m.type === 'select') {
      setNewEntry(null);
      setSelected(m.id);
      setTaps((n) => n + 1);
    }
    if (m.type === 'findPins') setFindAsked((n) => n + 1);
  });
  useEffect(() => {
    if (id) post(id, { type: 'who' });
  }, [id]);
  useEffect(() => {
    writeLastWindows(lastWins);
  }, [lastWins]);
  const stateKey = JSON.stringify({ scope, selected, filters, findingPins, taps });
  useEffect(() => {
    if (id && wins.length) post(id, { type: 'state', state: { scope, selectedId: selected, filters, findingPins, taps } });
    // stateKey stands for its parts; wins.length sends the state to a window that just opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, stateKey, wins.length]);

  // Keyboard: Ctrl/Cmd-K search, Escape closes the panel, left/right move between days.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        setSearching(true);
        return;
      }
      if (searching || adding || editingTrip) return;
      // Escape closes the details panel only when nothing smaller is open: an edit in the panel
      // (which cancels just that edit and marks the key handled) or a pop-up picker.
      if (ev.key === 'Escape' && !ev.defaultPrevented && !typingInField() && !document.querySelector('[aria-modal="true"]')) closeDetails();
      if ((ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && scope.kind === 'day' && !typingInField() && !ev.altKey && !ev.metaKey && !ev.ctrlKey) {
        const i = days.findIndex((d) => d.id === scope.id);
        const next = days[i + (ev.key === 'ArrowLeft' ? -1 : 1)];
        if (next) {
          ev.preventDefault();
          setScope({ kind: 'day', id: next.id });
          setCalDate(next.date);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searching, adding, editingTrip, scope, days, closeDetails]);

  const dismissToast = useCallback(() => setToast(null), []);

  if (trip.isPending || entries.isPending) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} size="large" accessibilityLabel="Loading trip" />
      </View>
    );
  }
  if (trip.error || entries.error || !t) {
    return (
      <View style={styles.shell}>
        <AppBar />
        <View style={styles.content}>
          <Notice tone="error">{(trip.error ?? entries.error)?.message ?? 'This trip could not be loaded.'}</Notice>
          <Button label="Back to Trips" variant="secondary" onPress={() => router.replace('/trips')} />
        </View>
      </View>
    );
  }

  const ctx: DraftContext = {
    days,
    tripStart: t.exact_start_date,
    tripEnd: t.exact_end_date,
    defaultZone: t.home_time_zone,
    // Breakfasts happen the morning after check-in, in that place's time.
    stayZone: (checkIn) => autoZone(zoneCtx, addDays(checkIn, 1)),
    zoneOn: (date) => autoZone(zoneCtx, date),
  };
  const today = todayIn(deviceTimeZone());
  const selectedEntry = selected ? all.find((e) => e.id === selected) ?? null : null;
  const detailsOpen = !!selectedEntry || !!newEntry;

  const select = (eid: string) => {
    setNewEntry(null);
    setSelected(eid);
    setTaps((n) => n + 1);
  };

  // The Days panel sets the scope of every view and the map; Week and Month move to its dates.
  const changeScope = (s: Scope) => {
    setScope(s);
    setGuideOf(null);
    if (s.kind === 'day') {
      const d = days.find((x) => x.id === s.id);
      if (d) setCalDate(d.date);
    } else if (s.kind === 'place') {
      const pl = places.find((x) => x.id === s.id);
      if (pl) setCalDate(pl.first_day);
    } else setCalDate(null);
  };

  const effectiveCalDate = calDate ?? scopeDay?.date ?? (scope.kind === 'place' ? scopePlace?.first_day : undefined) ?? (days.length ? (today >= days[0].date && today <= days[days.length - 1].date ? today : days[0].date) : today);

  async function saveWithUndo(r: { apply: EntryPayload; undo: EntryPayload } | { error: string }, done: string) {
    if ('error' in r) {
      setToast({ message: r.error });
      return;
    }
    try {
      await save.mutateAsync(r.apply);
      setToast({ message: done, undo: r.undo });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'The change could not be saved.' });
    }
  }

  /** The owner's way of getting to an entry on the day route (null = automatic). */
  function setLegMode(e: Entry, mode: LegMode | null) {
    const before = entryToDraft(e, ctx);
    const meta = { ...before.custom_metadata };
    if (mode) meta.leg_mode = mode;
    else delete meta.leg_mode;
    const apply = draftToPayload({ ...before, custom_metadata: meta }, ctx, before);
    const undo = draftToPayload(before, ctx, before);
    if (!apply.ok || !undo.ok) {
      setToast({ message: `Open ${e.title} and fix its details first; then the leg can change.` });
      return;
    }
    const how = mode ? LEG_MODES.find((m) => m.value === mode)!.label.toLowerCase() : 'automatic';
    void saveWithUndo({ apply: apply.payload, undo: undo.payload }, `Getting to ${e.title}: ${how}`);
  }

  /**
   * Looks up an entry's original address with Google and saves Google's address, the Check flag
   * and the pin (change G). Null when the entry cannot be saved as it is.
   */
  async function lookUpEntry(e: Entry) {
    const h = all.find((x) => x.stay && !x.archived_at && x.latitude != null && x.longitude != null && x.place_id === e.place_id) ??
      all.find((x) => x.stay && !x.archived_at && x.latitude != null && x.longitude != null);
    const near = h ? { lat: h.latitude!, lng: h.longitude! } : null;
    const { outcome } = await lookUp((e.address ?? '').trim(), hotelRef(e, all), (q) => findPlaces(q, near), (q) => pinForAddress(q, near));
    const before = entryToDraft(e, ctx);
    // A pin the entry already has stays: exact ones always, any when the lookup found none.
    const looked = { ...before, address_lookup: outcome.lookup, ...keepPin(e, outcome) };
    const out = draftToPayload(await withGoogleHours(looked, hoursPlace(outcome.lookup)), ctx, before);
    if (!out.ok) return null;
    await save.mutateAsync(out.payload);
    return outcome;
  }

  /** The country an entry is in: its stay's, else its day's or its place's. */
  const countryOf = (e: Entry) => e.stay?.country || placeAt(zoneCtx, days.find((d) => d.id === e.day_id)?.date, e.place_id)?.country || null;

  /**
   * A Planned hotel or restaurant gets its name and address in the local language from Google
   * (owner, Dec 13, 2026). An address the owner already wrote is kept.
   */
  async function fillLocal(e: Entry) {
    const want = needsLocal(e, countryOf(e));
    if (!want) return;
    const found = await localForPlace(want.placeId, want.language);
    if (!found?.address) return;
    const before = entryToDraft(e, ctx);
    const out = draftToPayload({ ...before, local_address: found.address, local_name: before.local_name.trim() ? before.local_name : found.name ?? '' }, ctx, before);
    if (out.ok) await save.mutateAsync(out.payload);
  }

  /**
   * A place ID older than 12 months is checked again with Google's free IDs-only lookup (Phase 7).
   * If Google no longer knows the place, the ID goes and directions use the address.
   */
  async function refreshId(e: Entry) {
    const l = e.address_lookup;
    if (!l?.place_id) return;
    const id = await refreshPlaceId(l.place_id);
    const before = entryToDraft(e, ctx);
    const out = draftToPayload({ ...before, address_lookup: withPlaceId(l, id) }, ctx, before);
    if (out.ok) await save.mutateAsync(out.payload);
  }

  /** Opening hours fetched again (missing, or stale before the trip); saved only if they changed. */
  async function refreshHours(e: Entry) {
    const before = entryToDraft(e, ctx);
    const next = await withGoogleHours(before, hoursPlace(e.address_lookup));
    if (next === before) return;
    const out = draftToPayload(next, ctx, before);
    if (out.ok) await save.mutateAsync(out.payload);
  }

  /**
   * Find all on the map: search every entry without an exact pin (by its address, else by its
   * name in its place) and pin the clear answers. One at a time, so the daily limit lasts.
   */
  async function findPins(placeId?: string) {
    if (findingPins) return;
    const hotelPin = (pid: string | null) => {
      const h = all.find((e) => e.stay && !e.archived_at && e.latitude != null && e.longitude != null && (!pid || e.place_id === pid));
      return h ? { lat: h.latitude!, lng: h.longitude! } : null;
    };
    const todo = all.filter((e) => needsPin(e) && (!placeId || e.place_id === placeId));
    let pinned = 0;
    const choose: string[] = [];
    const missed: string[] = [];
    const check: string[] = [];
    for (const [i, e] of todo.entries()) {
      setFindingPins(`${i + 1} of ${todo.length}`);
      const pl = e.place_id ? places.find((x) => x.id === e.place_id) : undefined;
      const q = pinQuery(e, pl ? [pl.name, pl.country].filter(Boolean).join(', ') : null);
      if (!q) {
        missed.push(e.title);
        continue;
      }
      const near = hotelPin(e.place_id) ?? hotelPin(null);
      try {
        // An original address: the full lookup with its Check flag (change G).
        if ((e.address ?? '').trim()) {
          const outcome = await lookUpEntry(e);
          if (!outcome) continue;
          const f = outcome.lookup.flag;
          if (f === 'failed') throw new Error('The map service did not answer.');
          if (!f) pinned += 1;
          else if (f === 'several') choose.push(e.title);
          else if (f === 'not_found') missed.push(e.title);
          else check.push(e.title);
          continue;
        }
        const res = judge(await findPlaces(q.query, near), q.byName, near);
        if (res.kind === 'choose') choose.push(e.title);
        if (res.kind !== 'one') {
          if (res.kind === 'none') missed.push(e.title);
          continue;
        }
        const before = entryToDraft(e, ctx);
        const f = res.found;
        // Found by its name: Google's address becomes the original too, already checked.
        const o = outcomeOf(f.address, f, hotelRef(e, all));
        const out = draftToPayload(
          { ...before, address: before.address.trim() ? before.address : f.address, address_lookup: o.lookup, latitude: o.latitude, longitude: o.longitude, pin_status: o.pin_status },
          ctx,
          before,
        );
        if (!out.ok) {
          missed.push(e.title);
          continue;
        }
        await save.mutateAsync(out.payload);
        pinned += 1;
      } catch (err) {
        setFindingPins(null);
        setToast({ message: `${pinned} placed on the map, then: ${err instanceof Error ? err.message : 'the map service did not answer.'}` });
        return;
      }
    }
    setFindingPins(null);
    const parts = [`${pinned} placed on the map.`];
    if (choose.length) parts.push(`More than one place matches: ${choose.join(', ')} (open each and choose the place).`);
    if (check.length) parts.push(`To check: ${check.join(', ')} (open each: Google's address may be wrong).`);
    if (missed.length) parts.push(`Not found: ${missed.join(', ')}.`);
    setToast({ message: todo.length ? parts.join(' ') : 'Everything with an address is already on the map.' });
  }

  function setPlaceMode(placeKey: string, mode: PlaceMode) {
    saveGuide.mutate({ placeKey, patch: { travel_mode: mode } }, { onError: (err) => setToast({ message: err instanceof Error ? err.message : 'Could not save.' }) });
  }

  /** A calendar drag: a fixed time (booking, journey) asks first (owner, Dec 15, 2026). */
  function moveEntry(e: Entry, m: Move) {
    if (timeFixed(e)) setFixedMove({ e, m });
    else doMove(e, m);
  }

  function doMove(e: Entry, m: Move) {
    const text =
      m.kind === 'time'
        ? `${e.title} moved to ${formatTime(`${String(Math.floor(m.startMin / 60)).padStart(2, '0')}:${String(m.startMin % 60).padStart(2, '0')}`, format)}`
        : m.kind === 'resize'
          ? `${e.title} now ends ${formatTime(`${String(Math.floor(m.endMin / 60)).padStart(2, '0')}:${String(m.endMin % 60).padStart(2, '0')}`, format)}`
          : m.kind === 'stay'
            ? `${m.role === 'arrive' ? 'Planned arrival' : 'Planned departure'} at ${e.title}: ${formatTime(`${String(Math.floor(m.startMin / 60)).padStart(2, '0')}:${String(m.startMin % 60).padStart(2, '0')}`, format)}`
            : m.kind === 'unschedule'
              ? `${e.title} moved to Not scheduled`
              : m.kind === 'allDay'
                ? `${e.title}: times removed, all day ${formatDate(m.date, { weekday: true })}`
                : `${e.title} moved to ${formatDate(m.date, { weekday: true })}`;
    void saveWithUndo(movePayloads(e, m, ctx), text);
  }

  /** A date clicked in Week or Month: that day in the Itinerary. */
  function openCalDay(date: string) {
    const d = days.find((x) => x.date === date);
    if (!d) return;
    changeScope({ kind: 'day', id: d.id });
    setView('itinerary');
  }

  /** A drop in the Itinerary (change P): the new day and the time the owner chose. */
  function reorderEntry(e: Entry, spot: DropSpot, time: string) {
    const parsed = parseTypedTime(time);
    const when = parsed ? ` at ${formatTime(parsed, format)}` : ', no time';
    void saveWithUndo(reorderPayloads(e, spot, time, ctx), `${e.title}: ${formatDate(spot.date, { weekday: true })}${when}`);
  }

  /** The star in Not scheduled (change B): Idea ↔ Shortlisted, or Planned with a date. */
  function starEntry(e: Entry) {
    const before = entryToDraft(e, ctx);
    const after = toggleStar(before);
    const apply = draftToPayload(after, ctx, before);
    const undo = draftToPayload(before, ctx, before);
    if (!apply.ok || !undo.ok) {
      setToast({ message: `Open ${e.title} and fix its details first; then it can be starred.` });
      return;
    }
    void saveWithUndo({ apply: apply.payload, undo: undo.payload }, after.stage === 'idea' ? `${e.title}: star removed` : `${e.title} starred`);
  }

  function startAdd(s: AddStart) {
    setAdding(null);
    setSelected(null);
    const forDate = addFor?.date ?? addAt?.date ?? (addFor ? '' : scopeDay?.date ?? '');
    const init: Partial<EntryDraft> = {
      title: s.title,
      type: s.type,
      stage: forDate ? 'planned' : 'idea',
      place_id: addFor ? addFor.placeId : scopePlace?.id ?? null,
      date: forDate,
      start_time: addAt?.time ?? '',
    };
    setAddAt(null);
    setAddFor(null);
    const addPlace = init.place_id ? places.find((x) => x.id === init.place_id) : undefined;
    if (s.via === 'link') {
      Object.assign(init, { website: s.url, source_url: s.url, source: 'Pasted link', ai_fields: markAiFilled({}, ['title']) });
    }
    const draft = newDraft(t!.id, autoZone(zoneCtx, init.date || null, init.place_id ?? null), init);
    // Stays and rides always need a date: start at the chosen day, else the place's first day, else the trip's first day (never today).
    const firstDay = forDate || (scopeDay?.date ?? addPlace?.first_day ?? days[0]?.date ?? t!.exact_start_date ?? '');
    if (draft.stay) draft.stay.check_in_day = firstDay;
    if (draft.stay && addPlace) draft.stay.place_name = addPlace.name;
    if (draft.transport) draft.transport.dep_date = firstDay;
    setNewEntry(draft);
  }

  function applyFix(fix: QuickFix) {
    void saveWithUndo(fixPayloads(fix, ctx), fixDoneText(fix, (x) => formatTime(x, format), (d) => formatDate(d, { weekday: true })));
  }

  async function undo() {
    const u = toast?.undo;
    if (!u) return;
    try {
      await save.mutateAsync(u);
      setToast({ message: 'Undone' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Undo failed.' });
    }
  }

  function openResult(r: SearchResult) {
    if (r.kind === 'place' || r.kind === 'day') {
      changeScope({ kind: r.kind, id: r.id });
      setView('itinerary');
      return;
    }
    const e = all.find((x) => x.id === r.id);
    if (e?.day_id && days.some((d) => d.id === e.day_id)) changeScope({ kind: 'day', id: e.day_id });
    else if (e?.place_id && places.some((p) => p.id === e.place_id)) changeScope({ kind: 'place', id: e.place_id });
    else changeScope({ kind: 'trip' });
    setView('itinerary');
    // Make sure the shared filter shows it (an archived entry adds Archived, and so on).
    if (e) {
      setFilters((f) => {
        const stage = entryStage(e);
        const next = { ...f, stages: f.stages.includes(stage) ? f.stages : [...f.stages, stage] };
        if (next.types && !next.types.includes(e.type)) next.types = null;
        if (!applyFilters([e], next).length) next.alert = 'all';
        return next;
      });
    }
    select(r.id);
  }

  const quickScope: QuickAddScope =
    scope.kind === 'day' && scopeDay
      ? { kind: 'day', dayId: scopeDay.id, date: scopeDay.date, placeId: scopeDay.place_id }
      : scope.kind === 'place'
        ? { kind: 'place', placeId: scope.id }
        : { kind: 'trip' };
  const quickAdd = (
    <QuickAdd
      tripId={t.id}
      zone={zone}
      scope={quickScope}
      onCreated={select}
      onLink={(url) => setAdding({ tab: 'link', url })}
      onNeedsDetails={(title, type) => startAdd({ via: 'manual', title, type })}
    />
  );


  const wide = width >= WIDE;
  const medium = width >= MEDIUM;
  // The panes always fit the space on screen, leaving the middle column at least MIN_MAIN wide
  // (2 px for the dividers). The details panel gives way first, then the sidebar.
  const room = (colsWidth ?? width) - 2;
  const sideW = medium ? Math.max(PANE_LIMITS.side.min, Math.min(panes.side, room - MIN_MAIN - (wide && selected ? PANE_LIMITS.details.min : 0))) : 0;
  const detailsW = wide
    ? Math.max(PANE_LIMITS.details.min, Math.min(panes.details, room - sideW - MIN_MAIN))
    : Math.min(panes.details, room);

  const guidePlace = guideOf ? places.find((x) => x.id === guideOf) : undefined;
  // The Budget opens in its own window on a computer; elsewhere full-screen over the app (I, H).
  const openBudget = () => {
    if (popOut && openWindow(t.id, { kind: 'budget' })) return;
    if (popOut) setToast({ message: 'The browser blocked the Budget window, so it opens here. Allow pop-ups for this site to open it in its own window.' });
    setBudgetOpen(true);
  };
  const budgetOverlay = budgetOpen ? (
    <View style={styles.guideOverlay} accessibilityViewIsModal>
      <View style={styles.guideHead}>
        <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>
          Budget
        </Text>
        <Button label="Close" variant="secondary" compact onPress={() => setBudgetOpen(false)} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <BudgetView
          tripId={t.id}
          places={places}
          days={days}
          entries={all}
          guides={guides.data ?? []}
          ctx={ctx}
          onOpenEntry={(id) => {
            setBudgetOpen(false);
            select(id);
          }}
        />
      </ScrollView>
    </View>
  ) : null;
  // The Guide opens in its own window on a computer; on an iPad or a phone (or when the
  // browser blocks the window) it opens full-screen over the app with a Close button (H, L).
  const openGuide = (placeId: string) => {
    if (popOut && openWindow(t.id, { kind: 'guide', place: placeId })) return;
    if (popOut) setToast({ message: 'The browser blocked the Guide window, so it opens here. Allow pop-ups for this site to open it in its own window.' });
    setGuideOf(placeId);
  };
  const guideOverlay = guidePlace ? (
    <View style={styles.guideOverlay} accessibilityViewIsModal>
      <View style={styles.guideHead}>
        <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>
          Guide to {guidePlace.name}
        </Text>
        <Button label="Close" variant="secondary" compact onPress={() => setGuideOf(null)} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {guides.error ? <Notice tone="error">{guides.error.message}</Notice> : null}
        <GuideView trip={t} place={guidePlace} places={places} guide={guideFor(guidePlace.place_key)} pending={guides.isPending} />
      </ScrollView>
    </View>
  ) : null;

  const itin: ItineraryProps = {
    trip: t,
    places,
    days,
    entries: all,
    guides: guides.data ?? [],
    scope,
    filters,
    onFilters: setFilters,
    format,
    today,
    selectedId: selected,
    onSelect: select,
    onScope: changeScope,
    closed,
    onToggle: (key, closedNow) => setClosed((c) => ({ ...c, [key]: closedNow })),
    onFix: applyFix,
    onAdd: (placeId, start) => {
      setAddFor({ placeId, date: start?.date });
      setAdding(start ? { tab: 'manual', type: start.type } : {});
    },
    onGuide: openGuide,
    onLegMode: setLegMode,
    onPlaceMode: setPlaceMode,
    onStar: starEntry,
    onReorder: reorderEntry,
    onUnschedule: (e: Entry) => moveEntry(e, { kind: 'unschedule' }),
    quickAdd,
  };

  let body: React.ReactNode;
  if (view === 'itinerary') {
    body = (
      <>
        <Itinerary {...itin} />
        {!all.length ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              No entries yet. Start with where you will stay: choose Add, pick Stay, and enter the town and dates. Places and days build themselves from your stays.
            </Text>
          </View>
        ) : null}
      </>
    );
  } else {
    body = (
      <CalendarView
        trip={t}
        days={days}
        places={places}
        entries={all}
        format={format}
        today={today}
        filters={filters}
        view={view}
        date={effectiveCalDate}
        selectedId={selected}
        onSelect={select}
        onOpenDay={openCalDay}
        onMove={moveEntry}
        onAddAt={(date, time) => {
          setAddAt({ date, time });
          setAdding({ tab: 'manual' });
        }}
        scopePlace={scope.kind === 'place' ? scopePlace : undefined}
        scopeDay={scopeDay}
        onEditTrip={() => setEditingTrip(true)}
      />
    );
    // Below Week and Month, what is not scheduled yet in the scope, to drag onto a day (owner, Dec 13, 2026).
    if (days.length) body = (
      <>
        {body}
        <Itinerary {...itin} unscheduledOnly />
      </>
    );
  }

  // « ‹ › »: days in a day, places in a place, weeks or months in Week and Month.
  const scopeIdx = scope.kind === 'day' ? days.findIndex((d) => d.id === scope.id) : scope.kind === 'place' ? places.findIndex((x) => x.id === scope.id) : -1;
  const stepScope = (to: number) => {
    if (scope.kind === 'day' && days[to]) changeScope({ kind: 'day', id: days[to].id });
    if (scope.kind === 'place' && places[to]) changeScope({ kind: 'place', id: places[to].id });
  };
  let nav: React.ReactNode = null;
  if (view === 'week' && days.length) {
    // Month scrolls up and down through the whole trip, so only Week steps (owner, Dec 13, 2026).
    const unit = 'week';
    const step = (dir: -1 | 1) => setCalDate(addDays(effectiveCalDate, 7 * dir));
    nav = (
      <>
        <IconButton label="First day of the trip" icon="first" onPress={() => setCalDate(days[0].date)} />
        <IconButton label={`Previous ${unit}`} icon="chevronLeft" onPress={() => step(-1)} />
        <IconButton label={`Next ${unit}`} icon="chevronRight" onPress={() => step(1)} />
        <IconButton label="Last day of the trip" icon="last" onPress={() => setCalDate(days[days.length - 1].date)} />
      </>
    );
  } else if (view === 'itinerary' && scopeIdx >= 0) {
    const list = scope.kind === 'day' ? days : places;
    const unit = scope.kind === 'day' ? 'day' : 'place';
    nav = (
      <>
        <IconButton label={`First ${unit}`} icon="first" disabled={scopeIdx === 0} onPress={() => stepScope(0)} />
        <IconButton label={`Previous ${unit}`} icon="chevronLeft" disabled={scopeIdx === 0} onPress={() => stepScope(scopeIdx - 1)} />
        <IconButton label={`Next ${unit}`} icon="chevronRight" disabled={scopeIdx === list.length - 1} onPress={() => stepScope(scopeIdx + 1)} />
        <IconButton label={`Last ${unit}`} icon="last" disabled={scopeIdx === list.length - 1} onPress={() => stepScope(list.length - 1)} />
      </>
    );
  }
  const calTitle =
    view === 'week'
      ? `Week of ${formatDate(mondayOf(effectiveCalDate))}`
      : view === 'month' && days.length
        ? (() => {
            const span = calendarSpan(days, all, today, t.home_time_zone)!;
            return monthRange(span.first, span.last);
          })()
        : null;

  const viewBar = (
    <View style={styles.viewBar}>
      <Segmented
        label="View"
        value={view}
        options={VIEWS}
        onChange={(v) => {
          setGuideOf(null);
          setView(v);
        }}
      />
      {calTitle ? <Text style={styles.calTitle}>{calTitle}</Text> : null}
      {!medium ? (
        <MenuChip
          label="Show"
          value={scope.kind === 'trip' ? 'trip' : `${scope.kind}:${scope.id}`}
          options={[
            { value: 'trip', label: 'Whole trip' },
            ...places.map((p) => ({ value: `place:${p.id}`, label: p.name })),
            ...days.map((d) => ({ value: `day:${d.id}`, label: formatDate(d.date, { weekday: true }) })),
          ]}
          onChange={(v) => {
            if (v === 'trip') changeScope({ kind: 'trip' });
            else {
              const [kind, sid] = v.split(':');
              changeScope({ kind: kind as 'place' | 'day', id: sid });
            }
          }}
        />
      ) : null}
      <View style={{ flex: 1 }} />
      {popOut && !wins.length && lastWins.length ? (
        <Button
          label="Restore windows"
          variant="secondary"
          compact
          icon="open"
          onPress={() => {
            // The app never reopens windows by itself: only this button does (H).
            const blocked = lastWins.filter((w) => !openWindow(t.id, w)).length;
            if (blocked) setToast({ message: `The browser blocked ${blocked === 1 ? 'one window' : `${blocked} windows`}. Allow pop-ups for this site, then choose Restore windows again.` });
          }}
        />
      ) : null}
      <View style={styles.nav}>{nav}</View>
    </View>
  );

  const scopePlaceId = scope.kind === 'trip' ? null : scopePlace?.id ?? null;
  const needPins = all.filter((e) => needsPin(e) && (!scopePlaceId || e.place_id === scopePlaceId)).length;
  const hideMap = (hidden: boolean) => {
    setMapHidden(hidden);
    writeMapHidden(hidden);
  };
  const main = (
    <View style={{ flex: 1 }}>
      {isOpen('map') ? null : mapHidden ? (
        <MapHidden onShow={() => hideMap(false)} />
      ) : (
        // There is only ever one map: while it has its own window, the main view takes the space.
        <TripMapPanel
          scope={scope}
          places={places}
          days={days}
          entries={all}
          guides={guides.data ?? []}
          filters={filters}
          selectedId={selected}
          onSelect={select}
          onHide={() => hideMap(true)}
          onPopOut={popOut ? () => void openWindow(t.id, { kind: 'map' }) : undefined}
          needPins={needPins}
          onFindPins={() => void findPins(scopePlaceId ?? undefined)}
          findingPins={findingPins}
          focus={`${selected}#${taps}`}
        />
      )}
      {viewBar}
      <ScrollView contentContainerStyle={styles.content}>{body}</ScrollView>
    </View>
  );

  // An entry shows in the details window while it is open; a new entry is always written here.
  const details = detailsOpen && !(isOpen('details') && !newEntry) ? (
    <EntryDetails
      key={selectedEntry?.id ?? 'new'}
      trip={t}
      places={places}
      ctx={ctx}
      zones={zoneCtx}
      format={format}
      entry={selectedEntry}
      initialDraft={newEntry ?? undefined}
      allEntries={all}
      onClose={closeDetails}
      onSaved={(savedId) => select(savedId)}
      onOpen={select}
      onPopOut={popOut && selectedEntry && !newEntry ? () => void openWindow(t.id, { kind: 'details' }) : undefined}
      onUndoable={(message, undo) => setToast({ message, undo })}
    />
  ) : null;

  const setPane = (k: keyof Panes) => (v: number) => setPanes((p) => ({ ...p, [k]: clampPane(k, v) }));

  return (
    <MoneyProvider value={money}>
      <View style={[styles.shell, pinned]}>
        <TopBanner
          name={t.name}
          onBack={() => router.replace('/trips')}
          onEditTrip={() => setEditingTrip(true)}
          filters={filters}
          onFilters={setFilters}
          types={typeOptions(all)}
          onSearch={() => setSearching(true)}
          onAdd={() => setAdding({})}
          onShare={() => setSharing(true)}
          onBudget={openBudget}
          onAlerts={() => setAlertsOpen(true)}
          alertCount={alertCount}
          published={!!t.published_at}
          compact={!wide}
        />
        <View ref={columnsRef} style={styles.columns} onLayout={(e) => setColsWidth(Math.round(e.nativeEvent.layout.width))}>
          {medium ? (
            <>
              <View style={{ width: sideW, flexShrink: 0 }}>
                <Sidebar places={places} days={days} scope={scope} onScope={changeScope} />
              </View>
              {wide ? <Splitter label="Resize sidebar" value={panes.side} dir={1} onChange={setPane('side')} /> : null}
            </>
          ) : null}
          <View style={styles.mainCol}>{main}</View>
          {details && wide ? (
            <>
              <Splitter label="Resize details panel" value={panes.details} dir={-1} onChange={setPane('details')} />
              <View style={{ width: detailsW, flexShrink: 0, overflow: 'hidden' }}>{details}</View>
            </>
          ) : null}
          {details && !wide ? <View style={[styles.overlay, medium ? { width: detailsW, borderLeftWidth: 1, borderLeftColor: colors.line } : styles.overlayFull]}>{details}</View> : null}
        </View>

        <AutoLookup entries={all} needs={needsAutoLookup} run={lookUpEntry} />
        <AutoLookup entries={all} needs={(e) => needsHours(e, t.exact_start_date, today)} run={refreshHours} />
        <AutoLookup entries={all} needs={(e) => !!needsLocal(e, countryOf(e))} run={fillLocal} />
        <AutoLookup entries={all} needs={(e) => !e.archived_at && placeIdStale(e.address_lookup)} run={refreshId} />
        <Toast message={toast?.message ?? null} onUndo={toast?.undo ? undo : undefined} onDone={dismissToast} />
        <SearchDialog visible={searching} onClose={() => setSearching(false)} onOpen={openResult} data={{ entries: all, places, days }} />
        <AddDialog
          visible={adding !== null}
          onClose={() => {
            setAdding(null);
            setAddFor(null);
          }}
          onStart={startAdd}
          initial={adding ?? undefined}
        />
        <TripEditor visible={editingTrip} trip={t} onClose={() => setEditingTrip(false)} />
        <ShareDialog visible={sharing} trip={t} onClose={() => setSharing(false)} />
        <AlertsDialog visible={alertsOpen} tripId={t.id} today={today} onClose={() => setAlertsOpen(false)} />
        {guideOverlay}
        {budgetOverlay}
        <OnRequest token={findAsked} run={() => void findPins(scopePlaceId ?? undefined)} />
        <ConfirmDialog
          visible={!!fixedMove}
          title={fixedMove ? `Move ${fixedMove.e.title}?` : ''}
          message={FIXED_WARNING}
          confirmLabel="Move anyway"
          onCancel={() => setFixedMove(null)}
          onConfirm={() => {
            if (fixedMove) doMove(fixedMove.e, fixedMove.m);
            setFixedMove(null);
          }}
        />
      </View>
    </MoneyProvider>
  );
}

/** Runs once each time the token goes up: a Find all asked for from the map window. */
function OnRequest({ token, run }: { token: number; run: () => void }) {
  useEffect(() => {
    if (token) run();
    // Only a new request runs it, not a new function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  return null;
}

// On the web the page is pinned to the browser window, so browser zoom (Ctrl + / Ctrl -) or a
// browser scroll can never slide the top bar or the sidebar out of view.
const pinned = (Platform.OS === 'web' ? { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0 } : null) as unknown as ViewStyle | null;

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.bg, overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  columns: { flex: 1, flexDirection: 'row', overflow: 'hidden' },
  mainCol: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, overflow: 'hidden' },
  overlay: { position: 'absolute', top: 0, bottom: 0, right: 0, backgroundColor: colors.card, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 20 },
  overlayFull: { left: 0 },
  viewBar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.line },
  calTitle: { fontFamily: font.family, fontSize: 15, fontWeight: '700', color: colors.ink },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  guideOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg, zIndex: 20 },
  guideHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, paddingHorizontal: space.xl, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.card },
  content: { padding: space.xl, gap: space.lg, maxWidth: 1040, width: '100%', alignSelf: 'center', paddingBottom: 96 },
  title: { fontFamily: font.family, fontSize: 26, fontWeight: '700', color: colors.ink },
  empty: { padding: space.xl, borderRadius: 10, borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
  emptyText: { fontFamily: font.family, fontSize: 15, color: colors.ink, lineHeight: 21 },
});
