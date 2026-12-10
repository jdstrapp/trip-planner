import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AiDot, Badge } from '@/components/ui';
import type { Entry } from '@/data/models';
import { groupEntries } from '@/domain/entryTypes';
import { needsCheck } from '@/domain/review';
import type { TimeFormat } from '@/domain/time';
import { colors, font, space } from '@/theme/tokens';
import { bookingBadge, displayStage, stageLabel, whenText } from './present';

export function EntryRow({
  entry,
  selected,
  onPress,
  format,
  dayDate,
  hideIdeaBadge,
  whenLabel,
  warn,
}: {
  entry: Entry;
  selected: boolean;
  onPress: () => void;
  format: TimeFormat;
  dayDate?: string;
  hideIdeaBadge?: boolean;
  /** Replaces the usual date/time text, e.g. "Check-in 15:00" on a day page. */
  whenLabel?: string;
  /** Red line under the row, e.g. "Overlaps Lunch". */
  warn?: string;
}) {
  const booking = bookingBadge(entry);
  const stage = displayStage(entry);
  const when = whenLabel ?? whenText(entry, format, dayDate);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${entry.title}, ${entry.type}, ${stageLabel(entry)}${booking ? `, ${booking.label}` : ''}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.row, hovered && styles.rowHover, selected && styles.rowOn]}
    >
      <View style={styles.main}>
        <View style={styles.titleLine}>
          {needsCheck(entry.ai_fields) ? <AiDot /> : null}
          <Text style={[styles.title, stage === 'archived' && styles.archived]} numberOfLines={1}>
            {entry.title}
          </Text>
        </View>
        <Text style={styles.sub} numberOfLines={1}>
          {[entry.type, when].filter(Boolean).join(' · ')}
        </Text>
        {warn ? <Text style={styles.warn}>{warn}</Text> : null}
      </View>
      <View style={styles.badges}>
        {stage === 'idea' && hideIdeaBadge ? null : (
          <Badge label={stageLabel(entry)} tone={stage === 'planned' || stage === 'done' ? 'accent' : 'neutral'} />
        )}
        {booking && stage !== 'archived' ? <Badge label={booking.label} tone={booking.tone} /> : null}
      </View>
    </Pressable>
  );
}

export function GroupedEntryList({
  entries,
  selectedId,
  onSelect,
  format,
  dayDates,
}: {
  entries: Entry[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  format: TimeFormat;
  dayDates: Map<string, string>;
}) {
  const groups = groupEntries(entries);
  return (
    <View style={{ gap: space.lg }}>
      {groups.map((g) => {
        const ideaOnly = g.entries.every((e) => e.stage === 'idea' && !e.archived_at);
        return (
          <View key={g.heading} style={{ gap: space.xs }}>
            <Text accessibilityRole="header" style={styles.groupHead}>
              {g.heading} <Text style={styles.count}>{g.entries.length}</Text>
            </Text>
            <View style={styles.group}>
              {g.entries.map((e) => (
                <EntryRow
                  key={e.id}
                  entry={e}
                  selected={e.id === selectedId}
                  onPress={() => onSelect(e.id)}
                  format={format}
                  dayDate={e.day_id ? dayDates.get(e.day_id) : undefined}
                  hideIdeaBadge={ideaOnly}
                />
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 52,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    backgroundColor: colors.card,
  },
  rowHover: { backgroundColor: colors.hover },
  rowOn: { backgroundColor: colors.accentTint },
  main: { flex: 1, minWidth: 0, gap: 2 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontFamily: font.family, fontSize: 15, fontWeight: '600', color: colors.ink, flexShrink: 1 },
  archived: { color: colors.mute, textDecorationLine: 'line-through' },
  sub: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  warn: { fontFamily: font.family, fontSize: 12, fontWeight: '600', color: colors.red },
  badges: { flexDirection: 'row', gap: 6, flexShrink: 0 },
  groupHead: { fontFamily: font.family, fontSize: 13, fontWeight: '700', color: colors.ink },
  count: { color: colors.mute, fontWeight: '400' },
  group: { borderWidth: 1, borderColor: colors.line, borderRadius: 8, overflow: 'hidden', borderBottomWidth: 0 },
});
