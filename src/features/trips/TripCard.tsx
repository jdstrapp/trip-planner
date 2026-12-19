import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Badge, Button } from '@/components/ui';
import type { TripWithPlaces } from '@/data/models';
import { lengthAndCountdown, timingLabel, tripStatus } from '@/domain/trips';
import { colors, font, space } from '@/theme/tokens';
import { TripPhoto } from './TripPhoto';

export function TripCard({
  trip,
  today,
  lastOpened,
  onOpen,
  onEdit,
}: {
  trip: TripWithPlaces;
  today: string;
  lastOpened: boolean;
  onOpen: () => void;
  onEdit: () => void;
}) {
  const status = tripStatus(trip.summary ?? undefined);
  const timing = lengthAndCountdown(trip, today);
  const places = trip.places.map((p) => p.name);
  return (
    <View style={styles.card}>
      <TripPhoto trip={trip} creditColor={colors.mute} />
      <View style={styles.head}>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Open ${trip.name}`}
          onPress={onOpen}
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.titleBox, hovered && { opacity: 0.8 }]}
        >
          <Text style={styles.title}>{trip.name}</Text>
        </Pressable>
        <Badge label={status.text} tone={status.tone === 'warn' ? 'amber' : 'green'} />
      </View>
      {places.length ? (
        <Text style={styles.places} numberOfLines={2}>
          {places.join(' · ')}
        </Text>
      ) : null}
      <Text style={styles.meta}>
        {timingLabel(trip)}
        {timing ? ` · ${timing}` : ''}
      </Text>
      <View style={styles.foot}>
        {lastOpened ? <Text style={styles.last}>Last opened</Text> : <View />}
        <Button label="Edit trip" variant="link" compact onPress={onEdit} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexGrow: 1,
    flexBasis: 300,
    maxWidth: 460,
    gap: space.sm,
    padding: space.lg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm },
  titleBox: { flexShrink: 1, minHeight: 44, justifyContent: 'center' },
  title: { fontFamily: font.family, fontSize: 18, fontWeight: '700', color: colors.accent },
  places: { fontFamily: font.family, fontSize: 14, color: colors.ink },
  meta: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  foot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  last: { fontFamily: font.family, fontSize: 12, color: colors.mute },
});
