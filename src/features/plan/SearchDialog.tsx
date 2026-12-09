// Search entries, places and days (05-feature-specification Â§9).
// Ctrl/Cmd-K opens (handled by the trip screen); Enter opens the first result; Escape clears, then closes.
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { Entry, Place, TripDay } from '@/data/models';
import { searchTrip, type SearchResult } from '@/domain/search';
import { colors, font, space } from '@/theme/tokens';

const KIND_LABEL = { place: 'Place', day: 'Day', entry: 'Entry' } as const;

export function SearchDialog({
  visible,
  onClose,
  onOpen,
  data,
}: {
  visible: boolean;
  onClose: () => void;
  onOpen: (r: SearchResult) => void;
  data: { entries: Entry[]; places: Place[]; days: TripDay[] };
}) {
  const [q, setQ] = useState('');
  const results = useMemo(() => searchTrip(q, data), [q, data]);

  const close = () => {
    setQ('');
    onClose();
  };
  const open = (r: SearchResult) => {
    onOpen(r);
    close();
  };

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={close}>
      <Pressable accessibilityLabel="Close search" style={styles.backdrop} onPress={close}>
        <Pressable style={styles.box} onPress={() => undefined} accessibilityRole="search">
          <TextInput
            autoFocus
            value={q}
            onChangeText={setQ}
            placeholder="Search entries, places and days"
            placeholderTextColor={colors.mute}
            accessibilityLabel="Search this trip"
            style={styles.input}
            returnKeyType="go"
            onSubmitEditing={() => results[0] && open(results[0])}
            onKeyPress={(e) => {
              if (e.nativeEvent.key === 'Escape') {
                if (q) setQ('');
                else close();
              }
            }}
          />
          <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
            {q.trim() && !results.length ? <Text style={styles.none}>Nothing found for â€œ{q.trim()}â€.</Text> : null}
            {results.map((r, i) => (
              <Pressable
                key={`${r.kind}-${r.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${KIND_LABEL[r.kind]}: ${r.label}, ${r.sub}`}
                onPress={() => open(r)}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.item, (hovered || i === 0) && { backgroundColor: colors.sel }]}
              >
                <Text style={styles.kind}>{KIND_LABEL[r.kind]}</Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.label} numberOfLines={1}>
                    {r.label}
                  </Text>
                  <Text style={styles.sub} numberOfLines={1}>
                    {r.sub}
                  </Text>
                </View>
                {i === 0 ? <Text style={styles.enter}>Enter</Text> : null}
              </Pressable>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', paddingTop: 80, paddingHorizontal: space.md },
  box: { width: '100%', maxWidth: 560, backgroundColor: colors.card, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.line },
  input: { minHeight: 52, paddingHorizontal: space.lg, fontFamily: font.family, fontSize: 17, color: colors.ink, borderBottomWidth: 1, borderBottomColor: colors.line },
  none: { fontFamily: font.family, fontSize: 14, color: colors.mute, padding: space.lg },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, paddingHorizontal: space.lg },
  kind: { width: 44, fontFamily: font.family, fontSize: 11, fontWeight: '700', color: colors.mute, textTransform: 'uppercase' },
  label: { fontFamily: font.family, fontSize: 15, fontWeight: '600', color: colors.ink },
  sub: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  enter: { fontFamily: font.mono, fontSize: 11, color: colors.mute },
});
