// Status, Type and Alerts in one compact row: the shared filter in the top banner (change M).
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { STAGE_LABEL } from '@/domain/entryTypes';
import {
  ALERT_OPTIONS,
  defaultFilters,
  isFiltered,
  STAGE_OPTIONS,
  toggleStage,
  toggleType,
  type AlertFilter,
  type FilterView,
  type Filters,
} from '@/domain/filters';
import { colors, font, space } from '@/theme/tokens';

export function FilterBar({ view = 'shared', value, onChange, types }: { view?: FilterView; value: Filters; onChange: (f: Filters) => void; types: string[] }) {
  const allButArchived = value.stages.length === STAGE_OPTIONS.length - 1 && !value.stages.includes('archived');
  const stageSummary =
    value.stages.length === STAGE_OPTIONS.length
      ? 'All'
      : allButArchived
        ? 'all but Archived'
        : value.stages.length
          ? STAGE_OPTIONS.filter((s) => value.stages.includes(s)).map((s) => STAGE_LABEL[s]).join(', ')
          : 'None';
  const typeSummary = value.types === null ? 'All' : value.types.length === 1 ? value.types[0] : `${value.types.length} types`;
  const alertSummary = value.alert === 'all' ? 'All' : ALERT_OPTIONS.find((a) => a.value === value.alert)!.label;
  const filtered = isFiltered(value, view);
  return (
    <View style={styles.bar}>
      <MultiChip
        label="Status"
        summary={stageSummary}
        options={STAGE_OPTIONS.map((s) => ({ value: s, label: STAGE_LABEL[s], on: value.stages.includes(s), star: s === 'shortlisted' }))}
        onToggle={(s) => onChange(toggleStage(value, s as (typeof STAGE_OPTIONS)[number]))}
      />
      <MultiChip
        label="Type"
        summary={typeSummary}
        options={types.map((t) => ({ value: t, label: t, on: value.types === null || value.types.includes(t) }))}
        onToggle={(t) => onChange(toggleType(value, t, types))}
        allNone={{ all: () => onChange({ ...value, types: null }), none: () => onChange({ ...value, types: [] }) }}
      />
      <MultiChip
        label="Alerts"
        summary={alertSummary}
        single
        options={ALERT_OPTIONS.map((a) => ({ value: a.value, label: a.label, on: value.alert === a.value }))}
        onToggle={(a) => onChange({ ...value, alert: a as AlertFilter })}
      />
      {filtered ? (
        <View style={styles.filtered}>
          <Pressable accessibilityRole="button" accessibilityLabel="Reset filters" onPress={() => onChange(defaultFilters(view))} style={styles.reset} hitSlop={8}>
            <Text style={styles.resetText}>Reset</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function MultiChip({
  label,
  summary,
  options,
  onToggle,
  allNone,
  single,
}: {
  label: string;
  summary: string;
  /** star: the teal star beside Shortlisted (a starred entry is Shortlisted, change B). */
  options: { value: string; label: string; on: boolean; star?: boolean }[];
  onToggle: (v: string) => void;
  allNone?: { all: () => void; none: () => void };
  /** One choice only: picking it closes the list. */
  single?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${summary}`}
        accessibilityHint="Opens a list of choices"
        onPress={() => setOpen(true)}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.chip, hovered && { backgroundColor: colors.hover }]}
      >
        <Text style={styles.chipLabel}>{label}:</Text>
        <Text style={styles.chipText} numberOfLines={1}>
          {summary}
        </Text>
        <Text style={styles.caret}>▾</Text>
      </Pressable>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityLabel="Close list" style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.menu} onPress={() => undefined}>
            <View style={styles.menuHead}>
              <Text style={styles.menuTitle}>{label}</Text>
              {allNone ? (
                <View style={{ flexDirection: 'row', gap: space.sm }}>
                  <Pressable accessibilityRole="button" onPress={allNone.all} hitSlop={6}>
                    <Text style={styles.resetText}>All</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={allNone.none} hitSlop={6}>
                    <Text style={styles.resetText}>None</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
            <ScrollView style={{ maxHeight: 420 }}>
              {options.map((o) => (
                <Pressable
                  key={o.value}
                  accessibilityRole={single ? 'radio' : 'checkbox'}
                  accessibilityState={{ checked: o.on }}
                  onPress={() => {
                    onToggle(o.value);
                    if (single) setOpen(false);
                  }}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.item, hovered && { backgroundColor: colors.sel }]}
                >
                  <View style={[styles.box, single && styles.round, o.on && styles.boxOn]}>{o.on ? <Text style={styles.tick}>✓</Text> : null}</View>
                  <Text style={styles.itemText}>{o.label}</Text>
                  {o.star ? <Icon name="star" size={14} color={colors.accent} fill={colors.accent} /> : null}
                </Pressable>
              ))}
            </ScrollView>
            <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={styles.done}>
              <Text style={styles.resetText}>Done</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 26, maxWidth: 240, paddingHorizontal: 8, borderRadius: 6, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  chipLabel: { fontFamily: font.family, fontSize: 12.5, color: colors.ink },
  chipText: { fontFamily: font.family, fontSize: 12.5, color: colors.ink, flexShrink: 1 },
  caret: { fontSize: 10, color: colors.mute },
  filtered: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  reset: { minHeight: 32, justifyContent: 'center' },
  resetText: { fontFamily: font.family, fontSize: 14, color: colors.accent, fontWeight: '600' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.15)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  menu: { width: '100%', maxWidth: 340, backgroundColor: colors.card, borderRadius: 10, borderWidth: 1, borderColor: colors.line, paddingVertical: space.sm },
  menuHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.md, paddingBottom: space.xs },
  menuTitle: { fontFamily: font.family, fontSize: 12, fontWeight: '700', color: colors.mute, textTransform: 'uppercase' },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.md },
  box: { width: 20, height: 20, borderRadius: 4, borderWidth: 1.5, borderColor: colors.mute, alignItems: 'center', justifyContent: 'center' },
  round: { borderRadius: 10 },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tick: { color: '#fff', fontSize: 13, fontWeight: '700' },
  itemText: { fontFamily: font.family, fontSize: 15, color: colors.ink },
  done: { alignSelf: 'flex-end', minHeight: 40, justifyContent: 'center', paddingHorizontal: space.md },
});
