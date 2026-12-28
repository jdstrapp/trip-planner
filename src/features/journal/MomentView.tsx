// Add to the journal, or change a moment (V3.4, docs/14): a photo, what you had, a note, a rating
// and when, at a place on the trip or a new one. The place is proposed from where you are; nothing
// is saved until you press Save. It works without a connection.
import DateTimePicker from '@react-native-community/datetimepicker';
import { useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Switch, Text, View } from 'react-native';

import type { Entry, TripDay } from '@/data/models';
import { readJournalPhoto } from '@/data/whatsThis';
import { finishFor, JOURNAL_KEY, matches, takenAt, takenWhere, type About, type Moment, type Queued } from '@/domain/journal';
import { clearAiField, markAiFilled } from '@/domain/review';
import { deviceTimeZone, utcToLocal } from '@/domain/time';
import { Btn, Field, NEW_TYPES, Pick, styles, type NewType } from '@/features/capture/parts';
import { choosePhoto, forClaude, takePhoto, type Photo } from '@/features/capture/photo';
import { keptAnswer } from '@/features/capture/answer';
import { askAt, type NearNames } from '@/features/capture/ask';
import { spotAt } from '@/features/capture/where';
import { draftToPayload, newDraft, type DraftContext } from '@/features/entries/draft';
import { Card, Head, MenuPage } from '@/features/travel/MenuScreens';
import { Tap } from '@/features/travel/Tap';
import { t } from '@/features/travel/theme';
import type { LatLng } from '@/features/travel/travel';
import { AboutPart } from './AboutPart';
import { keepPhoto, photoUri, toAlbum } from './photos';
import { addMoment } from './queue';

const NEW = 'new';

export type MomentStart = {
  /** The entry it was opened from. */
  entryId?: string | null;
  /** A dropped pin or a What's this? position; null means where you are. */
  at?: LatLng | null;
  /** From What's this?: its name and photo, and what Claude said. */
  title?: string;
  photo?: Photo | null;
  about?: About | null;
  /** Changing one already made (with what is still waiting for it, if anything). */
  moment?: Moment;
  waiting?: Queued | null;
};

