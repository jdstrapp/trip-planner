import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { AppBar } from '@/components/AppBar';
import { Splitter } from '@/components/Splitter';
import { Button, MenuChip, Notice } from '@/components/ui';
import { useEntries, usePlaceGuides, useSaveEntry, useSavePlaceGuide, useTimeFormat, useTrip } from '@/data/hooks';
import type { Entry, EntryPayload } from '@/data/models';
import { autoZone, type ZoneContext } from '@/domain/zones';
import { localSpan, type QuickFix } from '@/domain/alerts';
import { addDays, formatDate, todayIn } from '@/domain/dates';
import { defaultFilters, type AlertFilter, type Filters } from '@/domain/filters';
import { markAiFilled } from '@/domain/review';
import type { SearchResult } from '@/domain/search';
import { deviceTimeZone, formatTime } from '@/domain/time';
import { AddDialog, type AddStart } from '@/features/entries/AddDialog';
import { findPlaces, pinForAddress } from '@/data/maps';
import { lookUp, outcomeOf } from '@/domain/addressCheck';
import { AutoLookup } from '@/features/maps/AutoLookup';
import { hotelRef, judge, keepPin, needsAutoLookup, needsPin, pinQuery } from '@/features/maps/findAll';
import { hoursPlace, needsHours, withGoogleHours } from '@/features/entries/hoursFetch';
import { draftToPayload, entryToDraft, newDraft, type DraftContext, type EntryDraft } from '@/features/entries/draft';
import { LEG_MODES, type LegMode, type PlaceMode } from '@/domain/route';
import { EntryDetails } from '@/features/entries/EntryDetails';
import { QuickAdd, type QuickAddScope } from '@/features/entries/QuickAdd';
import { DayPage } from '@/features/plan/DayPage';
import { fixDoneText, fixPayloads } from '@/features/plan/fixes';
import { ListView } from '@/features/plan/ListView';
import { Overview } from '@/features/plan/Overview';
import { PlacePage, type PlaceTab } from '@/features/plan/PlacePage';
import { SearchDialog } from '@/features/plan/SearchDialog';
import { Toast, type PlanProps } from '@/features/plan/shared';
import { CalendarView } from '@/features/calendar/CalendarView';
import { movePayloads, type Move } from '@/features/calendar/moves';
import type { CalView } from '@/features/calendar/parts';
import { Sidebar, type Scope } from '@/features/trip/Sidebar';
import { TripEditor } from '@/features/trips/TripEditor';
import { setLastTrip } from '@/lib/lastTrip';
import { clampPane, PANE_LIMITS, readPanes, writePanes, type Panes } from '@/lib/panes';
import { colors, font, space } from '@/theme/tokens';

const WIDE = 1180;
const MEDIUM = 760;
/** The middle column never gets narrower than this when the side panes are open. */
const MIN_MAIN = 420;

type Tab = 'plan' | 'list' | 'calendar';
const TABS: { value: Tab; label: string }[] = [
  { value: 'plan', label: 'Plan' },
  { value: 'list', label: 'List' },
  { value: 'calendar', label: 'Calendar' },
];

