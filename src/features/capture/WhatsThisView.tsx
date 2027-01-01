// What's here? (V3.4; called What's this? until change request 101, docs/14; owner, Dec 26, 2026): point the camera at something, or type or
// dictate its name, or just ask what is here, and Claude answers like a local guide (owner's sample,
// Dec 27, 2026), with whether you can go in and where it read it. The photo, where you are and which way the phone points go to Claude only when you
// ask. A photo taken here goes to the trip's album in Photos (change request 104); the answer is kept
// only when you save it as an idea or in the journal.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as Speech from 'expo-speech';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Text, View } from 'react-native';

import { questionsLeft, type Answer } from '@/data/whatsThis';
import { takenWhere } from '@/domain/journal';
import { Card, Head, MenuPage } from '@/features/travel/MenuScreens';
import { PhotoStrip } from '@/features/travel/PhotoRow';
import { t } from '@/features/travel/theme';
import type { LatLng } from '@/features/travel/travel';
import { usePlacePhotos } from '@/features/travel/usePhotos';
import { toAlbum } from '@/features/journal/photos';
import { useFacing } from '@/features/travel/useFacing';
import { askAt, LEFT, type NearNames } from './ask';
import { answerSpeech, hoursLine, SURE_LINE, visitLine } from './answer';
import { choosePhoto, forClaude, takePhoto, type Photo } from './photo';
import { Act, Btn, Field, Line, styles } from './parts';
import { exactly } from './where';

export type SavedAnswer = { answer: Answer; at: LatLng | null; photo: Photo | null };

