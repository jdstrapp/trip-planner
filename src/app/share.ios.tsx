// Share to Trip Planner (V3.4, docs/14): a link or a text from Safari, Google Maps, Instagram or
// any app, saved as an idea on a trip. Nothing is saved until you press Save.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useIncomingShare } from 'expo-sharing';
import { Image } from 'expo-image';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useEntries, usePlaceGuides, useSaveEntry, useTrip, useTrips } from '@/data/hooks';
import { findPlaces, type Found } from '@/data/maps';
import { chosen } from '@/domain/addressCheck';
import { formatDateRange, todayIn } from '@/domain/dates';
import { markAiFilled } from '@/domain/review';
import { alreadySaved, guessTrip, openTrips, pageWorthReading, readShare, sameName, withPage, type Shared } from '@/domain/share';
import { deviceTimeZone } from '@/domain/time';
import { phoneKind } from '@/domain/entryTypes';
import { draftToPayload, newDraft } from '@/features/entries/draft';
import { pageFacts } from '@/features/capture/page';
import { Btn, Field, KindRow, Label, Line, MenuRow, Pick, styles as s } from '@/features/capture/parts';
import { typeIcon } from '@/features/travel/itinerary';
import { Tap } from '@/features/travel/Tap';
import { TripPhoto } from '@/features/trips/TripPhoto';
import type { TripWithPlaces } from '@/data/models';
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
          <ShareForm key={`${shared.url}|${shared.title}`} shared={shared} image={page.data?.image ?? null} onDone={() => share.clearSharedPayloads()} />
        ) : (
          <Text style={s.sub}>There is no link or text in what was shared. Trip Planner can save links and text.</Text>
        )}
      </ScrollView>
    </View>
  );
}

/** "Vietnam · Feb 15 – Mar 2" */
const tripLine = (x: TripWithPlaces) => [x.name, x.exact_start_date && x.exact_end_date ? formatDateRange(x.exact_start_date, x.exact_end_date) : null].filter(Boolean).join(' · ');

function ShareForm({ shared, image, onDone }: { shared: Shared; image: string | null; onDone: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const trips = useTrips();
  const today = todayIn(deviceTimeZone());
  // Only trips running or still to come; one is guessed, the others are in a menu (change request 95).
  const open = openTrips(trips.data ?? [], today);
  const [tripChoice, setTripChoice] = useState<string | null>(null);
  const chosenTrip = open.find((x) => x.id === tripChoice) ?? guessTrip(open, shared);
  const tripId = chosenTrip?.id ?? '';
  const trip = useTrip(tripId);
  const entries = useEntries(tripId);
  const guides = usePlaceGuides(tripId);
  const save = useSaveEntry();

  const places = trip.data?.places ?? [];
  const [placeChoice, setPlaceChoice] = useState<string | null>(null);
  const placeId = places.find((p) => p.id === placeChoice)?.id ?? pickDay(trip.data?.days ?? [], today)?.place_id ?? places[0]?.id ?? null;
  const [title, setTitle] = useState(shared.title);
  const [type, setType] = useState(phoneKind(shared.type));
  const [note, setNote] = useState(shared.note);
  const [found, setFound] = useState<Found | null>(null);
  const [options, setOptions] = useState<Found[] | null>(null);
  const [looking, setLooking] = useState(false);
  /** The pin was chosen here by its name, not by you: it is marked To check. */
  const [autoFound, setAutoFound] = useState(false);

  const old = alreadySaved(entries.data ?? [], shared.url);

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
    const guessed = [shared.guessed && title.trim() === shared.title ? 'title' : null, type === phoneKind(shared.type) ? 'type' : null, (found ? autoFound : !!shared.address) ? 'address' : null].filter((f): f is string => !!f);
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
      {image ? <Image source={{ uri: image }} style={styles.page1} contentFit="cover" transition={150} accessible={false} /> : null}
      {shared.url ? <Line icon="link">{shared.url.length > 90 ? `${shared.url.slice(0, 90)}…` : shared.url}</Line> : null}
      {old ? <Text style={s.error}>This link is already on the trip, as “{old.title}”.</Text> : null}
      <Field
        icon="textformat"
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
      <Label icon="tag">Kind</Label>
      <KindRow value={type} onPick={setType} />
      <Label icon="suitcase">Trip</Label>
      {chosenTrip ? (
        <View style={styles.trip}>
          <TripPhoto trip={chosenTrip} height={110} creditColor={t.mute} />
          {open.length > 1 ? (
            <MenuRow
              label="Trip"
              value={tripLine(chosenTrip)}
              items={open.map((x) => ({
                id: x.id,
                label: tripLine(x),
                on: x.id === tripId,
                run: () => {
                  setTripChoice(x.id);
                  setPlaceChoice(null);
                  setFound(null);
                  setOptions(null);
                },
              }))}
            />
          ) : (
            <Text style={s.text}>{tripLine(chosenTrip)}</Text>
          )}
        </View>
      ) : null}
      {places.length ? (
        <>
          <Label icon="mappin.and.ellipse">{`Place on ${trip.data?.trip.name ?? 'the trip'}`}</Label>
          <Pick options={places.map((p) => ({ value: p.id, label: p.name }))} value={placeId} onPick={setPlaceChoice} />
        </>
      ) : null}
      <Label icon="map">On the map (optional)</Label>
      {found ? (
        <>
          <Row
            icon={typeIcon(type)}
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
              icon={typeIcon(type)}
              text={`${o.name}\n${o.address}`}
              onPress={() => take(o, false)}
            />
          ))}
        </>
      )}
      <Field icon="text.alignleft" label="Notes" value={note} onChangeText={setNote} multiline maxLength={2000} />
      <Btn primary icon="lightbulb" label={save.isPending ? 'Saving…' : 'Save as idea'} disabled={save.isPending || !title.trim() || !trip.data} onPress={keep} />
      <Text style={s.note}>Saving books nothing. What was guessed is marked To check.</Text>
    </>
  );
}

/** A place chosen from Google's results: its pin and what Google calls its address. */
function placed(f: Found) {
  const o = chosen({ address: f.address, lat: f.lat, lng: f.lng, placeId: f.placeId });
  return { address_lookup: o.lookup, latitude: o.latitude, longitude: o.longitude, pin_status: o.pin_status };
}

function Row({ icon, text, on, onPress }: { icon: string; text: string; on?: boolean; onPress: () => void }) {
  return (
    <Tap accessibilityRole="radio" accessibilityState={{ checked: !!on }} onPress={onPress} style={styles.row}>
      <SymbolView name={icon as SFSymbol} size={18} tintColor={on ? t.blue : t.sub} />
      <Text style={[s.text, { flex: 1 }]}>{text}</Text>
      <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? t.blue : t.sub} />
    </Tap>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: t.bg },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.line },
  trip: { gap: 10, padding: 10, borderRadius: 16, backgroundColor: t.panel, borderWidth: 1, borderColor: t.line },
  page1: { width: '100%', height: 180, borderRadius: 16, backgroundColor: t.chip },
  title: { flex: 1, color: t.ink, fontSize: 17, fontWeight: '800' },
  cancel: { minHeight: 44, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, padding: 10, borderRadius: 14, backgroundColor: t.panel, borderWidth: 1, borderColor: t.line },
});
