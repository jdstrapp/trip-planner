// Overview: the Plan view for the whole trip (02-information-architecture §4).
// The whole-trip map arrives with maps (Phase 5).
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Badge, Button } from '@/components/ui';
import { DEADLINE_STATUS_LABEL, deadlines, isPlanned, tripIssues } from '@/domain/alerts';
import { formatDate, formatDateRange } from '@/domain/dates';
import { STAGE_LABEL, type DisplayStage } from '@/domain/entryTypes';
import type { AlertFilter } from '@/domain/filters';
import { entryStage } from '@/domain/filters';
import { locationRows } from '@/domain/places';
import { needsCheck } from '@/domain/review';
import { lengthAndCountdown, timingLabel } from '@/domain/trips';
import { colors, font, space, stageColors } from '@/theme/tokens';
import { TripOverviewMap } from '@/features/maps/AreaMaps';
import { Card, IssueLine, LinkButton, planStyles, SectionHead, type PlanProps } from './shared';

const STAGE_ORDER: DisplayStage[] = ['idea', 'shortlisted', 'planned', 'done', 'archived'];

export function Overview(p: PlanProps & { onList: (alert: AlertFilter) => void; onEditTrip: () => void }) {
  const { trip, places, days, entries, today } = p;
  const { width } = useWindowDimensions();
  const roomy = width >= 900;

  const toBook = entries.filter((e) => isPlanned(e) && e.booking_status === 'to_book' && !e.parent_entry_id);
  const toCheck = entries.filter((e) => !e.archived_at && needsCheck(e.ai_fields));
  const dl = deadlines(entries, today, trip.home_time_zone);
  const unpaid = dl.filter((d) => d.kind === 'pay' && d.status !== 'paid');
  const overdue = unpaid.filter((d) => d.status === 'overdue').length;
  const issues = tripIssues(days, places, entries);
  const nextDl = dl.filter((d) => d.date >= today && d.status !== 'paid').slice(0, 5);
  const counts = STAGE_ORDER.map((s) => [s, entries.filter((e) => entryStage(e) === s).length] as const);
  const total = entries.length || 1;
  const countdown = lengthAndCountdown(trip, today);
  const rows = locationRows(places, days, entries);
  const dayOf = (date: string) => days.find((d) => d.date === date);
  const allClear = !toBook.length && !unpaid.length && !issues.length && !toCheck.length;

  return (
    <View style={{ gap: space.xl }}>
      <View style={planStyles.headRow}>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text accessibilityRole="header" style={planStyles.title}>
            {trip.name}
          </Text>
          <Text style={planStyles.sub}>{timingLabel(trip)}</Text>
        </View>
        <Button label="Edit trip" variant="secondary" compact onPress={p.onEditTrip} />
      </View>

      <View style={planStyles.cards}>
        <Card title="Countdown">
          <Text style={styles.big}>{countdown ?? 'Dates not set'}</Text>
          <Text style={planStyles.sub}>
            {days.length ? `${formatDate(days[0].date, { weekday: true })} to ${formatDate(days[days.length - 1].date, { weekday: true })}` : 'Set exact dates to plan by day.'}
            {places.length ? ` · ${places.length} ${places.length === 1 ? 'place' : 'places'}` : ''}
          </Text>
        </Card>
        <Card title="To do" flex={2}>
          {toBook.length ? (
            <TodoLine text={`Book ${toBook.length} ${toBook.length === 1 ? 'entry' : 'entries'}`} tone="amber" onPress={() => p.onList('to_book')} />
          ) : null}
          {unpaid.length ? (
            <TodoLine
              text={`Pay ${unpaid.length} ${unpaid.length === 1 ? 'payment' : 'payments'}${overdue ? ` (${overdue} overdue)` : ''}`}
              tone={overdue ? 'red' : 'amber'}
              onPress={() => p.onList('deadlines')}
            />
          ) : null}
          {toCheck.length ? (
            <TodoLine text={`Check ${toCheck.length} ${toCheck.length === 1 ? 'entry' : 'entries'} added for you`} tone="amber" onPress={() => p.onList('to_check')} />
          ) : null}
          {issues.map((x) => (
            <IssueLine
              key={`${x.date}-${x.text}`}
              issue={x}
              prefix={formatDate(x.date)}
              onDay={() => {
                const d = dayOf(x.date);
                if (d) p.onScope({ kind: 'day', id: d.id });
              }}
            />
          ))}
          {allClear ? <Text style={planStyles.quiet}>All clear.</Text> : null}
        </Card>
      </View>

      {places.length ? (
        <TripOverviewMap
          places={places}
          entries={entries}
          selectedId={p.selectedId}
          onSelect={p.onSelect}
          open={!p.closed['map:trip']}
          onToggle={() => p.onToggle('map:trip', !p.closed['map:trip'])}
          onFindPins={p.onFindPins ? () => p.onFindPins!() : undefined}
          findingPins={p.findingPins}
        />
      ) : null}

      {rows.length ? (
        <View style={{ gap: space.sm }}>
          <SectionHead title="Places" count={rows.length} />
          <View style={styles.table} accessibilityRole="list">
            <View style={[styles.tr, styles.th]}>
              <Text style={[styles.cell, styles.cPlace, styles.thText]}>Place</Text>
              <Text style={[styles.cell, styles.cDates, styles.thText]}>Dates</Text>
              <Text style={[styles.cell, styles.cNum, styles.thText]}>Nights</Text>
              <Text style={[styles.cell, styles.cStay, styles.thText]}>Stay</Text>
              {roomy ? <Text style={[styles.cell, styles.cArrive, styles.thText]}>Arrive by</Text> : null}
              {roomy ? <Text style={[styles.cell, styles.cNum, styles.thText]}>To book</Text> : null}
              {roomy ? <Text style={[styles.cell, styles.cNum, styles.thText]}>Ideas</Text> : null}
            </View>
            {rows.map((r) => (
              <Pressable
                key={r.place.id}
                accessibilityRole="button"
                accessibilityLabel={`${r.place.name}, ${formatDateRange(r.place.first_day, r.place.last_day)}, ${r.place.night_count} nights`}
                onPress={() => p.onScope({ kind: 'place', id: r.place.id })}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.tr, hovered && { backgroundColor: colors.hover }]}
              >
                <View style={[styles.cell, styles.cPlace]}>
                  <Text style={styles.placeName}>{r.place.name}</Text>
                  {r.newCountry ? <Text style={styles.small}>{r.newCountry}</Text> : null}
                </View>
                <Text style={[styles.cell, styles.cDates, styles.td]}>{formatDateRange(r.place.first_day, r.place.last_day)}</Text>
                <Text style={[styles.cell, styles.cNum, styles.td]}>{r.place.night_count}</Text>
                <View style={[styles.cell, styles.cStay, styles.inline]}>
                  {r.stays.length ? (
                    r.stays.map((s, i) => (
                      <View key={`${s.title}-${i}`} style={styles.inline}>
                        <Text style={styles.td}>
                          {s.title}
                          {i < r.stays.length - 1 ? ',' : ''}
                        </Text>
                        {s.toBook ? <Badge label="To book" tone="amber" /> : null}
                      </View>
                    ))
                  ) : (
                    <Badge label="No stay yet" tone="amber" />
                  )}
                </View>
                {roomy ? (
                  <View style={[styles.cell, styles.cArrive, styles.inline]}>
                    {r.arrive ? (
                      <>
                        <Text style={styles.td} numberOfLines={1}>
                          {r.arrive.transport?.origin ? `from ${r.arrive.transport.origin}` : r.arrive.title}
                        </Text>
                        {r.arrive.booking_status === 'to_book' ? <Badge label="To book" tone="amber" /> : null}
                      </>
                    ) : null}
                  </View>
                ) : null}
                {roomy ? <Text style={[styles.cell, styles.cNum, styles.td]}>{r.toBook || ''}</Text> : null}
                {roomy ? <Text style={[styles.cell, styles.cNum, styles.td]}>{r.ideas || ''}</Text> : null}
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <View style={planStyles.cards}>
        <Card title="Next deadlines">
          {nextDl.length ? (
            nextDl.map((d) => (
              <Pressable
                key={`${d.kind}-${d.entry.id}-${d.date}-${d.what}`}
                accessibilityRole="button"
                onPress={() => p.onSelect(d.entry.id)}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.dl, hovered && { backgroundColor: colors.hover }]}
              >
                <Text style={styles.td}>
                  {d.what}
                  {d.amount != null ? ` · ${d.amount} ${d.currency ?? ''}` : ''}
                </Text>
                <Text style={styles.small}>
                  {formatDate(d.date, { weekday: true })} · {d.entry.title} ·{' '}
                  <Text style={{ color: d.status === 'overdue' || d.status === 'passed' ? colors.red : d.status === 'soon' || d.status === 'due' ? colors.amber : colors.mute }}>
                    {DEADLINE_STATUS_LABEL[d.status]}
                  </Text>
                </Text>
              </Pressable>
            ))
          ) : (
            <Text style={planStyles.quiet}>None coming up.</Text>
          )}
          <LinkButton label="All deadlines and payments" onPress={() => p.onList('deadlines')} />
        </Card>
        <Card title={`${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`}>
          <View style={styles.bar} accessibilityLabel={counts.map(([s, n]) => `${STAGE_LABEL[s]} ${n}`).join(', ')}>
            {counts.map(([s, n]) => (n ? <View key={s} style={{ flex: n / total, backgroundColor: stageColors[s] }} /> : null))}
          </View>
          <View style={styles.legend}>
            {counts.map(([s, n]) => (
              <View key={s} style={styles.legendItem}>
                <View style={[styles.swatch, { backgroundColor: stageColors[s] }]} />
                <Text style={styles.small}>
                  {STAGE_LABEL[s]} {n}
                </Text>
              </View>
            ))}
          </View>
          <Text style={styles.small}>Interests: {trip.interests.length ? trip.interests.join(', ') : 'none set'}</Text>
        </Card>
      </View>
    </View>
  );
}

function TodoLine({ text, tone, onPress }: { text: string; tone: 'amber' | 'red'; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.todo, { backgroundColor: tone === 'red' ? colors.redBg : colors.amberBg }, hovered && { opacity: 0.85 }]}
    >
      <Text style={[styles.todoText, { color: tone === 'red' ? colors.red : colors.amber }]}>{text}</Text>
      <Text style={[styles.todoText, { color: tone === 'red' ? colors.red : colors.amber }]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  big: { fontFamily: font.family, fontSize: 22, fontWeight: '700', color: colors.ink },
  todo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderRadius: 8, paddingHorizontal: space.md, minHeight: 40 },
  todoText: { fontFamily: font.family, fontSize: 14, fontWeight: '600' },
  table: { borderWidth: 1, borderColor: colors.line, borderRadius: 8, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.line, minHeight: 48, paddingHorizontal: space.sm },
  th: { borderTopWidth: 0, backgroundColor: colors.hover, minHeight: 36 },
  thText: { fontFamily: font.family, fontSize: 12, fontWeight: '700', color: colors.mute },
  cell: { paddingHorizontal: space.xs, paddingVertical: 6 },
  cPlace: { flex: 2, minWidth: 0 },
  cDates: { flex: 2, minWidth: 0 },
  cNum: { width: 64, textAlign: 'right' },
  cStay: { flex: 3, minWidth: 0 },
  cArrive: { flex: 2, minWidth: 0 },
  inline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  placeName: { fontFamily: font.family, fontSize: 14, fontWeight: '700', color: colors.ink },
  td: { fontFamily: font.family, fontSize: 14, color: colors.ink },
  small: { fontFamily: font.family, fontSize: 12, color: colors.mute },
  dl: { paddingVertical: 6, paddingHorizontal: space.xs, borderRadius: 6, gap: 2 },
  bar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: colors.sel },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
});
