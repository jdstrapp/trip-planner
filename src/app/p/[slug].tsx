// The public page of a published trip (Phase 6, FR-11): anyone with the link, signed in or not,
// can read it; nobody can change anything. Its data comes from get_public_trip, which returns
// only the allowlisted fields of a published trip, so the security lives in the database, not
// here. Layout: Days panel, map on top, the Itinerary, the place Guides and an entry card.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Button, MenuChip } from '@/components/ui';
import { usePublicTrip } from '@/data/hooks';
import { fromPublicJson } from '@/data/publicTrip';
import { formatDate, todayIn } from '@/domain/dates';
import type { Filters } from '@/domain/filters';
import { deviceTimeZone } from '@/domain/time';
import { TripMapPanel } from '@/features/maps/TripMapPanel';
import { GuideView } from '@/features/plan/GuideView';
import { Itinerary } from '@/features/plan/Itinerary';
import { PublicEntryCard } from '@/features/public/PublicEntryCard';
import { Sidebar, type Scope } from '@/features/trip/Sidebar';
import { PublicMode } from '@/lib/publicMode';
import { canPopOut, openPublicWindow, post, publicKey, useWindowMessages, withoutWindow, withWindow, type OpenWindow, type WindowKind } from '@/lib/windows';
import { colors, font, space } from '@/theme/tokens';

const WIDE = 1180;
const MEDIUM = 760;
/** Visitors see every stage, Done included; there is no filter bar. */
const ALL: Filters = { stages: ['idea', 'shortlisted', 'planned', 'done'], types: null, alert: 'all' };
const noop = () => {};

