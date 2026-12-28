// Share to Trip Planner (V3.4, docs/14): a link or a text from Safari, Google Maps, Instagram or
// any app, saved as an idea on a trip. Nothing is saved until you press Save.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useIncomingShare } from 'expo-sharing';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useEntries, usePlaceGuides, useSaveEntry, useTrip, useTrips } from '@/data/hooks';
import { findPlaces, type Found } from '@/data/maps';
import { chosen } from '@/domain/addressCheck';
import { todayIn } from '@/domain/dates';
import { markAiFilled } from '@/domain/review';
import { alreadySaved, pageWorthReading, readShare, sameName, withPage, type Shared } from '@/domain/share';
import { deviceTimeZone } from '@/domain/time';
import { widgetTrip } from '@/domain/widget';
import { draftToPayload, newDraft } from '@/features/entries/draft';
import { pageFacts } from '@/features/capture/page';
import { Btn, Field, NEW_TYPES, Pick, styles as s } from '@/features/capture/parts';
import { Tap } from '@/features/travel/Tap';
import { t } from '@/features/travel/theme';
import { centreOf, pickDay, pinOf, type LatLng } from '@/features/travel/travel';
import { tripContexts } from '@/features/trip/tripContexts';

export default function ShareIos() {
  const share = useIncomingShare();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // The link behind a short one ("maps.app.goo.gl/…") names the place; the screen waits for it.
  const target = share.resolvedSharedPayloads.find((p) => p.contentType === 'website')?.contentUri ?? null;
  const raw = share.isResolving ? null : readShare(share.sharedPayloads.map((p) => p.value), target);
  // Safari shares only the page's web address: the page itself gives the name (change request 86).
  const reads = !!raw && pageWorthReading(raw);
  const page = useQuery({ queryKey: ['shared-page', raw?.url], queryFn: () => pageFacts(raw!.url), enabled: reads, staleTime: Infinity, retry: false, networkMode: 'always' });
  const busy = share.isResolving || (reads && page.isPending);
  const shared = raw && withPage(raw, page.data ?? null);
  const close = () => {
    share.clearSharedPayloads();
    router.replace('/trips');
  };
  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Text accessibilityRole="header" style={styles.title}>
          Save to a trip
        </Text>
        <Tap accessibilityRole="button" onPress={close} hitSlop={10} style={styles.cancel}>
          <Text style={s.link}>Cancel</Text>
        </Tap>
      </View>
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 30, gap: 14 }}>
        {busy ? (
          <ActivityIndicator color={t.blue} accessibilityLabel="Reading what was shared" />
        ) : shared ? (
          // A new share while this is open starts a new form.
          <ShareForm key={`${shared.url}|${shared.title}`} shared={shared} onDone={() => share.clearSharedPayloads()} />
        ) : (
          <Text style={s.sub}>There is no link or text in what was shared. Trip Planner can save links and text.</Text>
        )}
      </ScrollView>
    </View>
  );
}

