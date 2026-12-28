// What Claude said about the place, kept with a journal moment (change request 92): a few lines,
// the rest on a tap, and the pages it was read from.
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';

import type { About } from '@/domain/journal';
import { SURE_LINE } from '@/features/capture/answer';
import { styles } from '@/features/capture/parts';
import { Head } from '@/features/travel/MenuScreens';
import { Tap } from '@/features/travel/Tap';

export function AboutPart({ about, onRemove }: { about: About; onRemove?: () => void }) {
  const [all, setAll] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Head>ABOUT THIS PLACE</Head>
      <Text style={[styles.text, { fontWeight: '700' }]}>{about.sure === 'sure' ? about.name : `${SURE_LINE[about.sure]} ${about.name}`}</Text>
      <Text style={styles.text} numberOfLines={all ? undefined : 4} selectable={all}>
        {about.text}
      </Text>
      {all
        ? about.sources.map((s) => (
            <Tap key={s.url} accessibilityRole="link" onPress={() => void Linking.openURL(s.url)} hitSlop={6}>
              <Text style={styles.link}>{s.name}</Text>
            </Tap>
          ))
        : null}
      <View style={[styles.row, { gap: 20 }]}>
        <Tap accessibilityRole="button" onPress={() => setAll(!all)} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={styles.link}>{all ? 'Show less' : 'Read it all'}</Text>
        </Tap>
        {onRemove ? (
          <Tap accessibilityRole="button" onPress={onRemove} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={styles.link}>Leave it out</Text>
          </Tap>
        ) : null}
      </View>
      <Text style={styles.note}>Written by AI from the pages linked.</Text>
    </View>
  );
}