export default function PublicTripScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { width } = useWindowDimensions();
  const q = usePublicTrip(slug ?? '');
  const data = useMemo(() => (q.data ? fromPublicJson(q.data, slug ?? '') : null), [q.data, slug]);
  const [chosen, setScope] = useState<Scope>({ kind: 'trip' });
  const [selected, setSelected] = useState<string | null>(null);
  /** Counts entry taps: each one re-centres the map, even on the same entry (owner, Dec 15, 2026). */
  const [taps, setTaps] = useState(0);
  const tap = (id: string) => {
    setSelected(id);
    setTaps((n) => n + 1);
  };
  const [guideOf, setGuideOf] = useState<string | null>(null);
  const [closed, setClosed] = useState<Record<string, boolean>>({});

  // Pop-out windows on a computer, read only (owner, Dec 14, 2026): the map, an entry and the
  // Guides, as on the owner's own page. They follow this page through lib/windows.
  const popOut = canPopOut(width);
  const key = publicKey(slug ?? '');
  const [wins, setWins] = useState<OpenWindow[]>([]);
  const isOpen = (k: WindowKind) => wins.some((w) => w.kind === k);
  useWindowMessages(key, (m) => {
    if (m.type === 'hello') setWins((w) => withWindow(w, m.win));
    if (m.type === 'bye') {
      setWins((w) => withoutWindow(w, m.kind));
      if (m.kind === 'details') setSelected(null);
    }
    if (m.type === 'select') {
      setSelected(m.id);
      setTaps((n) => n + 1);
    }
  });
  useEffect(() => {
    if (slug) post(key, { type: 'who' });
  }, [key, slug]);
  const stateKey = JSON.stringify({ chosen, selected, taps });
  useEffect(() => {
    if (wins.length) post(key, { type: 'state', state: { scope: chosen, selectedId: selected, filters: ALL, findingPins: null, taps } });
    // stateKey stands for its parts; wins.length sends the state to a window that just opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, stateKey, wins.length]);

  if (q.isPending) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} size="large" accessibilityLabel="Loading trip" />
      </View>
    );
  }
  if (q.error || !data) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: 'Trip not found · Trip Planner' }} />
        <View style={styles.missing}>
          <Text accessibilityRole="header" style={styles.h1}>
            {q.error ? 'This trip could not be loaded' : 'This trip is not published'}
          </Text>
          <Text style={styles.mute}>
            {q.error ? q.error.message : 'The link may be old: the owner may have stopped sharing it, or shared it again under a new link.'}
          </Text>
          {q.error ? <Button label="Try again" variant="secondary" compact onPress={() => void q.refetch()} /> : null}
        </View>
      </View>
    );
  }

  const { trip, places, days, entries, guides } = data;
  const scope: Scope =
    (chosen.kind === 'place' && !places.some((p) => p.id === chosen.id)) || (chosen.kind === 'day' && !days.some((d) => d.id === chosen.id)) ? { kind: 'trip' } : chosen;
  const format = trip.default_time_format;
  const today = todayIn(deviceTimeZone());
  const wide = width >= WIDE;
  const medium = width >= MEDIUM;
  const entry = selected ? entries.find((e) => e.id === selected) ?? null : null;
  const guidePlace = guideOf ? places.find((p) => p.id === guideOf) : undefined;
  const changeScope = (s: Scope) => {
    setScope(s);
    setGuideOf(null);
  };

  const openGuide = (placeId: string) => {
    if (popOut && slug && openPublicWindow(slug, { kind: 'guide', place: placeId })) return;
    setGuideOf(placeId);
  };
  // While the entry has its own window, it does not also show here.
  const card =
    entry && !isOpen('details') ? (
      <PublicEntryCard entry={entry} format={format} onClose={() => setSelected(null)} onPopOut={popOut && slug ? () => void openPublicWindow(slug, { kind: 'details' }) : undefined} />
    ) : null;

  return (
    <PublicMode.Provider value>
      <Stack.Screen options={{ title: `${trip.name} · Trip Planner` }} />
      <View style={styles.shell}>
        <View style={styles.bar}>
          <Text accessibilityRole="header" style={styles.name} numberOfLines={1}>
            {trip.name}
          </Text>
          <Text style={styles.mute}>Shared trip plan · read only</Text>
          <View style={{ flex: 1 }} />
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
                  const [kind, id] = v.split(':');
                  changeScope({ kind: kind as 'place' | 'day', id });
                }
              }}
            />
          ) : null}
        </View>
        <View style={styles.columns}>
          {medium ? (
            <View style={{ width: 240, flexShrink: 0 }}>
              <Sidebar places={places} days={days} scope={scope} onScope={changeScope} />
            </View>
          ) : null}
          <View style={styles.mainCol}>
            {/* There is only ever one map: while it has its own window, the page takes the space. */}
            {isOpen('map') ? null : (
              <TripMapPanel
                scope={scope}
                places={places}
                days={days}
                entries={entries}
                guides={guides}
                filters={ALL}
                selectedId={selected}
                onSelect={tap}
                focus={`${selected}#${taps}`}
                onPopOut={popOut && slug ? () => void openPublicWindow(slug, { kind: 'map' }) : undefined}
                needPins={0}
                onFindPins={noop}
                findingPins={null}
              />
            )}
            <ScrollView contentContainerStyle={styles.content}>
              <Itinerary
                readOnly
                trip={trip}
                places={places}
                days={days}
                entries={entries}
                guides={guides}
                scope={scope}
                filters={ALL}
                onFilters={noop}
                format={format}
                today={today}
                selectedId={selected}
                onSelect={tap}
                onScope={changeScope}
                closed={closed}
                onToggle={(key, closedNow) => setClosed((c) => ({ ...c, [key]: closedNow }))}
                onFix={noop}
                onAdd={noop}
                onGuide={openGuide}
                onLegMode={noop}
                onPlaceMode={noop}
                onStar={noop}
                onReorder={noop}
                onUnschedule={noop}
                quickAdd={null}
              />
            </ScrollView>
          </View>
          {card && wide ? <View style={styles.side}>{card}</View> : null}
          {card && !wide ? <View style={[styles.overlay, medium ? styles.overlaySide : styles.overlayFull]}>{card}</View> : null}
        </View>
        {guidePlace ? (
          <View style={styles.guideOverlay} accessibilityViewIsModal>
            <View style={styles.guideHead}>
              <Text accessibilityRole="header" style={styles.h1} numberOfLines={1}>
                Guide to {guidePlace.name}
              </Text>
              <Button label="Close" variant="secondary" compact onPress={() => setGuideOf(null)} />
            </View>
            <ScrollView contentContainerStyle={styles.content}>
              <GuideView readOnly trip={trip} place={guidePlace} places={places} guide={guides.find((g) => g.place_key === guidePlace.place_key)} pending={false} />
            </ScrollView>
          </View>
        ) : null}
      </View>
    </PublicMode.Provider>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.bg, overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, backgroundColor: colors.bg },
  missing: { maxWidth: 480, gap: space.md },
  bar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.card },
  name: { fontFamily: font.family, fontSize: 16, fontWeight: '700', color: colors.ink, flexShrink: 1 },
  h1: { fontFamily: font.family, fontSize: 22, fontWeight: '700', color: colors.ink, flexShrink: 1 },
  mute: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  columns: { flex: 1, flexDirection: 'row', overflow: 'hidden' },
  mainCol: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, overflow: 'hidden' },
  content: { padding: space.xl, gap: space.lg, maxWidth: 1040, width: '100%', alignSelf: 'center', paddingBottom: 96 },
  side: { width: 380, flexShrink: 0, borderLeftWidth: 1, borderLeftColor: colors.line },
  overlay: { position: 'absolute', top: 0, bottom: 0, right: 0, backgroundColor: colors.card, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 20 },
  overlaySide: { width: 380, borderLeftWidth: 1, borderLeftColor: colors.line },
  overlayFull: { left: 0 },
  guideOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg, zIndex: 20 },
  guideHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, paddingHorizontal: space.xl, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.card },
});