function ShareForm({ shared, onDone }: { shared: Shared; onDone: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const trips = useTrips();
  const today = todayIn(deviceTimeZone());
  const open = (trips.data ?? []).filter((x) => !x.archived_at && (!x.exact_end_date || x.exact_end_date >= today));
  const [tripChoice, setTripChoice] = useState<string | null>(null);
  const tripId = tripChoice ?? widgetTrip(open, today)?.id ?? open[0]?.id ?? '';
  const trip = useTrip(tripId);
  const entries = useEntries(tripId);
  const guides = usePlaceGuides(tripId);
  const save = useSaveEntry();

  const places = trip.data?.places ?? [];
  const [placeChoice, setPlaceChoice] = useState<string | null>(null);
  const placeId = places.find((p) => p.id === placeChoice)?.id ?? pickDay(trip.data?.days ?? [], today)?.place_id ?? places[0]?.id ?? null;
  const [title, setTitle] = useState(shared.title);
  const [type, setType] = useState(shared.type);
  const [note, setNote] = useState(shared.note);
  const [found, setFound] = useState<Found | null>(null);
  const [options, setOptions] = useState<Found[] | null>(null);
  const [looking, setLooking] = useState(false);
  /** The pin was chosen here by its name, not by you: it is marked To check. */
  const [autoFound, setAutoFound] = useState(false);

  const old = alreadySaved(entries.data ?? [], shared.url);
  const types = NEW_TYPES.some((x) => x.value === type) ? NEW_TYPES : [...NEW_TYPES, { value: type, label: type }];

  /** A name that is still only a web address ("cntower.ca") becomes the place's own name. */
  const take = (f: Found, auto: boolean) => {
    setFound(f);
    setAutoFound(auto);
    setOptions(null);
    if (/^[\w-]+(\.[\w-]+)+$/.test(title.trim())) setTitle(f.name);
  };

  // First by the address that came with it, else by the name in the chosen town. On opening
  // (auto), a result with the same name is taken by itself; otherwise the results are offered.
  const look = async (auto = false) => {
    setLooking(true);
    try {
      const town = places.find((p) => p.id === placeId);
      const near = centreOf(
        (entries.data ?? [])
          .filter((e) => !e.archived_at && e.place_id === placeId)
          .map(pinOf)
          .filter((p): p is LatLng => !!p),
      );
      const where = shared.address && title.trim() === shared.title ? [shared.address] : [town?.name, town?.country];
      const list = await findPlaces([title.trim(), ...where].filter(Boolean).join(', '), near);
      if (auto && list[0] && (sameName(list[0].name, title) || (shared.place && !!shared.address))) take(list[0], true);
      else setOptions(list.slice(0, 4));
    } catch (e) {
      if (!auto) Alert.alert('Could not look it up', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setLooking(false);
    }
  };

  // Once the trip is known, look the place up without being asked, so it lands on the map.
  const ready = !!trip.data && !!entries.data;
  const [autoLook] = useState(() => !!shared.title && (!!shared.url || !!shared.address));
  useEffect(() => {
    if (!ready || !autoLook) return;
    const timer = setTimeout(() => void look(true), 0);
    return () => clearTimeout(timer);
    // Once per share: later changes are looked up with the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, autoLook]);

  const keep = () => {
    if (!trip.data) return;
    const { ctx } = tripContexts(trip.data.trip, trip.data.days, trip.data.places, guides.data ?? []);
    const link = shared.url && !shared.place ? shared.url : '';
    // Only what was guessed and left as it was is To check; what you typed or chose is yours.
    const guessed = [shared.guessed && title.trim() === shared.title ? 'title' : null, type === shared.type ? 'type' : null, (found ? autoFound : !!shared.address) ? 'address' : null].filter((f): f is string => !!f);
    const r = draftToPayload(
      newDraft(tripId, ctx.defaultZone, {
        title: title.trim(),
        type,
        place_id: placeId,
        website: link,
        source: 'Shared from the iPhone',
        source_url: shared.url,
        notes: note.trim(),
        ...(found ? { address: found.address, ...placed(found) } : { address: shared.address }),
        ai_fields: markAiFilled({}, guessed),
      }),
      ctx,
    );
    if (!r.ok) return Alert.alert('Could not save', Object.values(r.errors).join('\n'));
    save.mutate(r.payload, {
      onSuccess: (id) => {
        // The trip screen waits for this new list, so "Show it" can show it.
        void qc.invalidateQueries({ queryKey: ['entries', tripId] });
        const leave = (entry?: string) => {
          onDone();
          router.replace({ pathname: '/trip/[id]', params: entry ? { id: tripId, entry } : { id: tripId } });
        };
        Alert.alert('Saved as an idea', `"${title.trim()}" is on ${trip.data!.trip.name}.`, [
          { text: 'Show it', onPress: () => leave(id) },
          { text: 'Done', style: 'cancel', onPress: () => leave() },
        ]);
      },
      onError: (e) => Alert.alert('Could not save', `${e.message} Saving a share needs a connection.`),
    });
  };

  if (trips.isPending) return <ActivityIndicator color={t.blue} accessibilityLabel="Loading your trips" />;
  if (!open.length) return <Text style={s.sub}>There is no current or coming trip to save this to. Add one on the website first.</Text>;
  return (
    <>
      {shared.url ? (
        <Text style={s.note} numberOfLines={2}>
          {shared.url}
        </Text>
      ) : null}
      {old ? <Text style={s.error}>This link is already on the trip, as “{old.title}”.</Text> : null}
      <Field
        label="Name"
        value={title}
        onChangeText={(v) => {
          setTitle(v);
          setOptions(null);
        }}
        maxLength={200}
        placeholder="What is it?"
        returnKeyType="done"
      />
      <Text style={s.label}>Kind</Text>
      <Pick options={types} value={type} onPick={setType} />
      {open.length > 1 ? (
        <>
          <Text style={s.label}>Trip</Text>
          <Pick
            options={open.map((x) => ({ value: x.id, label: x.name }))}
            value={tripId}
            onPick={(v) => {
              setTripChoice(v);
              setPlaceChoice(null);
              setFound(null);
              setOptions(null);
            }}
          />
        </>
      ) : null}
      {places.length ? (
        <>
          <Text style={s.label}>Place on {trip.data?.trip.name}</Text>
          <Pick options={places.map((p) => ({ value: p.id, label: p.name }))} value={placeId} onPick={setPlaceChoice} />
        </>
      ) : null}
      <Text style={s.label}>On the map (optional)</Text>
      {found ? (
        <>
          <Row
            text={`${found.name}\n${found.address}`}
            on
            onPress={() => {
              setFound(null);
              setAutoFound(false);
            }}
          />
          {autoFound ? <Text style={s.note}>Found by its name. Tap it if this is not the place.</Text> : null}
        </>
      ) : (
        <>
          <Btn label={looking ? 'Looking…' : 'Find it on the map'} icon="mappin.and.ellipse" disabled={looking || !title.trim()} onPress={() => void look()} />
          {shared.address && !looking ? <Text style={s.note}>Address: {shared.address}</Text> : null}
          {options?.length === 0 ? <Text style={s.note}>Nothing found by that name. You can still save it, and find it on the map later from its details.</Text> : null}
          {options?.map((o) => (
            <Row
              key={o.placeId}
              text={`${o.name}\n${o.address}`}
              onPress={() => take(o, false)}
            />
          ))}
        </>
      )}
      <Field label="Notes" value={note} onChangeText={setNote} multiline maxLength={2000} />
      <Btn primary label={save.isPending ? 'Saving…' : 'Save as idea'} disabled={save.isPending || !title.trim() || !trip.data} onPress={keep} />
      <Text style={s.note}>Saving books nothing. What was guessed is marked To check.</Text>
    </>
  );
}

/** A place chosen from Google's results: its pin and what Google calls its address. */
function placed(f: Found) {
  const o = chosen({ address: f.address, lat: f.lat, lng: f.lng, placeId: f.placeId });
  return { address_lookup: o.lookup, latitude: o.latitude, longitude: o.longitude, pin_status: o.pin_status };
}

function Row({ text, on, onPress }: { text: string; on?: boolean; onPress: () => void }) {
  return (
    <Tap accessibilityRole="radio" accessibilityState={{ checked: !!on }} onPress={onPress} style={styles.row}>
      <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? t.blue : t.sub} />
      <Text style={[s.text, { flex: 1 }]}>{text}</Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: t.bg },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.line },
  title: { flex: 1, color: t.ink, fontSize: 18, fontWeight: '800' },
  cancel: { minHeight: 44, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, padding: 10, borderRadius: 14, backgroundColor: t.panel, borderWidth: 1, borderColor: t.line },
});
