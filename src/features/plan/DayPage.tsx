// Day page: the Plan view for one day (02-information-architecture §4, 05-feature-specification §5).
// The day map and route arrive with maps (Phase 5).
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { IconButton } from '@/components/ui';
import type { Entry, TripDay } from '@/data/models';
import { dayIssues, localSpan, overlapsFor, overlapsOn, quickFixes, rangeOnStartDay, stayRole, isPlanned, plannedOnDay } from '@/domain/alerts';
import { stayTime } from '@/domain/calendar';
import { formatDate } from '@/domain/dates';
import { formatTime, utcToLocal } from '@/domain/time';
import { CollapsibleGroups, IssueLine, LinkButton, planStyles, SectionHead, type PlanProps } from './shared';
import { colors, font, space } from '@/theme/tokens';


/** Time label for a row on this day, plus a sort key in minutes. */
export function dayLabel(e: Entry, date: string, fmt: (t: string) => string): { label: string; sort: number } {
  const role = stayRole(e, date);
  if (role === 'check_in' || role === 'check_out') {
    // Planned arrival/departure (the itinerary); the hotel's policy time stands in until set.
    const t = stayTime(e, role === 'check_in' ? 'arrive' : 'leave')!;
    const word = role === 'check_in' ? 'Arrive' : 'Leave';
    return { label: `${word} ${fmt(minutes(t.min))}${t.set ? '' : ' (not set)'}`, sort: t.min };
  }
  if (role === 'tonight') return { label: 'Tonight', sort: 1440 };
  const span = localSpan(e);
  if (!span) return { label: 'No time', sort: 1439 };
  const isTransport = !!e.transport;
  if (span.startDate === date) {
    const r = rangeOnStartDay(span);
    const end = span.endDate === date && span.endMin !== null ? `–${fmt(minutes(span.endMin))}` : '';
    return { label: `${isTransport ? 'Departs ' : ''}${fmt(minutes(r.s))}${isTransport ? '' : end}`, sort: r.s };
  }
  if (span.endDate === date && span.endMin !== null) return { label: `${isTransport ? 'Arrives' : 'Ends'} ${fmt(minutes(span.endMin))}`, sort: span.endMin };
  return { label: 'All day', sort: -1 };
}

const minutes = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function DayPage(p: PlanProps & { day: TripDay; quickAdd: ReactNode }) {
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
  const ideas = entries.filter((e) => e.day_id === day.id && !e.archived_at && !isPlanned(e));
  const checkInOrOut = planned.some((x) => x.e.stay && stayRole(x.e, day.date) !== 'tonight');
  const prev = days[idx - 1];
  const next = days[idx + 1];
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
        <View style={styles.inline}>
          <IconButton label="Previous day" glyph="‹" onPress={() => prev && p.onScope({ kind: 'day', id: prev.id })} />
          <IconButton label="Next day" glyph="›" onPress={() => next && p.onScope({ kind: 'day', id: next.id })} />
        </View>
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