/** True while the owner is typing, so single-key shortcuts do not fire. */
function typingInField(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const trip = useTrip(id);
  const entries = useEntries(id);
  const guides = usePlaceGuides(id);
  const format = useTimeFormat();
  const save = useSaveEntry();
  const saveGuide = useSavePlaceGuide(id);

  const [chosenScope, setScope] = useState<Scope>({ kind: 'trip' });
  const [tab, setTab] = useState<Tab>('plan');
  const [placeTab, setPlaceTab] = useState<PlaceTab>('plan');
  const [listFilters, setListFilters] = useState<Filters>(() => defaultFilters('list'));
  const [calFilters, setCalFilters] = useState<Filters>(() => defaultFilters('calendar'));
  const [calView, setCalView] = useState<CalView>('week');
  const [calDate, setCalDate] = useState<string | null>(null);
  const [addAt, setAddAt] = useState<{ date: string; time: string } | null>(null);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [newEntry, setNewEntry] = useState<EntryDraft | null>(null);
  const [adding, setAdding] = useState<{ tab?: 'link' | 'manual'; url?: string; title?: string; type?: string } | null>(null);
  const [editingTrip, setEditingTrip] = useState(false);
  const [searching, setSearching] = useState(false);
  const [toast, setToast] = useState<{ message: string; undo?: EntryPayload } | null>(null);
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

  useEffect(() => {
    writePanes(panes);
  }, [panes]);

  const t = trip.data?.trip;
  const places = useMemo(() => trip.data?.places ?? [], [trip.data]);
  const days = useMemo(() => trip.data?.days ?? [], [trip.data]);
  const all = useMemo(() => entries.data ?? [], [entries.data]);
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
  };

  // Scope drives the calendar: a day opens its Day view; a place focuses Week/Month on its dates.
  const changeScope = (s: Scope) => {
    setScope(s);
    if (s.kind !== 'place') setPlaceTab('plan');
    if (s.kind === 'day') {
      const d = days.find((x) => x.id === s.id);
      if (d) {
        setCalView('day');
        setCalDate(d.date);
      }
    } else if (s.kind === 'place') {
      const pl = places.find((x) => x.id === s.id);
      if (pl) setCalDate(pl.first_day);
      if (calView === 'day') setCalView('week');
    }
  };

  // In the Day view with a day selected, the calendar follows the selected day (and the arrow keys).
  const effectiveCalDate =
    calView === 'day' && scopeDay ? scopeDay.date : calDate ?? (days.length ? (today >= days[0].date && today <= days[days.length - 1].date ? today : days[0].date) : today);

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

  function moveEntry(e: Entry, m: Move) {
    const text =
      m.kind === 'time'
        ? `${e.title} moved to ${formatTime(`${String(Math.floor(m.startMin / 60)).padStart(2, '0')}:${String(m.startMin % 60).padStart(2, '0')}`, format)}`
        : m.kind === 'resize'
          ? `${e.title} now ends ${formatTime(`${String(Math.floor(m.endMin / 60)).padStart(2, '0')}:${String(m.endMin % 60).padStart(2, '0')}`, format)}`
          : m.kind === 'stay'
            ? `${m.role === 'arrive' ? 'Planned arrival' : 'Planned departure'} at ${e.title}: ${formatTime(`${String(Math.floor(m.startMin / 60)).padStart(2, '0')}:${String(m.startMin % 60).padStart(2, '0')}`, format)}`
            : `${e.title} moved to ${formatDate(m.date, { weekday: true })}`;
    void saveWithUndo(movePayloads(e, m, ctx), text);
  }

  function openCalDay(date: string) {
    const d = days.find((x) => x.date === date);
    if (d) changeScope({ kind: 'day', id: d.id });
    else {
      setCalView('day');
      setCalDate(date);
    }
  }

  function startAdd(s: AddStart) {
    setAdding(null);
    setSelected(null);
    const init: Partial<EntryDraft> = {
      title: s.title,
      type: s.type,
      stage: scope.kind === 'day' || addAt ? 'planned' : 'idea',
      place_id: scopePlace?.id ?? null,
      date: addAt?.date ?? scopeDay?.date ?? '',
      start_time: addAt?.time ?? '',
    };
    setAddAt(null);
    if (s.via === 'link') {
      Object.assign(init, { website: s.url, source_url: s.url, source: 'Pasted link', ai_fields: markAiFilled({}, ['title']) });
    }
    const draft = newDraft(t!.id, autoZone(zoneCtx, init.date || null, init.place_id ?? null), init);
    // Stays and rides always need a date: start at the chosen day, else the place's first day, else the trip's first day (never today).
    const firstDay = scopeDay?.date ?? scopePlace?.first_day ?? days[0]?.date ?? t!.exact_start_date ?? '';
    if (draft.stay) draft.stay.check_in_day = firstDay;
    if (draft.stay && scopePlace) draft.stay.place_name = scopePlace.name;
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
    if (r.kind === 'place') {
      changeScope({ kind: 'place', id: r.id });
      if (tab === 'calendar') setTab('plan');
    } else if (r.kind === 'day') {
      changeScope({ kind: 'day', id: r.id });
      if (tab === 'calendar') setTab('plan');
    } else {
      const e = all.find((x) => x.id === r.id);
      if (e?.day_id && days.some((d) => d.id === e.day_id)) changeScope({ kind: 'day', id: e.day_id });
      else if (e?.place_id && places.some((p) => p.id === e.place_id)) changeScope({ kind: 'place', id: e.place_id });
      else changeScope({ kind: 'trip' });
      if (e && !e.archived_at && e.stage !== 'planned' && e.stage !== 'done' && tab === 'plan' && !e.place_id) setTab('list');
      if (e?.archived_at) {
        setTab('list');
        setListFilters((f) => (f.stages.includes('archived') ? f : { ...f, stages: [...f.stages, 'archived'] }));
      }
      select(r.id);
    }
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

  const planProps: PlanProps = {
    trip: t,
    places,
    days,
    entries: all,
    format,
    today,
    selectedId: selected,
    onSelect: select,
    onScope: changeScope,
    closed,
    onToggle: (key, closedNow) => setClosed((c) => ({ ...c, [key]: closedNow })),
    onFix: applyFix,
    onAdd: () => setAdding({}),
    onFindPins: (pid) => void findPins(pid),
    findingPins,
  };

  const wide = width >= WIDE;
  const medium = width >= MEDIUM;
  // The panes always fit the space on screen, leaving the middle column at least MIN_MAIN wide
  // (2 px for the dividers). The details panel gives way first, then the sidebar.
  const room = (colsWidth ?? width) - 2;
  const sideW = medium ? Math.max(PANE_LIMITS.side.min, Math.min(panes.side, room - MIN_MAIN - (wide && selected ? PANE_LIMITS.details.min : 0))) : 0;
  const detailsW = wide
    ? Math.max(PANE_LIMITS.details.min, Math.min(panes.details, room - sideW - MIN_MAIN))
    : Math.min(panes.details, room);

  let body: React.ReactNode;
  if (tab === 'calendar') {
    body = (
      <CalendarView
        trip={t}
        days={days}
        places={places}
        entries={all}
        format={format}
        today={today}
        filters={calFilters}
        onFilters={setCalFilters}
        view={calView}
        onView={(v) => {
          // Day view opens on the day in focus (the selected entry's day, or the date being viewed).
          if (v === 'day') {
            const focus = calDate ?? effectiveCalDate;
            const td = days.find((x) => x.date === focus);
            if (td) {
              changeScope({ kind: 'day', id: td.id });
              return;
            }
            if (scope.kind === 'day') changeScope({ kind: 'trip' });
            setCalDate(focus);
          }
          setCalView(v);
        }}
        date={effectiveCalDate}
        onDate={(d) => {
          if (calView === 'day' && scope.kind === 'day') {
            const td = days.find((x) => x.date === d);
            if (td) {
              changeScope({ kind: 'day', id: td.id });
              return;
            }
            changeScope({ kind: 'trip' });
          }
          setCalDate(d);
        }}
        selectedId={selected}
        onSelect={(entryId) => {
          // The selected entry's day becomes the day in focus, so switching to Day view opens on it.
          const e = all.find((x) => x.id === entryId);
          const focus = e ? (localSpan(e)?.startDate ?? e.stay?.check_in_day ?? null) : null;
          if (focus && calView !== 'day') setCalDate(focus);
          select(entryId);
        }}
        onOpenDay={openCalDay}
        onMove={moveEntry}
        onAddAt={(date, time) => {
          setAddAt({ date, time });
          setAdding({ tab: 'manual' });
        }}
        scopePlace={scope.kind === 'place' ? scopePlace : undefined}
        scopeDay={scopeDay}
        onClearScope={() => changeScope({ kind: 'trip' })}
        onEditTrip={() => setEditingTrip(true)}
      />
    );
  } else if (tab === 'list') {
    body = <ListView {...planProps} place={scope.kind === 'place' ? scopePlace : undefined} day={scopeDay} filters={listFilters} onFilters={setListFilters} quickAdd={quickAdd} />;
  } else if (scopeDay) {
    const dayPlace = places.find((x) => x.id === scopeDay.place_id);
    body = (
      <DayPage
        {...planProps}
        day={scopeDay}
        quickAdd={quickAdd}
        guide={guideFor(dayPlace?.place_key)}
        onLegMode={setLegMode}
        onPlaceMode={dayPlace ? (mode) => setPlaceMode(dayPlace.place_key, mode) : null}
      />
    );
  } else if (scope.kind === 'place' && scopePlace) {
    body = (
      <PlacePage
        {...planProps}
        place={scopePlace}
        tab={placeTab}
        onTab={setPlaceTab}
        guide={guideFor(scopePlace.place_key)}
        guidePending={guides.isPending}
        quickAdd={quickAdd}
      />
    );
  } else {
    body = (
      <>
        <Overview
          {...planProps}
          onEditTrip={() => setEditingTrip(true)}
          onList={(alert: AlertFilter) => {
            changeScope({ kind: 'trip' });
            setListFilters({ ...defaultFilters('list'), alert });
            setTab('list');
          }}
        />
        {!all.length ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              No entries yet. Start with where you will stay: choose + Add, pick Stay, and enter the town and dates. Places and days build themselves from your stays.
            </Text>
          </View>
        ) : null}
        <View style={styles.addBox}>{quickAdd}</View>
      </>
    );
  }

  const toolbar = (
    <View style={styles.toolbar}>
      <View accessibilityRole="tablist" style={styles.tabs}>
        {TABS.map((x) => (
          <Pressable
            key={x.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === x.value }}
            onPress={() => setTab(x.value)}
            style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.tab, tab === x.value && styles.tabOn, hovered && tab !== x.value && { backgroundColor: colors.hover }]}
          >
            <Text style={[styles.tabText, tab === x.value && styles.tabTextOn]}>{x.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.toolRight}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search"
          accessibilityHint="Searches entries, places and days. Shortcut: Control or Command K"
          onPress={() => setSearching(true)}
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.search, hovered && { backgroundColor: colors.hover }]}
        >
          <Text style={styles.searchText}>Search</Text>
          {medium && Platform.OS === 'web' ? <Text style={styles.kbd}>Ctrl K</Text> : null}
        </Pressable>
        <Button label="+ Add" compact onPress={() => setAdding({})} />
      </View>
    </View>
  );

  const main = (
    <View style={{ flex: 1 }}>
      {toolbar}
      <ScrollView contentContainerStyle={styles.content}>
        {!medium ? (
          <View style={styles.compactNav}>
            <Button label="← Trips" variant="link" compact onPress={() => router.replace('/trips')} />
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
          </View>
        ) : null}
        {body}
      </ScrollView>
    </View>
  );

  const details = detailsOpen ? (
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
    />
  ) : null;

  const setPane = (k: keyof Panes) => (v: number) => setPanes((p) => ({ ...p, [k]: clampPane(k, v) }));

  return (
    <View style={[styles.shell, pinned]}>
      <AppBar
        left={
          <Pressable accessibilityRole="link" onPress={() => router.replace('/trips')}>
            <Text style={styles.brand}>Trip Planner</Text>
          </Pressable>
        }
      />
      <View ref={columnsRef} style={styles.columns} onLayout={(e) => setColsWidth(Math.round(e.nativeEvent.layout.width))}>
        {medium ? (
          <>
            <View style={{ width: sideW, flexShrink: 0 }}>
              <Sidebar trip={t} places={places} days={days} scope={scope} onScope={changeScope} onBack={() => router.replace('/trips')} />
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
      <Toast message={toast?.message ?? null} onUndo={toast?.undo ? undo : undefined} onDone={dismissToast} />
      <SearchDialog visible={searching} onClose={() => setSearching(false)} onOpen={openResult} data={{ entries: all, places, days }} />
      <AddDialog visible={adding !== null} onClose={() => setAdding(null)} onStart={startAdd} initial={adding ?? undefined} />
      <TripEditor visible={editingTrip} trip={t} onClose={() => setEditingTrip(false)} />
    </View>
  );
}

// On the web the page is pinned to the browser window, so browser zoom (Ctrl + / Ctrl -) or a
// browser scroll can never slide the top bar or the sidebar out of view.
const pinned = (Platform.OS === 'web' ? { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0 } : null) as unknown as ViewStyle | null;

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.bg, overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  brand: { fontFamily: font.family, fontSize: 17, fontWeight: '700', color: colors.sideInk },
  columns: { flex: 1, flexDirection: 'row', overflow: 'hidden' },
  mainCol: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, overflow: 'hidden' },
  overlay: { position: 'absolute', top: 0, bottom: 0, right: 0, backgroundColor: colors.card, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 20 },
  overlayFull: { left: 0 },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.xs, borderBottomWidth: 1, borderBottomColor: colors.line, flexWrap: 'wrap' },
  tabs: { flexDirection: 'row', gap: 2 },
  tab: { minHeight: 40, paddingHorizontal: space.md, justifyContent: 'center', borderRadius: 6 },
  tabOn: { backgroundColor: colors.sel },
  tabText: { fontFamily: font.family, fontSize: 15, fontWeight: '600', color: colors.mute },
  tabTextOn: { color: colors.ink },
  toolRight: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 36, paddingHorizontal: space.md, borderRadius: 8, borderWidth: 1, borderColor: colors.line, minWidth: 44 },
  searchText: { fontFamily: font.family, fontSize: 14, color: colors.mute },
  kbd: { fontFamily: font.mono, fontSize: 11, color: colors.mute, borderWidth: 1, borderColor: colors.line, borderRadius: 4, paddingHorizontal: 4 },
  content: { padding: space.xl, gap: space.lg, maxWidth: 1040, width: '100%', alignSelf: 'center', paddingBottom: 96 },
  title: { fontFamily: font.family, fontSize: 26, fontWeight: '700', color: colors.ink },
  empty: { padding: space.xl, borderRadius: 10, borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
  emptyText: { fontFamily: font.family, fontSize: 15, color: colors.ink, lineHeight: 21 },
  addBox: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space.md },
  compactNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
