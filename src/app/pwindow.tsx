// A pop-out window of a published trip (read only, owner request Dec 14, 2026): the map, an
// entry's card or a place's Guide, on a computer. Anyone with the link can open it, signed in
// or not; like the public page it loads only the published copy (get_public_trip), so the
// security stays in the database. It follows the public page through lib/windows.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Notice } from '@/components/ui';
import { usePublicTrip } from '@/data/hooks';
import { fromPublicJson } from '@/data/publicTrip';
import type { Filters } from '@/domain/filters';
import { TripMapPanel } from '@/features/maps/TripMapPanel';
import { GuideView } from '@/features/plan/GuideView';
import { PublicEntryCard } from '@/features/public/PublicEntryCard';
import { PublicMode } from '@/lib/publicMode';
import { post, publicKey, useWindowMessages, type MainState, type OpenWindow, type WindowKind } from '@/lib/windows';
import { colors, font, space } from '@/theme/tokens';

const KEY_ROW = 34;
const ALL: Filters = { stages: ['idea', 'shortlisted', 'planned', 'done'], types: null, alert: 'all' };
const noop = () => {};

export default function PublicWindowScreen() {
  const params = useLocalSearchParams<{ kind: string; slug: string; place?: string }>();
  const kind = (['map', 'details', 'guide'].includes(params.kind) ? params.kind : 'details') as WindowKind;
  const slug = params.slug ?? '';
  const key = publicKey(slug);
  const me: OpenWindow = useMemo(() => ({ kind, ...(params.place ? { place: params.place } : {}) }), [kind, params.place]);
  const { height } = useWindowDimensions();
  const q = usePublicTrip(slug);
  const data = useMemo(() => (q.data ? fromPublicJson(q.data, slug) : null), [q.data, slug]);
  const [main, setMain] = useState<MainState | null>(null);

  useWindowMessages(key, (m) => {
    if (m.type === 'state') setMain(m.state);
    if (m.type === 'who') post(key, { type: 'hello', win: me });
  });
  useEffect(() => {
    if (!slug) return;
    post(key, { type: 'hello', win: me });
    const bye = () => post(key, { type: 'bye', kind });
    window.addEventListener('pagehide', bye);
    return () => window.removeEventListener('pagehide', bye);
  }, [key, slug, me, kind]);

  if (q.isPending) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} size="large" accessibilityLabel="Loading" />
      </View>
    );
  }
  if (q.error || !data) {
    return (
      <View style={styles.pad}>
        <Notice tone="error">{q.error ? q.error.message : 'This trip is not published any more.'}</Notice>
      </View>
    );
  }

  const { trip, places, days, entries, guides } = data;
  const select = (id: string | null) => post(key, { type: 'select', id });
  const place = params.place ? places.find((p) => p.id === params.place) : undefined;
  const what = kind === 'map' ? 'Map' : kind === 'guide' ? `Guide to ${place?.name ?? 'a place'}` : 'Details';

  let body: React.ReactNode;
  if (kind === 'map') {
    body = (
      <View style={{ flex: 1 }}>
        <TripMapPanel
          scope={main?.scope ?? { kind: 'trip' }}
          places={places}
          days={days}
          entries={entries}
          guides={guides}
          filters={ALL}
          selectedId={main?.selectedId ?? null}
          onSelect={select}
          focus={main ? `${main.selectedId}#${main.taps ?? 0}` : undefined}
          height={Math.max(240, height - KEY_ROW - (main ? 0 : 28))}
          needPins={0}
          onFindPins={noop}
          findingPins={null}
        />
        {main ? null : <Text style={styles.wait}>Showing the whole trip. Choose a place or a day in the main window and the map follows.</Text>}
      </View>
    );
  } else if (kind === 'details') {
    const entry = main?.selectedId ? entries.find((e) => e.id === main.selectedId) ?? null : null;
    body = entry ? (
      <PublicEntryCard entry={entry} format={trip.default_time_format} onClose={() => window.close()} />
    ) : (
      <View style={styles.pad}>
        <Text style={styles.note}>Choose an entry in the main window and its details show here.</Text>
      </View>
    );
  } else {
    body = place ? (
      <ScrollView contentContainerStyle={styles.pad}>
        <Text accessibilityRole="header" style={styles.title}>
          Guide to {place.name}
        </Text>
        <GuideView readOnly trip={trip} place={place} places={places} guide={guides.find((g) => g.place_key === place.place_key)} pending={false} />
      </ScrollView>
    ) : (
      <View style={styles.pad}>
        <Text style={styles.note}>This place is no longer in the trip.</Text>
      </View>
    );
  }
  return (
    <PublicMode.Provider value>
      <Stack.Screen options={{ title: `${what} · ${trip.name}` }} />
      <View style={styles.shell}>{body}</View>
    </PublicMode.Provider>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pad: { padding: space.xl, gap: space.md },
  title: { fontFamily: font.family, fontSize: 24, fontWeight: '700', color: colors.ink },
  note: { fontFamily: font.family, fontSize: 14, color: colors.mute },
  wait: { fontFamily: font.family, fontSize: 12, color: colors.mute, paddingHorizontal: space.md, paddingVertical: 6 },
});