export function WhatsThisView({
  tripName,
  about,
  at,
  here,
  near,
  offline,
  onJournal,
  onIdea,
  onClose,
}: {
  tripName: string;
  /** The name to ask about (from an entry); empty from the map. */
  about: string;
  /** The position asked about: a dropped pin or an entry; null means where you are. */
  at: LatLng | null;
  here: LatLng | null;
  /** The trip's places around a position, nearest first. */
  near: NearNames;
  offline: boolean;
  onJournal: (s: SavedAnswer) => void;
  onIdea: (s: SavedAnswer) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const facing = useFacing(!at);
  const left = useQuery({ queryKey: LEFT, queryFn: questionsLeft, enabled: !offline, staleTime: 0, retry: false });
  const [photo, setPhoto] = useState<(Photo & { at: LatLng | null; heading: number | null }) | null>(null);
  const [words, setWords] = useState(about);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<(SavedAnswer & { day: string }) | null>(null);
  const [talking, setTalking] = useState(false);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      void Speech.stop();
    };
  }, []);

  const add = async (pick: () => Promise<Photo | null>) => {
    setError(null);
    try {
      const p = await pick();
      // A library photo knows where it was taken, or nobody does; a new one was taken here.
      if (p && !p.fromLibrary)
        void toAlbum(p, tripName)
          .catch(() => 'off' as const)
          .then((r) => r === 'off' && Alert.alert('The photo was not kept', 'Allow Photos for Trip Planner in the iPhone Settings app, and the photos you take here are kept in the trip’s album.'));
      if (p) setPhoto({ ...p, at: p.fromLibrary ? takenWhere(p.exif) : (at ?? here), heading: p.fromLibrary || at ? null : facing });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The photo could not be opened.');
    }
  };

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      // The map's own position is rough; asking about the place itself needs a better one.
      const where = photo ? photo.at : (at ?? (await exactly(here)));
      const a = await askAt(qc, {
        photo: photo ? await forClaude(photo) : null,
        question: words,
        at: where,
        standing: !at && !photo?.fromLibrary,
        heading: photo?.heading != null ? Math.round(photo.heading) % 360 : null,
        near,
      });
      if (open.current) setAnswer({ answer: a, at: where, photo, day: new Date().toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }) });
    } catch (e) {
      if (open.current) setError(e instanceof Error ? e.message : 'Claude did not answer. Try again in a minute.');
      void left.refetch();
    } finally {
      if (open.current) setBusy(false);
    }
  };

  const say = () => {
    if (!answer) return;
    if (talking) {
      void Speech.stop();
      return setTalking(false);
    }
    setTalking(true);
    const stop = () => {
      if (open.current) setTalking(false);
    };
    Speech.speak(answerSpeech(answer.answer), { language: 'en-CA', onDone: stop, onStopped: stop, onError: stop });
  };

  const again = () => {
    void Speech.stop();
    setTalking(false);
    setAnswer(null);
    setPhoto(null);
    setWords('');
  };

  const a = answer?.answer;
  const hours = a && answer ? hoursLine(a, answer.day) : null;
  const source = a?.hours_source;
  const visit = a ? visitLine(a) : null;
  const placePhotos = usePlacePhotos(a && a.sure !== 'unsure' ? { name: a.name, local_name: a.local_name, sources: a.sources, at: answer?.at ?? null } : null);
  // With neither a photo nor words, the question is about the place itself.
  const place = !photo && !words.trim();
  const nowhere = place && !at && !here;
  return (
    <MenuPage visible title="What's here?" scrollKey={a ? 'answer' : 'ask'} onClose={onClose}>
      {photo ? <Image source={{ uri: photo.uri }} style={styles.photo} contentFit="cover" accessibilityLabel="Your photo" /> : null}
      {!a ? (
        <>
          <View style={styles.row}>
            <Btn grow label={photo ? 'Take another' : 'Take a photo'} icon="camera.fill" disabled={busy} onPress={() => void add(takePhoto)} />
            <Btn grow label="Choose one" icon="photo" disabled={busy} onPress={() => void add(choosePhoto)} />
          </View>
          <Field
            icon="text.alignleft"
            label={photo ? 'Anything to add? (optional)' : 'Or type or dictate its name'}
            value={words}
            onChangeText={setWords}
            editable={!busy}
            maxLength={500}
            placeholder={photo ? 'The small red building on the left' : 'The gate at the end of the street'}
            returnKeyType="done"
          />
          {photo?.fromLibrary && !photo.at ? <Text style={styles.note}>This photo does not say where it was taken: adding the town helps.</Text> : null}
          <Btn primary label={busy ? 'Looking it up…' : place ? "What's here?" : 'Ask Claude'} icon={place ? 'camera.viewfinder' : 'sparkles'} disabled={busy || offline || nowhere} onPress={() => void ask()} />
          {place && !busy ? <Text style={styles.note}>{nowhere ? "Allow location to ask what's here." : at ? 'Tells you about this spot on the map.' : 'Tells you about the place you are at. No photo needed.'}</Text> : null}
          {busy ? (
            <View style={[styles.row, { alignItems: 'center' }]}>
              <ActivityIndicator color={t.blue} />
              <Text style={[styles.sub, { flex: 1 }]}>Claude is looking it up. This can take a minute; keep this page open.</Text>
            </View>
          ) : null}
          {error ? (
            <Text accessibilityLiveRegion="polite" style={styles.error}>
              {error}
            </Text>
          ) : null}
          {offline ? <Text style={styles.note}>This needs a connection.</Text> : null}
          <Text style={styles.note}>
            {left.data != null ? `${left.data} of 40 questions left in these 24 hours. ` : ''}The position and any photo go to Claude to answer. Pictures of the place come from Wikipedia, which gets its name and a rough position.
          </Text>
        </>
      ) : (
        <>
          <Card>
            <Text style={styles.sub}>{SURE_LINE[a.sure]}</Text>
            <Text accessibilityRole="header" style={styles.title} selectable>
              {a.name}
            </Text>
            {a.local_name ? (
              <Text style={styles.text} selectable>
                {a.local_name}
              </Text>
            ) : null}
            <Text style={styles.text} selectable>
              {a.story}
            </Text>
            {a.sure !== 'sure' && a.others.length ? <Text style={styles.sub}>It could also be: {a.others.join('; ')}.</Text> : null}
          </Card>
          <PhotoStrip photos={placePhotos} name={a.name} />
          <Btn label={talking ? 'Stop' : 'Read it to me'} icon={talking ? 'stop.fill' : 'speaker.wave.2.fill'} onPress={say} />
          {visit || hours || source ? (
            <Card>
              <Head icon="ticket">VISITING</Head>
              {visit ? <Line strong icon="door.left.hand.open">{visit}</Line> : null}
              {hours ? <Line icon="clock">{hours}</Line> : null}
              {source ? <Act link icon="safari" label="Where this was read" onPress={() => void Linking.openURL(source)} /> : null}
            </Card>
          ) : null}
          {a.sources.length ? (
            <Card>
              <Head icon="book">LEARN MORE</Head>
              {a.sources.map((s) => (
                <Act key={s.url} link icon="safari" label={s.name} onPress={() => void Linking.openURL(s.url)} />
              ))}
            </Card>
          ) : null}
          <View style={styles.row}>
            <Btn grow label="Add to journal" icon="book.closed" onPress={() => onJournal(answer!)} />
            <Btn grow label="Save as idea" icon="lightbulb" disabled={offline} onPress={() => onIdea(answer!)} />
          </View>
          <Btn label="Ask something else" icon="arrow.counterclockwise" onPress={again} />
          <Text style={styles.note}>Written by AI from the pages linked. Check anything that matters.</Text>
        </>
      )}
    </MenuPage>
  );
}
