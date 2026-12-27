// What's this? (V3.4, docs/14; owner, Dec 26, 2026): point the camera at something, or type or
// dictate its name, or just ask what is here, and Claude answers like a local guide (owner's sample,
// Dec 27, 2026), with whether you can go in and where it read it. The photo, where you are and which way the phone points go to Claude only when you
// ask; nothing is kept unless you save it as an idea or in the journal.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as Speech from 'expo-speech';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Text, View } from 'react-native';

import { askWhatsThis, questionsLeft, type Answer } from '@/data/whatsThis';
import { takenWhere } from '@/domain/journal';
import { Card, Head, MenuPage } from '@/features/travel/MenuScreens';
import { Tap } from '@/features/travel/Tap';
import { t } from '@/features/travel/theme';
import type { LatLng } from '@/features/travel/travel';
import { useFacing } from '@/features/travel/useFacing';
import { answerSpeech, hoursLine, SURE_LINE, visitLine } from './answer';
import { choosePhoto, forClaude, takePhoto, type Photo } from './photo';
import { Btn, Field, styles } from './parts';
import { exactly, spotAt } from './where';

const LEFT = ['questions-left'] as const;

export type SavedAnswer = { answer: Answer; at: LatLng | null; photo: Photo | null };

export function WhatsThisView({
  about,
  at,
  here,
  near,
  offline,
  onJournal,
  onIdea,
  onClose,
}: {
  /** The name to ask about (from an entry); empty from the map. */
  about: string;
  /** The position asked about: a dropped pin or an entry; null means where you are. */
  at: LatLng | null;
  here: LatLng | null;
  /** The trip's places around a position, nearest first. */
  near: (at: LatLng) => { name: string; metres: number }[];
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
      const spot = await spotAt(where);
      const r = await askWhatsThis({
        photo: photo ? await forClaude(photo) : null,
        question: words.trim() || null,
        at: where,
        standing: !!where && !at && !photo?.fromLibrary,
        heading: photo?.heading != null ? Math.round(photo.heading) % 360 : null,
        address: spot.address,
        town: spot.town,
        country: spot.country,
        near: where ? near(where) : [],
      });
      qc.setQueryData(LEFT, r.left);
      if (open.current) setAnswer({ answer: r.answer, at: where, photo, day: new Date().toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }) });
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
  // With neither a photo nor words, the question is about the place itself.
  const place = !photo && !words.trim();
  const nowhere = place && !at && !here;
  return (
    <MenuPage visible title="What's this?" onClose={onClose}>
      {photo ? <Image source={{ uri: photo.uri }} style={styles.photo} contentFit="cover" accessibilityLabel="Your photo" /> : null}
      {!a ? (
        <>
          <View style={styles.row}>
            <Btn grow label={photo ? 'Take another' : 'Take a photo'} icon="camera.fill" disabled={busy} onPress={() => void add(takePhoto)} />
            <Btn grow label="Choose one" icon="photo" disabled={busy} onPress={() => void add(choosePhoto)} />
          </View>
          <Field
            label={photo ? 'Anything to add? (optional)' : 'Or type or dictate its name'}
            value={words}
            onChangeText={setWords}
            editable={!busy}
            maxLength={500}
            placeholder={photo ? 'The small red building on the left' : 'The gate at the end of the street'}
            returnKeyType="done"
          />
          {photo?.fromLibrary && !photo.at ? <Text style={styles.note}>This photo does not say where it was taken: adding the town helps.</Text> : null}
          <Btn primary label={busy ? 'Looking it up…' : place ? "What's here?" : 'Ask Claude'} icon={place ? 'location.fill' : undefined} disabled={busy || offline || nowhere} onPress={() => void ask()} />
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
            {left.data != null ? `${left.data} of 40 questions left in these 24 hours. ` : ''}The position and any photo go to Claude to answer. They are not saved.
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
          <Btn label={talking ? 'Stop' : 'Read it to me'} icon={talking ? 'stop.fill' : 'speaker.wave.2.fill'} onPress={say} />
          {visit || hours || source ? (
            <Card>
              <Head>VISITING</Head>
              {visit ? <Text style={styles.text}>{visit}</Text> : null}
              {hours ? <Text style={styles.sub}>{hours}</Text> : null}
              {source ? (
                <Tap accessibilityRole="link" onPress={() => void Linking.openURL(source)} hitSlop={6}>
                  <Text style={styles.link}>Where this was read</Text>
                </Tap>
              ) : null}
            </Card>
          ) : null}
          {a.sources.length ? (
            <Card>
              <Head>LEARN MORE</Head>
              {a.sources.map((s) => (
                <Tap key={s.url} accessibilityRole="link" onPress={() => void Linking.openURL(s.url)} hitSlop={6}>
                  <Text style={styles.link}>{s.name}</Text>
                </Tap>
              ))}
            </Card>
          ) : null}
          <View style={styles.row}>
            <Btn grow label="Journal" icon="book.closed" onPress={() => onJournal(answer!)} />
            <Btn grow label="Save as idea" icon="star" disabled={offline} onPress={() => onIdea(answer!)} />
          </View>
          <Btn label="Ask something else" onPress={again} />
          <Text style={styles.note}>Written by AI from the pages linked. Check anything that matters.</Text>
        </>
      )}
    </MenuPage>
  );
}
