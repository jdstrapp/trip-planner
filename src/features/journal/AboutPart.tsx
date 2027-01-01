// What Claude said about the place, kept with a journal moment (change request 92): the whole talk
// on a tap, with the pages it was read from. Without a description of your own, its first lines show.
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';

import type { About } from '@/domain/journal';
import { SURE_LINE } from '@/features/capture/answer';
import { Act, styles } from '@/features/capture/parts';
import { Head } from '@/features/travel/MenuScreens';

export function AboutPart({ about, brief, onRemove }: { about: About; brief?: boolean; onRemove?: () => void }) {
  const [all, setAll] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Head icon="text.book.closed">ABOUT THIS PLACE</Head>
      <Text style={[styles.text, { fontWeight: '700' }]}>{about.sure === 'sure' ? about.name : `${SURE_LINE[about.sure]} ${about.name}`}</Text>
      {all || !brief ? (
        <Text style={styles.text} numberOfLines={all ? undefined : 4} selectable={all}>
          {about.text}
        </Text>
      ) : null}
      {all
        ? about.sources.map((s) => <Act key={s.url} link icon="safari" label={s.name} onPress={() => void Linking.openURL(s.url)} />)
        : null}
      <View style={[styles.row, { gap: 20 }]}>
        <Act icon={all ? 'chevron.up' : 'chevron.down'} label={all ? 'Show less' : 'Read more'} onPress={() => setAll(!all)} />
        {onRemove ? <Act danger icon="trash" label="Leave it out" onPress={onRemove} /> : null}
      </View>
      {all || !brief ? <Text style={styles.note}>Written by AI from the pages linked.</Text> : null}
    </View>
  );
}
