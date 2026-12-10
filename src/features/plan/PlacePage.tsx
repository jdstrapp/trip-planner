// Place page: Plan and Guide tabs (02-information-architecture §4).
// The place map arrives with maps (Phase 5).
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Segmented } from '@/components/ui';
import type { Place, PlaceGuide } from '@/data/models';
import { isLive, isPlanned } from '@/domain/alerts';
import { formatDateRange } from '@/domain/dates';
import { entriesAtPlace } from '@/domain/places';
import { entrySortKey } from '@/features/entries/present';
import { colors, space } from '@/theme/tokens';
import { GuideView } from './GuideView';
import { PlaceMap } from '@/features/maps/AreaMaps';
import { CollapsibleGroups, planStyles, SectionHead, type PlanProps } from './shared';

export type PlaceTab = 'plan' | 'guide';

export function PlacePage(
  p: PlanProps & {
    place: Place;
    tab: PlaceTab;
    onTab: (t: PlaceTab) => void;
    guide: PlaceGuide | undefined;
    guidePending: boolean;
    quickAdd: ReactNode;
  },
) {
  const { place, days, entries, places } = p;
  const here = entriesAtPlace(place, days, entries);
  const dayDates = new Map(days.map((d) => [d.id, d.date]));
  const sort = (list: typeof here) =>
    [...list].sort((a, b) => entrySortKey(a, a.day_id ? dayDates.get(a.day_id) : undefined).localeCompare(entrySortKey(b, b.day_id ? dayDates.get(b.day_id) : undefined)));
  const planned = sort(here.filter(isPlanned));
  const ideas = sort(here.filter((e) => isLive(e) && !isPlanned(e)));

  return (
    <View style={{ gap: space.lg }}>
      <View style={planStyles.headRow}>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text accessibilityRole="header" style={planStyles.title}>
            {place.name}
          </Text>
          <Text style={planStyles.sub}>
            {formatDateRange(place.first_day, place.last_day)} · {place.night_count} {place.night_count === 1 ? 'night' : 'nights'}
            {place.country ? ` · ${place.country}` : ''}
          </Text>
        </View>
        <Segmented
          label="Place page"
          value={p.tab}
          options={[
            { value: 'plan', label: 'Plan' },
            { value: 'guide', label: 'Guide' },
          ]}
          onChange={p.onTab}
        />
      </View>

      {p.tab === 'guide' ? (
        <GuideView trip={p.trip} place={place} places={places} guide={p.guide} pending={p.guidePending} />
      ) : (
        <>
          <PlaceMap
            place={place}
            here={here}
            entries={entries}
            selectedId={p.selectedId}
            onSelect={p.onSelect}
            open={!p.closed['map:place']}
            onToggle={() => p.onToggle('map:place', !p.closed['map:place'])}
            onFindPins={p.onFindPins ? () => p.onFindPins!(place.id) : undefined}
            findingPins={p.findingPins}
          />
          <View style={{ gap: space.sm }}>
            <SectionHead title="Planned" count={planned.length} />
            {planned.length ? (
              <CollapsibleGroups
                entries={planned}
                keyPrefix={`place:${place.id}:planned:`}
                closed={p.closed}
                onToggle={p.onToggle}
                selectedId={p.selectedId}
                onSelect={p.onSelect}
                format={p.format}
                dayDates={dayDates}
                hideIdeaBadge={false}
              />
            ) : (
              <Text style={planStyles.quiet}>Nothing planned here yet.</Text>
            )}
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHead title="Ideas" count={ideas.length} />
            {ideas.length ? (
              <CollapsibleGroups
                entries={ideas}
                keyPrefix={`place:${place.id}:ideas:`}
                // Long idea lists start as headings and counts only.
                defaultClosed={ideas.length > 8}
                closed={p.closed}
                onToggle={p.onToggle}
                selectedId={p.selectedId}
                onSelect={p.onSelect}
                format={p.format}
                dayDates={dayDates}
              />
            ) : (
              <Text style={planStyles.quiet}>No ideas yet. Add one below: a name, a link, or “Dinner at 7pm”.</Text>
            )}
          </View>

          <View style={styles.addBox}>{p.quickAdd}</View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  addBox: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space.md },
});
