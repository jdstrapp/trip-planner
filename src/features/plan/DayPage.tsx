// Day page: the Plan view for one day (02-information-architecture §4, 05-feature-specification §5).
// The day map and route arrive with maps (Phase 5).
import { useCallback, useMemo, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Entry, PlaceGuide, TripDay } from '@/data/models';
import { dayIssues, overlapsFor, overlapsOn, quickFixes, stayRole, isPlanned, plannedOnDay } from '@/domain/alerts';
import type { LegMode, PlaceMode } from '@/domain/route';
import { DayRoute } from '@/features/maps/DayRoute';
import { formatDate } from '@/domain/dates';
import { formatTime, utcToLocal } from '@/domain/time';
import { dayLabel, routeTime } from './dayLabel';
import { CollapsibleGroups, DayNav, IssueLine, LinkButton, planStyles, SectionHead, type PlanProps } from './shared';
import { colors, font, space } from '@/theme/tokens';



export function DayPage(
  p: PlanProps & {
    day: TripDay;
    quickAdd: ReactNode;
    guide?: PlaceGuide;
    onLegMode: (entry: Entry, mode: LegMode | null) => void;
    onPlaceMode: ((mode: PlaceMode) => void) | null;
  },
) {
  const { day, days, places, entries, format } = p;
  const fmt = (t: string) => formatTime(t, format);
  const idx = days.findIndex((d) => d.id === day.id);
  const place = places.find((x) => x.id === day.place_id);
  const placeDays = place ? days.filter((d) => d.place_id === place.id) : [];
  const issues = dayIssues(day, days, places, entries);
  const overlaps = overlapsOn(day.date, entries);

  const planned = plannedOnDay(day, entries)
    .map((e) => ({ e, ...dayLabel(e, day.date, fmt) }))
    .sort((a, b) => a.sort - b.sort || a.e.title.localeCompare(b.e.title));
  const labels = new Map(planned.map((x) => [x.e.id, x.label]));
  const plannedEntries = useMemo(() => planned.map((x) => x.e), [planned]);
  const timeOf = useCallback((e: Entry) => routeTime(e, day.date), [day.date]);
  const ideas = entries.filter((e) => e.day_id === day.id && !e.archived_at && !isPlanned(e));
  const checkInOrOut = planned.some((x) => x.e.stay && stayRole(x.e, day.date) !== 'tonight');
  const nightStay = planned.find((x) => x.e.stay && stayRole(x.e, day.date) === 'tonight');

  return (
    <View style={{ gap: space.lg }}>
      <View style={planStyles.headRow}>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text accessibilityRole="header" style={planStyles.title}>
            {formatDate(day.date, { weekday: true, year: true })}
          </Text>
          <View style={styles.inline}>
            {place ? (
              <>
                <Text style={planStyles.sub}>
                  Day {placeDays.findIndex((d) => d.id === day.id) + 1} of {placeDays.length} in
                </Text>
                <LinkButton label={place.name} onPress={() => p.onScope({ kind: 'place', id: place.id })} />
                <Text style={planStyles.sub}>·</Text>
              </>
            ) : null}
            <Text style={planStyles.sub}>
              trip day {idx + 1} of {days.length}
            </Text>
          </View>
        </View>
        <DayNav days={days} day={day} onScope={p.onScope} />
      </View>

      {issues.length ? (
        <View style={{ gap: space.xs }}>
          {issues.map((x) => {
            const o = x.kind === 'overlap' ? overlaps.find((ov) => ov.a.id === x.a.id && ov.b.id === x.b.id) : undefined;
            return (
              <IssueLine
                key={x.text}
                issue={x}
                fixes={o ? quickFixes(o, days, fmt, (d) => formatDate(d, { weekday: true })) : undefined}
                onFix={p.onFix}
                onOpen={p.onSelect}
                onAdd={p.onAdd}
              />
            );
          })}
        </View>
      ) : null}

      <DayRoute
        day={day}
        entries={entries}
        dayEntries={plannedEntries}
        timeOf={timeOf}
        guide={p.guide}
        placeName={place?.name ?? null}
        selectedId={p.selectedId}
        onSelect={p.onSelect}
        onLegMode={p.onLegMode}
        onPlaceMode={p.onPlaceMode}
        open={!p.closed['map:day']}
        onToggle={() => p.onToggle('map:day', !p.closed['map:day'])}
      />

      <View style={{ gap: space.sm }}>
        <SectionHead title="Planned" count={planned.length} />
        {planned.length ? (
          <CollapsibleGroups
            entries={planned.map((x) => x.e)}
            keyPrefix={checkInOrOut ? 'day:io:' : 'day:'}
            // Stay opens on check-in and check-out days; on other nights it shows "Tonight: name".
            defaultClosed={(heading) => heading === 'Stay' && !checkInOrOut}
            closed={p.closed}
            onToggle={p.onToggle}
            selectedId={p.selectedId}
            onSelect={p.onSelect}
            format={format}
            hideIdeaBadge={false}
            rowExtras={(e) => {
              const o = overlapsFor(e, entries);
              return { whenLabel: labels.get(e.id), warn: o.length ? `Overlaps ${o.map((x) => x.title).join(', ')}` : undefined };
            }}
            closedSummary={(heading, list) =>
              heading === 'Stay' && nightStay ? `Tonight: ${nightStay.e.title}` : list.map((e) => `${e.title} · ${labels.get(e.id)}`).join(', ')
            }
          />
        ) : (
          <Text style={planStyles.quiet}>Nothing planned on this day yet.</Text>
        )}
      </View>

      {ideas.length ? (
        <View style={{ gap: space.sm }}>
          <SectionHead title="Ideas for this day" count={ideas.length} />
          <CollapsibleGroups
            entries={ideas}
            keyPrefix="dayideas:"
            closed={p.closed}
            onToggle={p.onToggle}
            selectedId={p.selectedId}
            onSelect={p.onSelect}
            format={format}
            rowExtras={(e) => ({ whenLabel: e.start_at && e.start_time_zone ? fmt(utcToLocal(e.start_at, e.start_time_zone).time) : '' })}
          />
        </View>
      ) : null}

      <View style={styles.addBox}>{p.quickAdd}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 2 },
  addBox: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space.md },
  note: { fontFamily: font.family, fontSize: 13, color: colors.mute },
});