export function MomentView({
  start,
  tripId,
  tripName,
  entries,
  days,
  here,
  near,
  ctx,
  offline,
  onClose,
}: {
  start: MomentStart;
  tripId: string;
  tripName: string;
  entries: Entry[];
  days: TripDay[];
  here: LatLng | null;
  /** The trip's places around a position, nearest first. */
  near: NearNames;
  ctx: DraftContext;
  offline: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const old = start.moment ?? null;
  const [id] = useState(() => old?.id ?? Crypto.randomUUID());
  const [photo, setPhoto] = useState<Photo | null>(start.photo ?? null);
  const [at, setAt] = useState<LatLng | null>(old ? (old.latitude != null && old.longitude != null ? { lat: old.latitude, lng: old.longitude } : null) : (start.at ?? here));
  const [when, setWhen] = useState(() => old?.happened_at ?? new Date().toISOString());
  const [zone, setZone] = useState(() => old?.time_zone ?? deviceTimeZone());
  const [had, setHad] = useState(old?.had ?? '');
  const [ai, setAi] = useState(old?.ai_fields ?? {});
  const [note, setNote] = useState(old?.note ?? '');
  const [rating, setRating] = useState<number | null>(old?.rating ?? null);
  const [about, setAbout] = useState<About | null>(old ? (old.about ?? null) : (start.about ?? null));
  const [title, setTitle] = useState(start.waiting?.newEntry?.title ?? start.title ?? '');
  const [type, setType] = useState<NewType>((start.waiting?.newEntry?.type as NewType | undefined) ?? (start.title ? 'Sites' : 'Restaurants'));
  /** Chosen by you; null: the proposal stands. */
  const [chosen, setChosen] = useState<string | null>(old ? (old.entry_id ?? (start.waiting?.newEntry ? NEW : null)) : (start.entryId ?? null));
  const [done, setDone] = useState(true);
  const [busy, setBusy] = useState<null | 'save' | 'read' | 'ask'>(null);
  const typed = useRef(!!start.title);

  const found = useMemo(() => matches(entries, at, when), [entries, at, when]);
  // A named answer from What's this? is its own place unless the trip has one right here.
  const target = chosen ?? (old ? null : (found.best?.entry.id ?? NEW));
  const entry = target && target !== NEW ? (entries.find((e) => e.id === target) ?? null) : null;
  const choices = [entry, found.best?.entry, ...found.others.map((m) => m.entry)].filter((e, i, all): e is Entry => !!e && all.findIndex((x) => x?.id === e.id) === i);

  // A landmark's own name (Apple) saves typing for a new place.
  useEffect(() => {
    if (old || !at) return;
    let gone = false;
    void spotAt(at).then((s) => {
      if (!gone && s.name && !typed.current) setTitle(s.name);
    });
    return () => {
      gone = true;
    };
  }, [at, old]);

  const add = async (pick: () => Promise<Photo | null>) => {
    try {
      const p = await pick();
      if (!p) return;
      setPhoto(p);
      if (!p.fromLibrary) return;
      // An older photo: its own time and place, where the trip was on that day.
      const device = deviceTimeZone();
      const guess = takenAt(p.exif, device);
      if (guess) {
        const day = utcToLocal(guess, device).date;
        const z = days.some((d) => d.date === day) ? (ctx.zoneOn?.(day) ?? device) : device;
        setZone(z);
        setWhen(takenAt(p.exif, z) ?? guess);
      }
      const where = takenWhere(p.exif);
      if (where && !start.at) setAt(where);
    } catch (e) {
      Alert.alert('No photo', e instanceof Error ? e.message : 'The photo could not be opened.');
    }
  };

  const shown = photo?.uri ?? (old?.has_photo ? photoUri(old.id) : null);

  const read = async () => {
    if (!photo) return;
    setBusy('read');
    try {
      const r = await readJournalPhoto(await forClaude(photo), entry?.title ?? (title.trim() || null), entry?.type ?? type);
      if (!r.had) Alert.alert('Not sure', 'Claude could not tell from this photo. Type it instead.');
      else {
        setHad(r.had);
        setAi((a) => markAiFilled(a, ['had']));
      }
    } catch (e) {
      Alert.alert('No answer', e instanceof Error ? e.message : 'Try again in a minute.');
    } finally {
      setBusy(null);
    }
  };

  // The place itself, by its name and pin: your photo may be of lunch, so it is not sent.
  const placeName = entry?.title ?? (target === NEW ? title.trim() : '');
  const pinned = entry?.latitude != null && entry.longitude != null && entry.pin_status !== 'missing' ? { lat: entry.latitude, lng: entry.longitude } : null;
  const where = pinned ?? at;
  const tell = async () => {
    setBusy('ask');
    try {
      const a = await askAt(qc, { photo: null, question: placeName, at: where, standing: !old && !start.at && !pinned && !photo?.fromLibrary, heading: null, near });
      setAbout(keptAnswer(a, new Date()));
    } catch (e) {
      Alert.alert('No answer', e instanceof Error ? e.message : 'Try again in a minute.');
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!photo && !shown && !had.trim() && !note.trim() && !rating && !about) return Alert.alert('Nothing to save yet', 'Add a photo, what you had, a note or a rating.');
    let newEntry: Queued['newEntry'] = null;
    if (target === NEW) {
      if (!title.trim()) return Alert.alert('Which place?', 'Give the new place a name, or choose one from the list.');
      const l = utcToLocal(when, zone);
      const day = days.find((d) => d.date === l.date);
      const r = draftToPayload(
        newDraft(tripId, zone, {
          title: title.trim(),
          type,
          stage: 'done',
          booking_status: 'not_needed',
          place_id: day?.place_id ?? null,
          date: l.date,
          start_time: l.time,
          address: at ? `${at.lat.toFixed(6)}, ${at.lng.toFixed(6)}` : '',
          latitude: at?.lat ?? null,
          longitude: at?.lng ?? null,
          pin_status: at ? 'verified' : 'missing',
          source: 'iPhone journal',
          custom_metadata: { [JOURNAL_KEY]: id },
        }),
        ctx,
      );
      if (!r.ok) return Alert.alert('Could not save', Object.values(r.errors).join('\n'));
      newEntry = r.payload;
    }
    setBusy('save');
    try {
      const moment: Moment = {
        id,
        trip_id: tripId,
        entry_id: entry?.id ?? null,
        happened_at: when,
        time_zone: zone,
        had: had.trim() || null,
        note: note.trim() || null,
        rating,
        latitude: at?.lat ?? null,
        longitude: at?.lng ?? null,
        has_photo: !!photo || !!old?.has_photo,
        ai_fields: ai,
        about,
      };
      if (photo) await keepPhoto(id, photo);
      const finish = old ? (start.waiting?.finish ?? null) : entry && done ? finishFor(entry, moment, days) : null;
      await addMoment(qc, { moment, newEntry, finish });
      // Photos chosen from the library are in it already.
      const kept = photo && !photo.fromLibrary ? await toAlbum(photo, tripName).catch(() => 'off' as const) : null;
      onClose();
      // After the page has slid away: iOS drops an alert shown while it is closing.
      if (kept === 'off')
        setTimeout(() => Alert.alert('Saved in the journal', 'The photo is in this app only. To back it up with Google Photos, allow Photos for Trip Planner in the iPhone Settings app.'), 700);
    } catch (e) {
      setBusy(null);
      Alert.alert('Could not save', e instanceof Error ? e.message : 'Try again.');
    }
  };

  return (
    <MenuPage visible title={old ? 'Journal moment' : 'Add to the journal'} onClose={onClose}>
      {shown ? <Image source={{ uri: shown }} style={styles.photo} contentFit="cover" accessibilityLabel="The photo" /> : null}
      <View style={styles.row}>
        <Btn grow label={shown ? 'Take another' : 'Take a photo'} icon="camera.fill" primary={!shown} disabled={!!busy} onPress={() => void add(takePhoto)} />
        <Btn grow label="Choose one" icon="photo" disabled={!!busy} onPress={() => void add(choosePhoto)} />
      </View>

      <Card>
        <Head>WHERE</Head>
        {choices.map((e) => (
          <Tap key={e.id} accessibilityRole="radio" accessibilityState={{ checked: target === e.id }} onPress={() => setChosen(e.id)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <SymbolView name={target === e.id ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={target === e.id ? t.blue : t.sub} />
            <Text style={[styles.text, { flex: 1 }]} numberOfLines={2}>
              {e.title}
            </Text>
          </Tap>
        ))}
        {!old || start.waiting?.newEntry ? (
          <Tap accessibilityRole="radio" accessibilityState={{ checked: target === NEW }} onPress={() => setChosen(NEW)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <SymbolView name={target === NEW ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={target === NEW ? t.blue : t.sub} />
            <Text style={[styles.text, { flex: 1 }]}>A new place</Text>
          </Tap>
        ) : null}
        {target === NEW ? (
          <>
            <Field
              label="Its name"
              value={title}
              onChangeText={(v) => {
                typed.current = true;
                setTitle(v);
              }}
              maxLength={200}
              returnKeyType="done"
            />
            <Pick options={NEW_TYPES} value={type} onPick={setType} />
          </>
        ) : null}
        {entry && !old && entry.stage !== 'done' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
            <Text style={styles.text}>Mark it Done</Text>
            <Switch value={done} onValueChange={setDone} accessibilityLabel="Mark it Done" />
          </View>
        ) : null}
      </Card>

      <Field
        label="What I had or saw"
        value={had}
        onChangeText={(v) => {
          setHad(v);
          setAi((a) => clearAiField(a, 'had'));
        }}
        maxLength={500}
        placeholder="Bun cha and an iced coffee"
        returnKeyType="done"
      />
      {ai.had ? <Text style={styles.note}>Read from your photo by AI: check it, or edit it.</Text> : null}
      {photo && !offline ? (
        busy === 'read' ? (
          <ActivityIndicator color={t.blue} accessibilityLabel="Reading the photo" />
        ) : (
          <Btn label="Ask Claude what is in the photo" icon="text.viewfinder" disabled={!!busy} onPress={() => void read()} />
        )
      ) : null}
      <Field label="Note" value={note} onChangeText={setNote} maxLength={4000} multiline />
      {about ? (
        <Card>
          <AboutPart about={about} onRemove={() => setAbout(null)} />
        </Card>
      ) : busy === 'ask' ? (
        <View style={[styles.row, { alignItems: 'center' }]}>
          <ActivityIndicator color={t.blue} />
          <Text style={[styles.sub, { flex: 1 }]}>Claude is looking it up. This can take a minute; keep this page open.</Text>
        </View>
      ) : !offline && (placeName || where) ? (
        <Btn label="Tell me about this place" icon="text.book.closed" disabled={!!busy} onPress={() => void tell()} />
      ) : null}

      <View style={{ gap: 4 }}>
        <Text style={styles.label}>Rating</Text>
        <View style={styles.row}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Tap key={n} accessibilityRole="button" accessibilityLabel={`${n} of 5`} accessibilityState={{ selected: rating === n }} onPress={() => setRating(rating === n ? null : n)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <SymbolView name={rating && n <= rating ? 'star.fill' : 'star'} size={26} tintColor={rating && n <= rating ? t.blue : t.sub} />
            </Tap>
          ))}
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={styles.label}>When (local time there)</Text>
        <DateTimePicker value={new Date(when)} mode="datetime" display="compact" timeZoneName={zone} maximumDate={new Date()} onChange={(_e, d) => d && setWhen(d.toISOString())} />
      </View>

      <Btn primary label={busy === 'save' ? 'Saving…' : 'Save'} disabled={!!busy} onPress={() => void save()} />
      <Text style={styles.note}>Photos stay on this iPhone, and the ones you take here go to the album “Trip Planner · {tripName}” in Photos.{offline ? ' No connection: this is sent to your trip when you are online.' : ''}</Text>
    </MenuPage>
  );
}
