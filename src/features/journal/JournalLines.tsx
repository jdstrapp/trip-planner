// The journal of an entry in the website's details panel (V3.4): read only. Moments are added and
// changed on the iPhone, and their photos stay there.
import { Linking, StyleSheet, Text, View } from 'react-native';

import { useJournal } from '@/data/journal';
import { formatDate } from '@/domain/dates';
import { stars, type Moment } from '@/domain/journal';
import { formatTime, utcToLocal, type TimeFormat } from '@/domain/time';
import { colors, font } from '@/theme/tokens';

/** An entry's moments, newest first. */
export function useEntryMoments(tripId: string, entryId: string | null): Moment[] {
  const { data } = useJournal(tripId, !!entryId);
  return (data ?? []).filter((m) => m.entry_id === entryId);
}

export function JournalLines({ list, format }: { list: Moment[]; format: TimeFormat }) {
  return (
    <>
      {list.map((m) => {
        const at = utcToLocal(m.happened_at, m.time_zone);
        return (
          <View key={m.id} style={styles.moment}>
            <Text style={styles.when}>
              {formatDate(at.date, { weekday: true })} · {formatTime(at.time, format)}
              {m.rating ? <Text accessibilityLabel={`${m.rating} of 5`}>{`  ${stars(m.rating)}`}</Text> : null}
            </Text>
            {m.had ? <Text style={styles.had}>{m.had}</Text> : null}
            {m.note ? <Text style={styles.text}>{m.note}</Text> : null}
            {m.about ? (
              <>
                <Text style={styles.text}>{m.about.text}</Text>
                <Text style={styles.when}>
                  About {m.about.name}, written by AI{m.about.sources.length ? ' from ' : ''}
                  {m.about.sources.map((s, i) => (
                    <Text key={s.url}>
                      {i ? ', ' : ''}
                      <Text accessibilityRole="link" style={styles.link} onPress={() => void Linking.openURL(s.url)}>
                        {s.name}
                      </Text>
                    </Text>
                  ))}
                </Text>
              </>
            ) : null}
            {m.has_photo ? <Text style={styles.when}>Its photo is on your iPhone and in Google Photos.</Text> : null}
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  moment: { gap: 2, paddingVertical: 6 },
  when: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  had: { fontFamily: font.family, fontSize: 15, fontWeight: '600', color: colors.ink },
  link: { textDecorationLine: 'underline' },
  text: { fontFamily: font.family, fontSize: 15, color: colors.ink, lineHeight: 21 },
});
