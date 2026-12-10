// List: entries in the current scope, grouped consistently, with filters (02-information-architecture §4, §6).
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Place, TripDay } from '@/data/models';
import { overlapsFor } from '@/domain/alerts';
import { formatDate } from '@/domain/dates';
import { applyFilters, typeOptions, type Filters } from '@/domain/filters';
import { entriesAtPlace, entriesOnDay } from '@/domain/places';
import { entrySortKey } from '@/features/entries/present';
import { colors, font, space } from '@/theme/tokens';
import { FilterBar } from './FilterBar';
import { CollapsibleGroups, DayNav, planStyles, ScopeChip, type PlanProps } from './shared';

export function ListView(
  p: PlanProps & { place?: Place; day?: TripDay; filters: Filters; onFilters: (f: Filters) => void; quickAdd: ReactNode },
) {
  const { entries, days, place, day } = p;
  const dayDates = new Map(days.map((d) => [d.id, d.date]));
  const inScope = day ? entriesOnDay(day, entries) : place ? entriesAtPlace(place, days, entries) : entries;
  const shown = applyFilters(inScope, p.filters).sort((a, b) =>
    entrySortKey(a, a.day_id ? dayDates.get(a.day_id) : undefined).localeCompare(entrySortKey(b, b.day_id ? dayDates.get(b.day_id) : undefined)),
  );
  const scopeLabel = day ? formatDate(day.date, { weekday: true }) : place?.name;

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        <View style={styles.headLine}>
          <Text accessibilityRole="header" style={styles.title}>
            {p.trip.name}
          </Text>
          {/* Lists show a scope chip because the heading does not name the place or day. */}
          {scopeLabel ? <ScopeChip label={scopeLabel} onClear={() => p.onScope({ kind: 'trip' })} /> : null}
          {day ? (
            <>
              <View style={{ flex: 1 }} />
              <DayNav days={days} day={day} onScope={p.onScope} />
            </>
          ) : null}
        </View>
        <FilterBar view="list" value={p.filters} onChange={p.onFilters} types={typeOptions(entries)} />
      </View>

      <Text style={planStyles.sub}>
        {shown.length} of {inScope.length} {inScope.length === 1 ? 'entry' : 'entries'}
      </Text>

      {shown.length ? (
        <CollapsibleGroups
          entries={shown}
          keyPrefix="list:"
          closed={p.closed}
          onToggle={p.onToggle}
          selectedId={p.selectedId}
          onSelect={p.onSelect}
          format={p.format}
          dayDates={dayDates}
          rowExtras={(e) => {
            const o = overlapsFor(e, entries);
            return { warn: o.length ? `Overlaps ${o.map((x) => x.title).join(', ')}` : undefined };
          }}
        />
      ) : (
        <View style={styles.empty}>
          <Text style={planStyles.quiet}>
            {entries.length
              ? inScope.length
                ? 'No entries match these filters.'
                : 'Nothing here yet. Use the box below to add something.'
              : 'No entries yet. Start with where you will stay: choose + Add, pick Stay, and enter the town and dates. Places and days build themselves from your stays.'}
          </Text>
        </View>
      )}

      <View style={styles.addBox}>{p.quickAdd}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  headLine: { flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' },
  title: { fontFamily: font.family, fontSize: 22, fontWeight: '700', color: colors.ink },
  empty: { padding: space.xl, borderRadius: 10, borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
  addBox: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space.md },
});
