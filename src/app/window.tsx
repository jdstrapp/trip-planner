// A pop-out window (change H, Dec 12, 2026): the map, the details panel or a place's Guide, on
// its own, on a computer. It follows the main window through lib/windows (scope, open entry,
// filter) and loads the trip itself; a save in any window reloads them all.
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { Notice } from '@/components/ui';
import { MoneyProvider, useTripMoney } from '@/features/money/money';
import { BudgetView } from '@/features/budget/BudgetView';
import { useEntries, usePlaceGuides, useTimeFormat, useTrip, useTripCalendar } from '@/data/hooks';
import { defaultFilters } from '@/domain/filters';
import { EntryDetails } from '@/features/entries/EntryDetails';
import { needsPin } from '@/features/maps/findAll';
import { TripMapPanel } from '@/features/maps/TripMapPanel';
import { GuideView } from '@/features/plan/GuideView';
import { tripContexts } from '@/features/trip/tripContexts';
import { post, useWindowMessages, type MainState, type OpenWindow, type WindowKind } from '@/lib/windows';
import { colors, font, space } from '@/theme/tokens';

const KEY_ROW = 34;

export default function WindowScreen() {
  const params = useLocalSearchParams<{ kind: string; trip: string; place?: string }>();
  const kind = (['map', 'details', 'guide', 'budget'].includes(params.kind) ? params.kind : 'details') as WindowKind;
  const tripId = params.trip;
  const me: OpenWindow = useMemo(() => ({ kind, ...(params.place ? { place: params.place } : {}) }), [kind, params.place]);
  const { height } = useWindowDimensions();
  const trip = useTrip(tripId);
  const entries = useEntries(tripId);
  const guides = usePlaceGuides(tripId);
  // Keeps the Google Calendar status at hand, so saves reach Google within seconds (V1.2).
  useTripCalendar(tripId);
  const format = useTimeFormat();
  const [main, setMain] = useState<MainState | null>(null);

  useWindowMessages(tripId, (m) => {
    if (m.type === 'state') setMain(m.state);
    if (m.type === 'who') post(tripId, { type: 'hello', win: me });
  });

  // Say hello on opening (the main window answers with its state) and bye on closing.
  useEffect(() => {
    if (!tripId) return;
    post(tripId, { type: 'hello', win: me });
    const bye = () => post(tripId, { type: 'bye', kind });
    window.addEventListener('pagehide', bye);
    return () => window.removeEventListener('pagehide', bye);
  }, [tripId, me, kind]);

  const t = trip.data?.trip;
  const places = useMemo(() => trip.data?.places ?? [], [trip.data]);
  const days = useMemo(() => trip.data?.days ?? [], [trip.data]);
  const all = useMemo(() => entries.data ?? [], [entries.data]);
  const money = useTripMoney(tripId, entries.data, trip.data?.places, guides.data);
  const place = params.place ? places.find((p) => p.id === params.place) : undefined;
  const what = kind === 'map' ? 'Map' : kind === 'budget' ? 'Budget' : kind === 'guide' ? `Guide to ${place?.name ?? 'a place'}` : 'Details';

  useEffect(() => {
    if (Platform.OS === 'web' && t) document.title = `${what} · ${t.name}`;
  }, [what, t]);

  if (trip.isPending || entries.isPending) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} size="large" accessibilityLabel="Loading" />
      </View>
    );
  }
  if (!t || entries.error) {
    return (
      <View style={styles.pad}>
        <Notice tone="error">{(trip.error ?? entries.error)?.message ?? 'This trip could not be loaded.'}</Notice>
      </View>
    );
  }

  const select = (id: string | null) => post(tripId, { type: 'select', id });
  let body: React.ReactNode;
  if (kind === 'map') {
    const scope = main?.scope ?? { kind: 'trip' };
    const scopePlaceId = scope.kind === 'place' ? scope.id : scope.kind === 'day' ? days.find((d) => d.id === scope.id)?.place_id ?? null : null;
    body = (
      <View style={{ flex: 1 }}>
        <TripMapPanel
          scope={scope}
          places={places}
          days={days}
          entries={all}
          guides={guides.data ?? []}
          filters={main?.filters ?? defaultFilters('shared')}
          selectedId={main?.selectedId ?? null}
          onSelect={select}
          height={Math.max(240, height - KEY_ROW - (main ? 0 : 28))}
          needPins={all.filter((e) => needsPin(e) && (!scopePlaceId || e.place_id === scopePlaceId)).length}
          onFindPins={() => post(tripId, { type: 'findPins' })}
          findingPins={main?.findingPins ?? null}
          focus={main ? `${main.selectedId}#${main.taps ?? 0}` : undefined}
        />
        {main ? null : <Text style={styles.wait}>Showing the whole trip. Choose a place or a day in the main window and the map follows.</Text>}
      </View>
    );
  } else if (kind === 'budget') {
    const { ctx } = tripContexts(t, days, places, guides.data ?? []);
    body = (
      <ScrollView contentContainerStyle={styles.pad}>
        <Text accessibilityRole="header" style={styles.title}>
          Budget
        </Text>
        <BudgetView tripId={tripId} places={places} days={days} entries={all} guides={guides.data ?? []} ctx={ctx} onOpenEntry={(id) => select(id)} />
      </ScrollView>
    );
  } else if (kind === 'details') {
    const entry = main?.selectedId ? all.find((e) => e.id === main.selectedId) ?? null : null;
    const { ctx, zoneCtx } = tripContexts(t, days, places, guides.data ?? []);
    body = entry ? (
      <EntryDetails
        key={entry.id}
        trip={t}
        places={places}
        ctx={ctx}
        zones={zoneCtx}
        format={format}
        entry={entry}
        allEntries={all}
        onClose={() => window.close()}
        onSaved={(id) => select(id)}
        onOpen={(id) => select(id)}
      />
    ) : (
      <View style={styles.pad}>
        <Text style={styles.note}>Click an entry in the main window or on the map to see its details here.</Text>
      </View>
    );
  } else {
    body = place ? (
      <ScrollView contentContainerStyle={styles.pad}>
        <Text accessibilityRole="header" style={styles.title}>
          Guide to {place.name}
        </Text>
        {guides.error ? <Notice tone="error">{guides.error.message}</Notice> : null}
        <GuideView trip={t} place={place} places={places} guide={guides.data?.find((g) => g.place_key === place.place_key)} pending={guides.isPending} />
      </ScrollView>
    ) : (
      <View style={styles.pad}>
        <Text style={styles.note}>This place is no longer in the trip. Close this window and open the Guide again.</Text>
      </View>
    );
  }
  return (
    <MoneyProvider value={money}>
      <View style={[styles.shell, pinned]}>{body}</View>
    </MoneyProvider>
  );
}

const pinned = (Platform.OS === 'web' ? { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0 } : null) as unknown as ViewStyle | null;

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.card, overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pad: { padding: space.xl, gap: space.md },
  title: { fontFamily: font.family, fontSize: 24, fontWeight: '700', color: colors.ink },
  note: { fontFamily: font.family, fontSize: 14, color: colors.mute },
  wait: { fontFamily: font.family, fontSize: 12, color: colors.mute, paddingHorizontal: space.md, paddingVertical: 6 },
});
