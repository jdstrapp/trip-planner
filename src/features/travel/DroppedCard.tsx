// A dropped pin's card (redesigned with change request 87): where it is in words, how far, then
// Directions as the main button and four equal tiles with icons, like the directions box.
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Tap } from './Tap';
import { t } from './theme';

export type DroppedCardProps = {
  /** The street or landmark at the pin; null while it is looked up, or when there is none. */
  title: string | null;
  /** The town, or the coordinates when the place is not known. */
  sub: string;
  /** "1.2 km", or '' without a location. */
  distance: string;
  /** The usual way there: "12 min walk", with its icon. */
  trip: { icon: SFSymbol; text: string } | null;
  copied: boolean;
  saving: boolean;
  onDirections: () => void;
  onSave: () => void;
  onAsk: () => void;
  onJournal: () => void;
  onCopy: () => void;
  onClose: () => void;
};

export function DroppedCard({ title, sub, distance, trip, copied, saving, onDirections, onSave, onAsk, onJournal, onCopy, onClose }: DroppedCardProps) {
  const tiles: { icon: SFSymbol; label: string; spoken: string; run: () => void; off?: boolean }[] = [
    { icon: 'lightbulb', label: saving ? 'Saving…' : 'Save idea', spoken: 'Save as an idea', run: onSave, off: saving },
    { icon: 'sparkle.magnifyingglass', label: "What's here?", spoken: "What's here? Ask Claude", run: onAsk },
    { icon: 'book.closed', label: 'Journal', spoken: 'Add to the journal', run: onJournal },
    { icon: copied ? 'checkmark' : 'doc.on.doc', label: copied ? 'Copied' : 'Copy', spoken: copied ? 'Copied' : 'Copy the coordinates', run: onCopy },
  ];
  return (
    <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.body}>
      <View style={styles.head}>
        <View style={styles.badge}>
          <SymbolView name="mappin" size={22} tintColor={t.onBlue} />
        </View>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.title} numberOfLines={2}>
            {title ?? 'Dropped pin'}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {sub}
          </Text>
        </View>
        <Tap accessibilityRole="button" accessibilityLabel="Remove the pin and go back to the list" onPress={onClose} hitSlop={6} style={styles.close}>
          <SymbolView name="xmark.circle.fill" size={28} tintColor={t.mute} />
        </Tap>
      </View>

      <Tap accessibilityRole="button" accessibilityLabel={['Directions', distance, trip?.text].filter(Boolean).join(', ')} onPress={onDirections} style={styles.go}>
        <SymbolView name="arrow.triangle.turn.up.right.diamond.fill" size={24} tintColor={t.onBlue} />
        <Text style={styles.goText}>Directions</Text>
        {trip ? (
          <View style={styles.trip}>
            <SymbolView name={trip.icon} size={16} tintColor={t.onBlue} />
            <Text style={styles.tripText}>{[trip.text, distance].filter(Boolean).join(' · ')}</Text>
          </View>
        ) : distance ? (
          <Text style={styles.tripText}>{distance}</Text>
        ) : null}
      </Tap>

      <View style={styles.tiles}>
        {tiles.map((x) => (
          <Tap key={x.spoken} accessibilityRole="button" accessibilityLabel={x.spoken} disabled={x.off} onPress={x.run} style={[styles.tile, x.off && { opacity: 0.5 }]}>
            <SymbolView name={x.icon} size={24} tintColor={t.blue} />
            <Text style={styles.tileText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.4}>
              {x.label}
            </Text>
          </Tap>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { gap: 14, paddingTop: 8, paddingBottom: 24 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: { width: 44, height: 44, borderRadius: 22, backgroundColor: t.blue, alignItems: 'center', justifyContent: 'center' },
  title: { color: t.ink, fontSize: 20, fontWeight: '800', lineHeight: 25 },
  sub: { color: t.sub, fontSize: 14, marginTop: 1 },
  close: { width: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  go: { minHeight: 54, borderRadius: 16, backgroundColor: t.blue, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  goText: { flex: 1, color: t.onBlue, fontSize: 17, fontWeight: '700' },
  trip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tripText: { color: t.onBlue, fontSize: 14, fontWeight: '600' },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, minHeight: 76, borderRadius: 16, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 2, paddingVertical: 10 },
  tileText: { color: t.ink, fontSize: 12, fontWeight: '600' },
});
