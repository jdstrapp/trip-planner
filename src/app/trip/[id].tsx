import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { AppBar } from '@/components/AppBar';
import { Button, MenuChip, Notice, ToggleChip, text } from '@/components/ui';
import { useEntries, useTimeFormat, useTrip } from '@/data/hooks';
import { formatDate, formatDateRange, todayIn } from '@/domain/dates';
import { markAiFilled } from '@/domain/review';
import { lengthAndCountdown, timingLabel } from '@/domain/trips';
import { deviceTimeZone } from '@/domain/time';
import { AddDialog, type AddStart } from '@/features/entries/AddDialog';
import { newDraft, type DraftContext, type EntryDraft } from '@/features/entries/draft';
import { EntryDetails } from '@/features/entries/EntryDetails';
import { GroupedEntryList } from '@/features/entries/EntryList';
import { entrySortKey } from '@/features/entries/present';
import { QuickAdd, type QuickAddScope } from '@/features/entries/QuickAdd';
import { Sidebar, type Scope } from '@/features/trip/Sidebar';
import { TripEditor } from '@/features/trips/TripEditor';
import { setLastTrip } from '@/lib/lastTrip';
import { colors, font, space } from '@/theme/tokens';

const WIDE = 1180;
const MEDIUM = 760;

export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const trip = useTrip(id);
  const entries = useEntries(id);
  const format = useTimeFormat();

  const [chosenScope, setScope] = useState<Scope>({ kind: 'trip' });
  const [selected, setSelected] = useState<string | null>(null);
  const [newEntry, setNewEntry] = useState<EntryDraft | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState<{ tab?: 'link' | 'manual'; url?: string; title?: string; type?: string } | null>(null);
  const [editingTrip, setEditingTrip] = useState(false);

  useEffect(() => {
    if (id) setLastTrip(id);
  }, [id]);

  // Escape closes the details panel (web).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setSelected(null);
        setNewEntry(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const t = trip.data?.trip;
  const places = useMemo(() => trip.data?.places ?? [], [trip.data]);
  const days = useMemo(() => trip.data?.days ?? [], [trip.data]);
  // Fall back to the whole trip if the chosen place or day no longer exists after a save.
  const scope = useMemo<Scope>(
    () =>
      (chosenScope.kind === 'place' && !places.some((p) => p.id === chosenScope.id)) ||
      (chosenScope.kind === 'day' && !days.some((d) => d.id === chosenScope.id))
        ? { kind: 'trip' }
        : chosenScope,
    [chosenScope, places, days],
  );
  const dayDates = useMemo(() => new Map(days.map((d) => [d.id, d.date])), [days]);
  const ctx: DraftContext | null = t
    ? { days, tripStart: t.exact_start_date, tripEnd: t.exact_end_date, defaultZone: t.home_time_zone }
    : null;

  const all = useMemo(() => entries.data ?? [], [entries.data]);
  const shown = useMemo(() => {
    let list = all.filter((e) => (showArchived ? true : !e.archived_at));
    if (scope.kind === 'place') list = list.filter((e) => e.place_id === scope.id);
    if (scope.kind === 'day') list = list.filter((e) => e.day_id === scope.id);
    return [...list].sort((a, b) =>
      entrySortKey(a, a.day_id ? dayDates.get(a.day_id) : undefined).localeCompare(
        entrySortKey(b, b.day_id ? dayDates.get(b.day_id) : undefined),
      ),
    );
  }, [all, showArchived, scope, dayDates]);

  if (trip.isPending || entries.isPending) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} size="large" accessibilityLabel="Loading trip" />
      </View>
    );
  }
  if (trip.error || entries.error || !t || !ctx) {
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

  const selectedEntry = selected ? all.find((e) => e.id === selected) ?? null : null;
  const detailsOpen = !!selectedEntry || !!newEntry;
  const closeDetails = () => {
    setSelected(null);
    setNewEntry(null);
  };

  const scopeDay = scope.kind === 'day' ? days.find((d) => d.id === scope.id) : undefined;
  const scopePlace =
    scope.kind === 'place' ? places.find((p) => p.id === scope.id) : scopeDay?.place_id ? places.find((p) => p.id === scopeDay.place_id) : undefined;
  const quickScope: QuickAddScope =
    scope.kind === 'day' && scopeDay
      ? { kind: 'day', dayId: scopeDay.id, date: scopeDay.date, placeId: scopeDay.place_id }
      : scope.kind === 'place'
        ? { kind: 'place', placeId: scope.id }
        : { kind: 'trip' };

  function startAdd(s: AddStart) {
    setAdding(null);
    setSelected(null);
    const init: Partial<EntryDraft> = {
      title: s.title,
      type: s.type,
      stage: scope.kind === 'day' ? 'planned' : 'idea',
      place_id: scope.kind === 'place' ? scope.id : null,
      date: scopeDay?.date ?? '',
    };
    if (s.via === 'link') {
      Object.assign(init, {
        website: s.url,
        source_url: s.url,
        source: 'Pasted link',
        ai_fields: markAiFilled({}, ['title']),
      });
    }
    const draft = newDraft(t!.id, t!.home_time_zone, init);
    if (draft.stay && scopeDay) draft.stay.check_in_day = scopeDay.date;
    if (draft.stay && scopePlace) draft.stay.place_name = scopePlace.name;
    if (draft.transport && scopeDay) draft.transport.dep_date = scopeDay.date;
    setNewEntry(draft);
  }

  const wide = width >= WIDE;
  const medium = width >= MEDIUM;
  const countdown = lengthAndCountdown(t, todayIn(deviceTimeZone()));

  const heading =
    scope.kind === 'day' && scopeDay ? (
      <>
        <Text accessibilityRole="header" style={styles.title}>
          {formatDate(scopeDay.date, { weekday: true, year: true })}
        </Text>
        <Text style={text.mute}>
          Day {days.indexOf(scopeDay) + 1} of {days.length}
          {scopePlace ? ` · ${scopePlace.name}` : ''}
        </Text>
        {scopeDay.night_covered === false ? <Notice tone="warn">No accommodation tonight.</Notice> : null}
      </>
    ) : scope.kind === 'place' && scopePlace ? (
      <>
        <Text accessibilityRole="header" style={styles.title}>
          {scopePlace.name}
        </Text>
        <Text style={text.mute}>
          {formatDateRange(scopePlace.first_day, scopePlace.last_day)} · {scopePlace.night_count}{' '}
          {scopePlace.night_count === 1 ? 'night' : 'nights'}
          {scopePlace.country ? ` · ${scopePlace.country}` : ''}
        </Text>
      </>
    ) : (
      <>
        <Text accessibilityRole="header" style={styles.title}>
          {t.name}
        </Text>
        <Text style={text.mute}>
          {timingLabel(t)}
          {countdown ? ` · ${countdown}` : ''}
        </Text>
        {days.some((d) => d.night_covered === false) ? (
          <Notice tone="warn">
            {days.filter((d) => d.night_covered === false).length} night(s) without a stay:{' '}
            {days
              .filter((d) => d.night_covered === false)
              .slice(0, 6)
              .map((d) => formatDate(d.date))
              .join(', ')}
          </Notice>
        ) : null}
      </>
    );

  const main = (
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
              if (v === 'trip') setScope({ kind: 'trip' });
              else {
                const [kind, sid] = v.split(':');
                setScope({ kind: kind as 'place' | 'day', id: sid });
              }
            }}
          />
        </View>
      ) : null}
      <View style={styles.headRow}>
        <View style={{ flex: 1, gap: space.xs }}>{heading}</View>
        <View style={styles.headActions}>
          {scope.kind === 'trip' ? <Button label="Edit trip" variant="secondary" compact onPress={() => setEditingTrip(true)} /> : null}
          <Button label="+ Add" compact onPress={() => setAdding({})} />
        </View>
      </View>

      <QuickAdd
        tripId={t.id}
        zone={t.home_time_zone}
        scope={quickScope}
        onCreated={(newId) => {
          setNewEntry(null);
          setSelected(newId);
        }}
        onLink={(url) => setAdding({ tab: 'link', url })}
        onNeedsDetails={(title, type) => startAdd({ via: 'manual', title, type })}
      />

      <View style={styles.filters}>
        <Text style={text.mute}>
          {shown.length} {shown.length === 1 ? 'entry' : 'entries'}
        </Text>
        <ToggleChip label="Show archived" on={showArchived} onPress={() => setShowArchived((v) => !v)} />
      </View>

      {shown.length ? (
        <GroupedEntryList
          entries={shown}
          selectedId={selected}
          onSelect={(eid) => {
            setNewEntry(null);
            setSelected(eid);
          }}
          format={format}
          dayDates={dayDates}
        />
      ) : (
        <View style={styles.empty}>
          <Text style={text.body}>
            {all.length
              ? 'Nothing here yet. Use the box above to add something.'
              : 'No entries yet. Start with where you will stay: choose + Add, pick Stay, and enter the town and dates. Places and days build themselves from your stays.'}
          </Text>
        </View>
      )}
    </ScrollView>
  );

  const details = detailsOpen ? (
    <EntryDetails
      key={selectedEntry?.id ?? 'new'}
      trip={t}
      places={places}
      ctx={ctx}
      format={format}
      entry={selectedEntry}
      initialDraft={newEntry ?? undefined}
      allEntries={all}
      onClose={closeDetails}
      onSaved={(savedId) => {
        setNewEntry(null);
        setSelected(savedId);
      }}
      onOpen={(oid) => {
        setNewEntry(null);
        setSelected(oid);
      }}
    />
  ) : null;

  return (
    <View style={styles.shell}>
      <AppBar
        left={
          <Pressable accessibilityRole="link" onPress={() => router.replace('/trips')}>
            <Text style={styles.brand}>Trip Planner</Text>
          </Pressable>
        }
      />
      <View style={styles.columns}>
        {medium ? (
          <View style={styles.sideCol}>
            <Sidebar trip={t} places={places} days={days} scope={scope} onScope={setScope} onBack={() => router.replace('/trips')} />
          </View>
        ) : null}
        <View style={styles.mainCol}>{main}</View>
        {details && wide ? <View style={styles.detailsCol}>{details}</View> : null}
        {details && !wide ? (
          <View style={[styles.overlay, medium ? styles.overlayMedium : styles.overlayFull]}>{details}</View>
        ) : null}
      </View>

      <AddDialog visible={adding !== null} onClose={() => setAdding(null)} onStart={startAdd} initial={adding ?? undefined} />
      <TripEditor visible={editingTrip} trip={t} onClose={() => setEditingTrip(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  brand: { fontFamily: font.family, fontSize: 17, fontWeight: '700', color: colors.sideInk },
  columns: { flex: 1, flexDirection: 'row' },
  sideCol: { width: 260 },
  mainCol: { flex: 1, minWidth: 0 },
  detailsCol: { width: 460, borderLeftWidth: 1, borderLeftColor: colors.line },
  overlay: { position: 'absolute', top: 0, bottom: 0, right: 0, backgroundColor: colors.card, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 20 },
  overlayMedium: { width: 460, borderLeftWidth: 1, borderLeftColor: colors.line },
  overlayFull: { left: 0 },
  content: { padding: space.xl, gap: space.lg, maxWidth: 980, width: '100%', alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, flexWrap: 'wrap' },
  headActions: { flexDirection: 'row', gap: space.sm },
  title: { fontFamily: font.family, fontSize: 26, fontWeight: '700', color: colors.ink },
  filters: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  empty: { padding: space.xl, borderRadius: 10, borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
  compactNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
