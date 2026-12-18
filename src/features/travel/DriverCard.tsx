// "Ask the way" (doc 14 §1): the place's name and address large in the local language, with
// "Please take me to" for a driver or a passer-by, read aloud (slower on request).
import * as Speech from 'expo-speech';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Entry } from '@/data/models';
import { t } from './theme';
import { takeMePhrase } from './travel';

export type DriverText = {
  phrase: { text: string; voice: string } | null;
  name: string;
  address: string;
  english: string;
  phone: string | null;
};

/** The Ask the way text for an entry: local name and address, with English under it. */
export function driverTextFor(e: Entry, language: string | null): DriverText {
  return {
    phrase: takeMePhrase(language),
    name: e.local_name || e.title,
    address: e.local_address || e.address_lookup?.google || e.address || '',
    english: [e.title, e.address_lookup?.google || e.address].filter(Boolean).join('\n'),
    phone: e.phone,
  };
}

export function DriverCard({ card, onClose }: { card: DriverText | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  if (!card) return null;
  const spoken = [card.phrase?.text, card.name, card.address].filter(Boolean).join(' ');
  const say = (rate: number) => {
    void Speech.stop();
    Speech.speak(spoken, { language: card.phrase?.voice, rate });
  };
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={[styles.page, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            void Speech.stop();
            onClose();
          }}
          style={styles.close}
          hitSlop={10}
        >
          <Text style={styles.closeText}>Done</Text>
        </Pressable>
        <ScrollView contentContainerStyle={styles.body}>
          {card.phrase ? <Text style={styles.phrase}>{card.phrase.text}</Text> : null}
          <Text style={styles.name} selectable>
            {card.name}
          </Text>
          {card.address ? (
            <Text style={styles.address} selectable>
              {card.address}
            </Text>
          ) : null}
          <Text style={styles.english}>{card.english}</Text>
          {card.phone ? <Text style={styles.english}>{card.phone}</Text> : null}
        </ScrollView>
        {card.phrase ? (
          <View style={styles.row}>
            <Pressable accessibilityRole="button" onPress={() => say(0.9)} style={styles.btn}>
              <Text style={styles.btnText}>▶︎ Say it</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => say(0.55)} style={[styles.btn, styles.btnQuiet]}>
              <Text style={[styles.btnText, styles.btnQuietText]}>Slower</Text>
            </Pressable>
          </View>
        ) : (
          <Text style={styles.note}>No spoken phrase for this language yet: show the screen.</Text>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFFFFF', paddingHorizontal: 20 },
  close: { alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center' },
  closeText: { fontSize: 17, color: '#0A6CD6', fontWeight: '600' },
  body: { gap: 14, paddingVertical: 12 },
  phrase: { fontSize: 26, color: '#333', fontWeight: '600' },
  name: { fontSize: 44, fontWeight: '800', color: '#000', lineHeight: 52 },
  address: { fontSize: 30, color: '#000', lineHeight: 38 },
  english: { fontSize: 17, color: '#555' },
  row: { flexDirection: 'row', gap: 12 },
  btn: {
    flex: 1,
    minHeight: 52,
    borderRadius: 26,
    backgroundColor: t.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { fontSize: 18, fontWeight: '700', color: t.onBlue },
  btnQuiet: { backgroundColor: '#E8EEF5' },
  btnQuietText: { color: '#0A3A66' },
  note: { fontSize: 15, color: '#555', textAlign: 'center' },
});
