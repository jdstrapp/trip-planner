// Menu > Journal (V3.4): what you had, day by day, newest first. Works from the phone's own copy.
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Alert, Text, View } from 'react-native';

import { useJournal } from '@/data/journal';
import type { Entry } from '@/data/models';
import { formatDate } from '@/domain/dates';
import { stars, withQueued } from '@/domain/journal';
import { formatTime, utcToLocal, type TimeFormat } from '@/domain/time';
import { Btn, styles } from '@/features/capture/parts';
import { Card, Head, MenuPage } from '@/features/travel/MenuScreens';
import { Tap } from '@/features/travel/Tap';
import { AboutPart } from './AboutPart';
import { photoUri, removePhoto } from './photos';
import { removeMoment, useWaiting } from './queue';
import type { MomentStart } from './MomentView';

export function JournalView({ tripId, entries, format, onAdd, onEdit, onClose }: { tripId: string; entries: Entry[]; format: TimeFormat; onAdd: () => void; onEdit: (s: MomentStart) => void; onClose: () => void }) {
  const qc = useQueryClient();
  const saved = useJournal(tripId);
  const waiting = useWaiting();
  const list = withQueued(saved.data ?? [], waiting, tripId);
  const day = (m: (typeof list)[number]) => utcToLocal(m.happened_at, m.time_zone).date;

  const remove = (id: string, photo: boolean) =>
    Alert.alert('Delete this moment?', `This cannot be undone.${photo ? ' A photo in your iPhone Photos or Google Photos stays there.' : ''}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void removeMoment(qc, id, tripId).then(
            () => removePhoto(id),
            () => Alert.alert('Could not delete', 'This needs a connection. Try again when you are online.'),
          ),
      },
    ]);

  return (
    <MenuPage visible title="Journal" onClose={onClose}>
      <Btn primary label="Add a moment" icon="plus" onPress={onAdd} />
      {!list.length ? <Text style={styles.sub}>{saved.isPending && !saved.isError ? 'Loading…' : saved.isError && !saved.data ? 'The journal could not be loaded. It shows here when you are online.' : 'Nothing yet. Add a photo of lunch, a note or a rating, and it is kept here with the place.'}</Text> : null}
      {list.map((m, i) => {
        const photo = m.has_photo ? photoUri(m.id) : null;
        const heading = i === 0 || day(m) !== day(list[i - 1]) ? formatDate(day(m), { weekday: true }) : null;
        const place = entries.find((e) => e.id === m.entry_id)?.title ?? m.newTitle;
        return (
          <View key={m.id} style={{ gap: 8 }}>
            {heading ? <Head>{heading.toUpperCase()}</Head> : null}
            <Card>
              {photo ? <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" accessibilityLabel={`Photo at ${place ?? 'this place'}`} /> : null}
              <Text style={styles.sub}>
                {[formatTime(utcToLocal(m.happened_at, m.time_zone).time, format), place].filter(Boolean).join(' · ')}
                {m.waiting ? ' · Waiting for a connection' : ''}
              </Text>
              {m.had ? <Text style={[styles.text, { fontWeight: '700' }]}>{m.had}</Text> : null}
              {m.rating ? <Text accessibilityLabel={`${m.rating} of 5`} style={styles.text}>{stars(m.rating)}</Text> : null}
              {m.note ? <Text style={styles.text}>{m.note}</Text> : null}
              {m.about ? <AboutPart about={m.about} /> : null}
              {m.has_photo && !photo ? <Text style={styles.note}>The photo is not on this iPhone. Look in Google Photos.</Text> : null}
              <View style={[styles.row, { gap: 20 }]}>
                <Tap accessibilityRole="button" onPress={() => onEdit({ moment: m, waiting: waiting.find((q) => q.moment.id === m.id) ?? null })} style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={styles.link}>Edit</Text>
                </Tap>
                <Tap accessibilityRole="button" onPress={() => remove(m.id, m.has_photo)} style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={styles.link}>Delete</Text>
                </Tap>
              </View>
            </Card>
          </View>
        );
      })}
    </MenuPage>
  );
}
