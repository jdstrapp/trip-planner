// Menu > Journal (V3.4): what you had, day by day, newest first. Works from the phone's own copy.
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Alert, Text, View } from 'react-native';

import { useJournal } from '@/data/journal';
import type { Entry } from '@/data/models';
import { formatDate } from '@/domain/dates';
import { withQueued } from '@/domain/journal';
import { formatTime, utcToLocal, type TimeFormat } from '@/domain/time';
import { Act, Btn, Line, Stars, styles } from '@/features/capture/parts';
import { Card, Head, MenuPage } from '@/features/travel/MenuScreens';
import { typeSymbol } from '@/features/travel/itinerary';
import { PhotoStrip } from '@/features/travel/PhotoRow';
import { t } from '@/features/travel/theme';
import { usePlacePhotos, useWikiPhotos } from '@/features/travel/usePhotos';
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
      <Btn primary label="Add to journal" icon="plus" onPress={onAdd} />
      {!list.length && !saved.isPending ? (
        <View style={{ alignItems: 'center', paddingTop: 24 }}>
          <SymbolView name="book.closed" size={44} tintColor={t.sub} />
        </View>
      ) : null}
      {!list.length ? <Text style={[styles.sub, { textAlign: 'center' }]}>{saved.isPending && !saved.isError ? 'Loading…' : saved.isError && !saved.data ? 'The journal could not be loaded. It shows here when you are online.' : 'Nothing yet. Add a photo of lunch, a note or a rating, and it is kept here with the place.'}</Text> : null}
      {list.map((m, i) => {
        const heading = i === 0 || day(m) !== day(list[i - 1]) ? formatDate(day(m), { weekday: true }) : null;
        return (
          <View key={m.id} style={{ gap: 8 }}>
            {heading ? <Head icon="calendar">{heading.toUpperCase()}</Head> : null}
            <MomentCard
              m={m}
              entry={entries.find((e) => e.id === m.entry_id) ?? null}
              time={formatTime(utcToLocal(m.happened_at, m.time_zone).time, format)}
              onEdit={() => onEdit({ moment: m, waiting: waiting.find((q) => q.moment.id === m.id) ?? null })}
              onDelete={() => remove(m.id, m.has_photo)}
            />
          </View>
        );
      })}
    </MenuPage>
  );
}

type Listed = ReturnType<typeof withQueued>[number];

/** One moment: your photo with its caption; with none on this phone, photos of the place, with their credit. */
function MomentCard({ m, entry, time, onEdit, onDelete }: { m: Listed; entry: Entry | null; time: string; onEdit: () => void; onDelete: () => void }) {
  const place = entry?.title ?? m.newTitle;
  const photo = m.has_photo ? photoUri(m.id) : null;
  const ofEntry = useWikiPhotos(photo ? null : entry);
  const at = m.latitude != null && m.longitude != null ? { lat: m.latitude, lng: m.longitude } : null;
  const ofPlace = usePlacePhotos(!photo && !entry && m.about && m.about.sure !== 'unsure' ? { name: m.about.name, sources: m.about.sources, at } : null);
  return (
    <Card>
      {photo ? <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" accessibilityLabel={m.had ?? `Photo at ${place ?? 'this place'}`} /> : <PhotoStrip photos={entry ? ofEntry : ofPlace} name={place ?? 'this place'} />}
      {m.had ? <Text style={[styles.text, { fontWeight: '700' }]}>{m.had}</Text> : null}
      <Line icon={entry ? (typeSymbol(entry) as SFSymbol) : 'mappin'}>{[time, place].filter(Boolean).join(' · ')}</Line>
      {m.waiting ? <Line icon="icloud.slash">Waiting for a connection</Line> : null}
      {m.rating ? <Stars rating={m.rating} /> : null}
      {m.note ? <Text style={styles.text}>{m.note}</Text> : null}
      {m.about ? <AboutPart about={m.about} brief={!!m.note} /> : null}
      {m.has_photo && !photo ? <Line icon="photo">Your photo is not on this iPhone. Look in Google Photos.</Line> : null}
      <View style={[styles.row, { gap: 20 }]}>
        <Act icon="pencil" label="Edit" onPress={onEdit} />
        <Act danger icon="trash" label="Delete" onPress={onDelete} />
      </View>
    </Card>
  );
}
