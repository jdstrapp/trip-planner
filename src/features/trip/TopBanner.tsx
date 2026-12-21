// The trip's top banner (change P, Dec 12, 2026): back to all trips, the trip name (click to
// edit the trip), the shared filter (change M), Search, Add, and Preferences as the account
// icon at the top right. Budget joins it with V1.3.
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { AccountMenu } from '@/components/AccountMenu';
import { Icon } from '@/components/Icon';
import { IconButton } from '@/components/ui';
import type { Filters } from '@/domain/filters';
import { FilterBar } from '@/features/plan/FilterBar';
import { colors, font, space } from '@/theme/tokens';

export function TopBanner({
  name,
  onBack,
  onEditTrip,
  filters,
  onFilters,
  types,
  onSearch,
  onAdd,
  onShare,
  onBudget,
  onAlerts,
  alertCount = 0,
  published,
  compact,
}: {
  name: string;
  onBack: () => void;
  onEditTrip: () => void;
  filters: Filters;
  onFilters: (f: Filters) => void;
  types: string[];
  onSearch: () => void;
  onAdd: () => void;
  /** Share and export (Phase 6). */
  onShare: () => void;
  onBudget: () => void;
  /** Briefings and alerts (V3.3). */
  onAlerts: () => void;
  /** Current warnings: the bell turns teal. */
  alertCount?: number;
  /** The trip has a public page: the button turns teal. */
  published: boolean;
  /** Narrow screens: the filter wraps onto its own line. */
  compact?: boolean;
}) {
  return (
    <View style={styles.bar}>
      <IconButton label="All trips" icon="chevronLeft" onPress={onBack} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}. Edit the trip`}
        {...({ title: 'Edit the trip' } as object)}
        onPress={onEditTrip}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.name, hovered && { backgroundColor: colors.hover }]}
      >
        <Text accessibilityRole="header" style={styles.nameText} numberOfLines={1}>
          {name}
        </Text>
      </Pressable>
      <View style={compact ? styles.filtersWide : styles.filters}>
        <FilterBar value={filters} onChange={onFilters} types={types} />
      </View>
      <View style={{ flex: 1 }} />
      <View style={styles.right}>
        <IconButton
          label={alertCount ? `Briefings and alerts (${alertCount} current)` : 'Briefings and alerts'}
          icon="bell"
          tone={alertCount ? 'accent' : 'neutral'}
          onPress={onAlerts}
        />
        <IconButton label="Budget" icon="money" onPress={onBudget} />
        <IconButton label={published ? 'Share and export (published)' : 'Share and export'} icon="globe" tone={published ? 'accent' : 'neutral'} onPress={onShare} />
        <IconButton label={Platform.OS === 'web' ? 'Search (Ctrl K)' : 'Search'} icon="search" onPress={onSearch} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add an entry"
          onPress={onAdd}
          style={({ hovered, pressed }: { pressed: boolean; hovered?: boolean }) => [styles.add, (hovered || pressed) && { backgroundColor: colors.accentHover }]}
        >
          <Icon name="add" size={14} color="#ffffff" strokeWidth={2.2} />
          <Text style={styles.addText}>Add</Text>
        </Pressable>
        <AccountMenu light />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    backgroundColor: colors.card,
  },
  name: { borderRadius: 6, paddingHorizontal: 4, paddingVertical: 2, maxWidth: 260 },
  nameText: { fontFamily: font.family, fontSize: 15, fontWeight: '700', color: colors.ink },
  filters: { flexShrink: 1 },
  filtersWide: { order: 9, width: '100%' } as object,
  right: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  add: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 12, borderRadius: 6, backgroundColor: colors.accent },
  addText: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: '#ffffff' },
});
