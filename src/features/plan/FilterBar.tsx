// Stage, Type and Alerts filters in one compact row (02-information-architecture §6).
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { MenuChip } from '@/components/ui';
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

export function FilterBar({ view, value, onChange, types }: { view: FilterView; value: Filters; onChange: (f: Filters) => void; types: string[] }) {
  const stageSummary =
    value.stages.length === STAGE_OPTIONS.length ? 'All stages' : value.stages.length ? STAGE_OPTIONS.filter((s) => value.stages.includes(s)).map((s) => STAGE_LABEL[s]).join(', ') : 'No stages';
  const typeSummary = value.types === null ? 'All types' : value.types.length === 1 ? value.types[0] : `${value.types.length} types`;
  const filtered = isFiltered(value, view);
  return (
    <View style={styles.bar}>
      <MultiChip
        label="Stage"
        summary={stageSummary}
        options={STAGE_OPTIONS.map((s) => ({ value: s, label: STAGE_LABEL[s], on: value.stages.includes(s) }))}
        onToggle={(s) => onChange(toggleStage(value, s as (typeof STAGE_OPTIONS)[number]))}
      />
      <MultiChip
        label="Type"
        summary={typeSummary}
        options={types.map((t) => ({ value: t, label: t, on: value.types === null || value.types.includes(t) }))}
        onToggle={(t) => onChange(toggleType(value, t, types))}
        allNone={{ all: () => onChange({ ...value, types: null }), none: () => onChange({ ...value, types: [] }) }}
      />
      <MenuChip<AlertFilter> label="Alerts" value={value.alert} options={ALERT_OPTIONS} onChange={(a) => onChange({ ...value, alert: a })} />
      {filtered ? (
        <View style={styles.filtered}>
          <Text style={styles.filteredText}>Filtered</Text>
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
}: {
  label: string;
  summary: string;
  options: { value: string; label: string; on: boolean }[];
  onToggle: (v: string) => void;
  allNone?: { all: () => void; none: () => void };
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
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: o.on }}
                  onPress={() => onToggle(o.value)}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.item, hovered && { backgroundColor: colors.sel }]}
                >
                  <View style={[styles.box, o.on && styles.boxOn]}>{o.on ? <Text style={styles.tick}>✓</Text> : null}</View>
                  <Text style={styles.itemText}>{o.label}</Text>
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
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, maxWidth: 280, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  chipLabel: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  chipText: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.ink, flexShrink: 1 },
  caret: { fontSize: 10, color: colors.mute },
  filtered: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  filteredText: { fontFamily: font.family, fontSize: 13, color: colors.amber, fontWeight: '600' },
  reset: { minHeight: 32, justifyContent: 'center' },
  resetText: { fontFamily: font.family, fontSize: 14, color: colors.accent, fontWeight: '600' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.15)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  menu: { width: '100%', maxWidth: 340, backgroundColor: colors.card, borderRadius: 10, borderWidth: 1, borderColor: colors.line, paddingVertical: space.sm },
  menuHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.md, paddingBottom: space.xs },
  menuTitle: { fontFamily: font.family, fontSize: 12, fontWeight: '700', color: colors.mute, textTransform: 'uppercase' },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.md },
  box: { width: 20, height: 20, borderRadius: 4, borderWidth: 1.5, borderColor: colors.mute, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tick: { color: '#fff', fontSize: 13, fontWeight: '700' },
  itemText: { fontFamily: font.family, fontSize: 15, color: colors.ink },
  done: { alignSelf: 'flex-end', minHeight: 40, justifyContent: 'center', paddingHorizontal: space.md },
});
