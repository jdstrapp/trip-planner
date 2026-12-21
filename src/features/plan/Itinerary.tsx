// The Itinerary view (change P, Dec 12, 2026), for the whole trip, a place or a day. Each place
// has a header (dates, nights, to book, Guide); each day has three bands: All day, the timed
// entries in order with the travel between them and the free time left, and the Night. Not
// scheduled closes each place: its entries with no date yet, as a list with stars.
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { MenuChip } from '@/components/ui';
import type { Entry, Place, PlaceGuide, Trip, TripDay } from '@/data/models';
import { DEADLINE_STATUS_LABEL, dayIssues, deadlines, isPlanned, localSpan, overlapsOn, quickFixes, type QuickFix } from '@/domain/alerts';
import { allDayItems, calEvents, nightOf, type AllDayItem, type CalEvent } from '@/domain/calendar';
import { formatDate } from '@/domain/dates';
import { applyFilters, type AlertFilter, type Filters } from '@/domain/filters';
import { dayText, hasHours, HOURS_KEY, visitNote, weekdayOf, type OpeningHours } from '@/domain/hours';
import { dayDistanceParts, DEFAULT_PLACE_MODE, distanceTotals, kmText, LEG_MODES, legText, PLACE_MODES, type LegMode, type PlaceMode } from '@/domain/route';
import { formatTime, utcToLocal, type TimeFormat } from '@/domain/time';
import { timeFixed, timeShown } from '@/domain/timing';
import { entryIcon, minutesText } from '@/features/calendar/parts';
import { money } from '@/features/entries/facts';
import { useDayRoute } from '@/features/maps/useDayRoute';
import type { RouteLeg } from '@/features/maps/useRoute';
import type { Scope } from '@/features/trip/Sidebar';
import { mapGroup } from '@/domain/entryTypes';
import { calColors, colors, font, mapColors, space, status, teal } from '@/theme/tokens';
import {
  beforeTrip,
  dayLong,
  dayWord,
  distanceHotels,
  distanceText,
  freeMinutes,
  freeText,
  groupByType,
  nearestHotel,
  nightText,
  notScheduled,
  notScheduledSummary,
  placeNumbers,
  placeRange,
  routeMarks,
  scopeDays,
  sections,
  toBookAt,
  tripCounts,
} from './itineraryRules';
import { DropTarget, Draggable, NS_DROP, nsKey, TimePrompt, useItineraryDrag, type DragApi } from './ItineraryDrag';
import { canUnschedule, type DropSpot } from './reorder';
import { IssueLine } from './shared';
import { useMoney } from '@/features/money/money';

const AUTO = 'auto';

export type ItineraryProps = {
  trip: Trip;
  places: Place[];
  days: TripDay[];
  entries: Entry[];
  guides: PlaceGuide[];
  scope: Scope;
  filters: Filters;
  onFilters: (f: Filters) => void;
  format: TimeFormat;
  today: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onScope: (s: Scope) => void;
  closed: Record<string, boolean>;
  onToggle: (key: string, closedNow: boolean) => void;
  onFix: (fix: QuickFix) => void;
  /** Add an entry at a place (null: no place); for a missing night or journey, a type and date. */
  onAdd: (placeId: string | null, start?: { type: string; date: string }) => void;
  onGuide: (placeId: string) => void;
  onLegMode: (e: Entry, mode: LegMode | null) => void;
  onPlaceMode: (placeKey: string, mode: PlaceMode) => void;
  onStar: (e: Entry) => void;
  /** A drop in a day (change P), once the owner chose the time ('' = no time). */
  onReorder: (e: Entry, spot: DropSpot, time: string) => void;
  /** A drop on Not scheduled: the date and times go (V1.2). */
  onUnschedule: (e: Entry) => void;
  quickAdd: ReactNode;
  /** Only the Not scheduled lists of the scope, below Week and Month (owner, Dec 13, 2026). */
  unscheduledOnly?: boolean;
  /**
   * The public page (Phase 6): nothing to change or plan. No dragging, stars, Add, alerts, to-dos,
   * deadlines or travel times; the owner's controls are hidden, not just disabled.
   */
  readOnly?: boolean;
};

/** The props the parts below share: the page's plus the drag in progress. */
type Inner = ItineraryProps & { drag: DragApi };

export function Itinerary(p: ItineraryProps) {
  const { scope, days, places, entries, filters } = p;
  const shown = useMemo(() => applyFilters(entries, filters), [entries, filters]);
  const secs = sections(scopeDays(scope, days), places);
  // A day or place in a place that has no days (dates not set yet) still gets its section.
  if (!secs.length && scope.kind === 'place') {
    const pl = places.find((x) => x.id === scope.id);
    if (pl) secs.push({ place: pl, days: [] });
  }
  const loose = scope.kind === 'trip' ? notScheduled(entries, null, filters) : [];
  const [pending, setPending] = useState<{ entry: Entry; spot: DropSpot } | null>(null);
  // A calendar day (Week or Month) takes a drop too: its place is that day's place.
  const { ghost, ...drag } = useItineraryDrag(
    (entry, spot) => {
      if (spot.date) setPending({ entry, spot });
      else if (canUnschedule(entry)) p.onUnschedule(entry);
    },
    (date) => {
      const d = days.find((x) => x.date === date);
      return d ? d.place_id : undefined;
    },
    !p.readOnly,
  );
  const q: Inner = { ...p, drag };
  const dragParts = (
    <>
      {ghost}
      <TimePrompt
        pending={pending}
        format={p.format}
        onCancel={() => setPending(null)}
        onMove={(e, spot, time) => {
          setPending(null);
          p.onReorder(e, spot, time);
        }}
      />
    </>
  );

  if (p.unscheduledOnly) {
    const scopeDay = scope.kind === 'day' ? days.find((d) => d.id === scope.id) : undefined;
    const inScope = scope.kind === 'trip' ? [] : places.filter((pl) => pl.id === (scope.kind === 'place' ? scope.id : scopeDay?.place_id));
    return (
      <View style={styles.below}>
        {dragParts}
        {inScope.map((pl) => (
          <NotScheduled key={pl.id} {...q} place={pl} list={notScheduled(entries, pl.id, filters)} />
        ))}
      </View>
    );
  }

  return (
    <View style={styles.page}>
      {dragParts}
      {scope.kind === 'trip' ? <Overview {...p} /> : null}
      {scope.kind === 'trip' && !p.readOnly ? <BeforeTrip {...p} /> : null}
      {!days.length ? <Text style={styles.quiet}>Set the trip&apos;s exact dates to see its days. Until then, everything is listed under Not scheduled.</Text> : null}
      {secs.map((s, i) => (
        <PlaceSection key={`${s.place?.id ?? 'none'}:${s.days[0]?.id ?? i}`} {...q} place={s.place} sectionDays={s.days} shown={shown} />
      ))}
      {/* Entries with no place show only while the trip has no dates (then nothing has a place). */}
      {scope.kind === 'trip' && !days.length ? <NotScheduled {...q} place={null} list={loose} /> : null}
      {p.readOnly ? null : <View style={styles.addBox}>{p.quickAdd}</View>}
    </View>
  );
}

/** The whole trip's line at the top: dates and nights, then what needs doing, as filter chips. */
function Overview(p: ItineraryProps) {
  const { trip, days, places, entries, filters, onFilters } = p;
  const c = tripCounts(entries, days, places);
  const nights = Math.max(0, days.length - 1);
  // The next deadline or payment, wherever it falls (most come before the trip's days).
  const next = deadlines(entries, p.today, trip.home_time_zone).find((d) => d.status === 'soon' || d.status === 'due' || d.status === 'overdue' || d.status === 'upcoming');
  const chip = (alert: AlertFilter, n: number, word: string) =>
    n ? (
      <Pressable
        key={alert}
        accessibilityRole="button"
        accessibilityState={{ selected: filters.alert === alert }}
        accessibilityHint="Shows only these entries; press again to show everything"
        onPress={() => onFilters({ ...filters, alert: filters.alert === alert ? 'all' : alert })}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.todo, filters.alert === alert && styles.todoOn, hovered && { opacity: 0.85 }]}
      >
        <Text style={styles.todoText}>{`${n} ${word}`}</Text>
      </Pressable>
    ) : null;
  return (
    <View style={styles.overview}>
      <Text accessibilityRole="header" style={styles.h1}>
        {trip.name}
      </Text>
      <View style={styles.overLine}>
        <Text style={styles.mute}>
          {days.length ? `${placeRange(days[0].date, days[days.length - 1].date)} · ${nights} ${nights === 1 ? 'night' : 'nights'} · ${places.length} ${places.length === 1 ? 'place' : 'places'}` : 'Dates not set yet'}
        </Text>
        {p.readOnly ? null : (
          <>
            {chip('to_book', c.toBook, 'to book')}
            {chip('deadlines', c.deadlines, c.deadlines === 1 ? 'deadline or payment' : 'deadlines and payments')}
            {chip('to_check', c.toCheck, 'to check')}
            {c.issues ? <Text style={styles.issueCount}>{`${c.issues} ${c.issues === 1 ? 'alert' : 'alerts'} in the days below`}</Text> : null}
          </>
        )}
      </View>
      {next && !p.readOnly ? (
        <Pressable accessibilityRole="button" onPress={() => p.onSelect(next.entry.id)} style={styles.inline}>
          <Icon name={next.kind === 'pay' ? 'money' : 'clock'} size={13} color={next.status === 'overdue' ? colors.red : colors.amber} />
          <Text style={styles.small}>
            {`Next: ${next.what}, ${formatDate(next.date, { weekday: true })}${next.status === 'overdue' ? ' (overdue)' : ''}: `}
            <Text style={{ fontWeight: '600' }}>{next.entry.title}</Text>
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Deadlines and payments before the trip starts, by date, each opening its entry. */
function BeforeTrip(p: ItineraryProps) {
  const money_ = useMoney();
  const list = beforeTrip(p.entries, p.days, p.filters, p.today, p.trip.home_time_zone);
  const key = 'before-trip';
  const isClosed = p.closed[key] ?? false;
  const open = list.filter((d) => d.status !== 'paid' && d.status !== 'passed').length;
  const empty = (
    <Text style={[styles.mute, { paddingLeft: 28 }]}>
      None saved yet. Payments and cancellation deadlines come from each booking&apos;s details (Booked entries); those on trip days show in that day&apos;s All day band.
    </Text>
  );
  return (
    <View style={styles.ns}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: !isClosed }} onPress={() => p.onToggle(key, !isClosed)} style={styles.nsHead}>
        <Icon name={isClosed ? 'chevronRight' : 'caret'} size={13} color={colors.mute} />
        <Text accessibilityRole="header" style={styles.nsTitle}>
          {p.days.length ? 'Before the trip' : 'Deadlines and payments'}
        </Text>
        <Text style={styles.mute}>{list.length ? `${open} still to do · ${list.length - open} paid or passed` : 'nothing before the trip'}</Text>
      </Pressable>
      {isClosed
        ? null
        : !list.length
          ? empty
          : list.map((d, k) => {
            const done = d.status === 'paid' || d.status === 'passed';
            const urgent = d.status === 'overdue';
            const tone = urgent ? colors.red : done ? colors.mute : d.status === 'due' || d.status === 'soon' ? colors.amber : colors.ink;
            return (
              <Pressable
                key={`${d.entry.id}:${d.kind}:${d.date}:${k}`}
                accessibilityRole="button"
                onPress={() => p.onSelect(d.entry.id)}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.row, hovered && { backgroundColor: colors.hover }, d.entry.id === p.selectedId && styles.rowOn]}
              >
                <Text style={[styles.time, { width: 96 }, done && { color: colors.mute }]}>{dayLong(d.date)}</Text>
                <View style={styles.iconCol}>
                  <Icon name={d.kind === 'pay' ? 'money' : d.kind === 'cancel' ? 'clock' : 'alert'} size={14} color={tone} />
                </View>
                <View style={styles.main}>
                  <Text style={[styles.title, done && { color: colors.mute, fontWeight: '400' }]} numberOfLines={1}>
                    {`${d.status === 'paid' ? '✓ Paid' : d.what}: `}
                    {d.entry.title}
                    <Text style={styles.facts}>{[d.amount != null ? `${money(d.amount, d.currency)}${money_.bracket(d.amount, d.currency)}` : '', d.time ? formatTime(d.time, p.format) : ''].filter(Boolean).map((x) => `  ${x}`).join('')}</Text>
                  </Text>
                </View>
                <Text style={[styles.statusText, { color: tone }]}>{DEADLINE_STATUS_LABEL[d.status]}</Text>
              </Pressable>
            );
          })}
    </View>
  );
}

function PlaceSection(p: Inner & { place: Place | null; sectionDays: TripDay[]; shown: Entry[] }) {
  const { place, sectionDays, scope } = p;
  const guide = place ? p.guides.find((g) => g.place_key === place.place_key) : undefined;
  const placeMode = guide?.travel_mode ?? null;
  const toBook = place && !p.readOnly ? toBookAt(p.entries, place.id) : 0;
  const list = place ? notScheduled(p.entries, place.id, p.filters) : [];
  const legsOn = scope.kind !== 'trip';
  // A place numbers its stops across its days, as the map does; a day uses its route's marks.
  const numbers = scope.kind === 'place' ? placeNumbers(sectionDays, p.shown) : null;
  return (
    <View style={styles.section}>
      {place ? (
        <View style={styles.placeHead}>
          <View style={{ flex: 1, minWidth: 200, gap: 2 }}>
            <Pressable accessibilityRole="link" disabled={scope.kind === 'place'} onPress={() => p.onScope({ kind: 'place', id: place.id })}>
              <Text accessibilityRole="header" style={styles.h1}>
                {place.name}
              </Text>
            </Pressable>
            <Text style={styles.mute}>
              {placeRange(place.first_day, place.last_day)} · {place.night_count} {place.night_count === 1 ? 'night' : 'nights'}
              {toBook ? <Text style={styles.amberText}>{` · ${toBook} to book`}</Text> : null}
            </Text>
          </View>
          {legsOn && !p.readOnly ? (
            <MenuChip label="Longer legs" icon="directions" value={placeMode ?? DEFAULT_PLACE_MODE} options={PLACE_MODES.map((m) => ({ ...m, label: `Longer legs: ${m.label}` }))} onChange={(v) => p.onPlaceMode(place.place_key, v as PlaceMode)} />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Guide to ${place.name}`}
            onPress={() => p.onGuide(place.id)}
            style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.guide, hovered && { backgroundColor: colors.hover }]}
          >
            <Icon name="info" size={13} color={colors.accent} />
            <Text style={styles.guideText}>Guide</Text>
          </Pressable>
        </View>
      ) : sectionDays.length ? (
        <Text style={styles.placeless}>Not in a place yet (no Planned stay)</Text>
      ) : null}
      {sectionDays.map((d) => (
        <DayBlock key={d.id} {...p} day={d} placeMode={placeMode} legsOn={legsOn} numbers={numbers} />
      ))}
      {/* The whole trip lists no place's unscheduled entries (owner, Dec 13, 2026). */}
      {place && scope.kind !== 'trip' ? <NotScheduled {...p} place={place} list={list} /> : null}
    </View>
  );
}

function DayBlock(p: Inner & { day: TripDay; shown: Entry[]; placeMode: PlaceMode | null; legsOn: boolean; numbers: Map<string, string> | null }) {
  const { day, days, places, entries, filters, format, scope } = p;
  const fmt = (t: string) => formatTime(t, format);
  const i = days.findIndex((d) => d.id === day.id);
  const word = dayWord(days, i);
  const route = useDayRoute(day, entries, p.shown, p.placeMode, p.legsOn, p.selectedId);
  // The public page leaves out the owner's to-dos (a missing night, a payment due).
  const allDay = allDayItems(day.date, { days, places, entries, today: p.today, defaultZone: p.trip.home_time_zone }, filters).filter((x) => !p.readOnly || (x.kind !== 'missing' && x.kind !== 'deadline'));
  // Travel lines need the owner's map service, so visitors see only the free time between plans.
  const showLegs = p.legsOn && !p.readOnly;
  // Stays that are not Planned (other hotels being considered) wait in Not scheduled.
  const timed = calEvents(day.date, entries, filters).filter((ev) => !ev.entry.stay || isPlanned(ev.entry));
  const night = nightOf(day.date, days, entries);
  const overlaps = overlapsOn(day.date, entries);
  const issues = p.readOnly ? [] : dayIssues(day, days, places, entries).filter((x) => x.kind === 'overlap');
  const marks = scope.kind === 'day' ? routeMarks(route.stops) : p.numbers;
  const markOf = (e: Entry) => (!marks ? undefined : marks.get(e.id) ?? (e.stay && isPlanned(e) ? 'H' : undefined));
  const payDue = allDay.some((x) => x.kind === 'deadline' && x.item.kind === 'pay' && (x.item.status === 'due' || x.item.status === 'overdue'));

  // The leg that brings you to each row (the first one to that entry), and any leg left over
  // (back to tonight's hotel when you do not arrive there today).
  const legTo = new Map<string, RouteLeg>();
  for (const l of route.legs) if (!l.booked && !l.same && !legTo.has(l.to.entry.id)) legTo.set(l.to.entry.id, l);
  const used = new Set<RouteLeg>();
  const rows: ReactNode[] = [];
  let prevEnd: number | null = null;
  // Every row and travel line is also a place to drop a dragged entry (change P).
  const target = (id: string, before: { prev: number | null; next: number | null }, line: 'split' | 'top' | 'bottom' | 'fill', node: ReactNode, after?: { prev: number | null; next: number | null }) => (
    <DropTarget key={id} drag={p.drag} id={`${day.date}:${id}`} date={day.date} placeId={day.place_id} before={before} after={after} line={line}>
      {node}
    </DropTarget>
  );
  timed.forEach((ev, k) => {
    const gap = { prev: prevEnd, next: ev.s };
    const leg = legTo.get(ev.entry.id);
    if (showLegs && leg && !used.has(leg)) {
      // The first leg comes from the hotel you woke up in: its travel time, no free time.
      used.add(leg);
      // The way to a journey's departure says what it is for: "To Tan Son Nhat for the 18:40 flight" (item 19).
      const journey = leg.to.kind === 'from' ? `To ${leg.to.title} for the ${minutesText(ev.s, format)} ${journeyWord(leg.to.entry.transport?.transport_mode)}` : undefined;
      rows.push(target(`g${k}`, gap, 'fill', <LegLine leg={leg} placeMode={p.placeMode} free={prevEnd !== null ? freeMinutes(prevEnd, ev.s, leg.leg?.minutes ?? null) : null} onLegMode={p.onLegMode} from={prevEnd === null && !journey ? leg.from.title : undefined} journey={journey} />));
    } else if (prevEnd !== null && !showLegs) {
      const f = freeMinutes(prevEnd, ev.s, null);
      if (f !== null && f >= 60) rows.push(target(`g${k}`, gap, 'fill', <Text style={styles.leg}>{freeText(f)}</Text>));
    }
    const end = ev.stay ? ev.s : ev.e;
    rows.push(
      target(
        `r${k}`,
        gap,
        'split',
        <Draggable drag={p.drag} entry={ev.entry}>
          <Row ev={ev} date={day.date} format={format} selected={ev.entry.id === p.selectedId} onSelect={p.onSelect} fmt={fmt} mark={markOf(ev.entry)} numbered={!!marks} />
        </Draggable>,
        { prev: end, next: timed[k + 1]?.s ?? null },
      ),
    );
    prevEnd = end;
  });
  const home = route.legs.find((l) => !l.booked && !l.same && !used.has(l) && l.to.role === 'end');
  if (showLegs && home && timed.length) rows.push(target('home', { prev: prevEnd, next: null }, 'fill', <LegLine leg={home} placeMode={p.placeMode} free={null} onLegMode={p.onLegMode} back />));
  // The day's distance by mode (approximate: booked trips count as a straight line).
  const totals = showLegs ? distanceTotals(dayDistanceParts(route.legs)) : [];
  if (totals.length) rows.push(<Text key="km" style={styles.leg}>{`Travel today, approx.: ${totals.map((t) => `${t.label} ${kmText(t.meters)}`).join(' · ')}`}</Text>);

  return (
    <View style={styles.day}>
      <Pressable accessibilityRole="link" disabled={scope.kind === 'day'} onPress={() => p.onScope({ kind: 'day', id: day.id })} style={styles.dayHead}>
        <Text accessibilityRole="header" style={styles.dayTitle}>
          {dayLong(day.date)}
        </Text>
        <Text style={styles.mute}>
          Day {i + 1} of {days.length}
          {word ? ` · ${word}` : ''}
        </Text>
      </Pressable>

      {issues.map((x) => {
        const o = x.kind === 'overlap' ? overlaps.find((ov) => ov.a.id === x.a.id && ov.b.id === x.b.id) : undefined;
        return <IssueLine key={x.text} issue={x} fixes={o ? quickFixes(o, days, fmt, (d) => formatDate(d, { weekday: true })) : undefined} onFix={p.onFix} onOpen={p.onSelect} />;
      })}

      {target(
        'top',
        { prev: null, next: timed[0]?.s ?? null },
        'bottom',
        <View style={[styles.band, payDue ? styles.bandDue : styles.bandAllDay]}>
          <Text style={styles.bandLabel}>ALL DAY</Text>
          <View style={{ flex: 1, gap: 2 }}>
            {allDay.length ? allDay.map((x, k) => <AllDayLine key={k} item={x} fmt={fmt} selectedId={p.selectedId} onSelect={p.onSelect} onAdd={() => p.onAdd(day.place_id, { type: 'Getting around', date: day.date })} />) : <Text style={styles.mute}>Nothing</Text>}
          </View>
        </View>,
      )}

      <View>{rows.length ? rows : target('empty', { prev: null, next: null }, 'fill', <Text style={[styles.mute, styles.nothing]}>No timed plans on this day.</Text>)}</View>

      {target('night', { prev: prevEnd, next: null }, 'top', <NightBand night={night} readOnly={p.readOnly} date={day.date} selectedId={p.selectedId} onSelect={p.onSelect} onAdd={() => p.onAdd(day.place_id, { type: 'Stay', date: day.date })} />)}
    </View>
  );
}

const modeWord = (m: PlaceMode | null) => (PLACE_MODES.find((x) => x.value === (m ?? DEFAULT_PLACE_MODE))?.label ?? '').toLowerCase();

const journeyWord = (mode: string | null | undefined) =>
  mode === 'flight' ? 'flight' : mode === 'train' ? 'train' : mode === 'bus' ? 'bus' : mode === 'ferry' ? 'ferry' : mode === 'rental_car' ? 'car pick-up' : 'ride';

function LegLine({
  leg,
  placeMode,
  free,
  onLegMode,
  back,
  from,
  journey,
}: {
  leg: RouteLeg;
  placeMode: PlaceMode | null;
  free: number | null;
  onLegMode: (e: Entry, m: LegMode | null) => void;
  back?: boolean;
  from?: string;
  /** "To Tan Son Nhat for the 18:40 flight": the way to a journey's departure. */
  journey?: string;
}) {
  const travel = leg.skip
    ? leg.skip
    : leg.loading
      ? 'Working out the travel time…'
      : leg.error
        ? leg.error
        : leg.leg && leg.mode
          ? leg.approx
            ? `about ${legText(leg.leg.minutes, leg.mode)} (location approximate)`
            : legText(leg.leg.minutes, leg.mode)
          : leg.mode === 'transit'
            ? 'No transit route found: try Ride'
            : 'No route found';
  // Short of time before a journey: say what would be missed (a quiet note, item 19).
  const short = free !== null && free < 0 && journey ? ` · ${freeText(free)}: leave earlier` : free !== null ? ` · ${freeText(free)}` : '';
  const text = `${back ? `Back to ${leg.to.title}: ` : journey ? `${journey}: ` : from ? `From ${from}: ` : ''}${travel}${short}`;
  return (
    <View style={styles.legRow}>
      <Text style={[styles.leg, (free !== null && free < 0) || leg.error ? styles.legShort : null]} numberOfLines={2}>
        {text}
      </Text>
      {!leg.skip ? (
        // Shows the mode in use (Walk, Transit…). Picking one fixes it for this leg; "Automatic"
        // (offered once a mode is fixed) goes back to the rule: walk up to an hour, else the place's mode.
        <MenuChip
          plain
          label={leg.override ? `How to get to ${leg.to.title}` : `How to get to ${leg.to.title} (chosen automatically)`}
          value={leg.override ?? leg.mode ?? AUTO}
          options={[
            ...LEG_MODES,
            ...(leg.override ? [{ value: AUTO, label: `Automatic: walk up to 1 h, else ${modeWord(placeMode)}` }] : []),
            ...(!leg.override && !leg.mode ? [{ value: AUTO, label: 'Automatic' }] : []),
          ]}
          onChange={(v) => onLegMode(leg.to.entry, v === AUTO ? null : (v as LegMode))}
        />
      ) : null}
    </View>
  );
}

/** A status at the right of a row: booked, to book, in a tour, else the day's opening hours. */
function rowStatus(e: Entry, date: string, fmt: (t: string) => string): { text: string; tone: 'green' | 'amber' | 'mute'; dashed?: boolean; icon?: IconName } | null {
  if (e.parent_entry_id) return { text: 'In tour', tone: 'green', icon: 'ticket' };
  if (e.booking_status === 'booked') return { text: 'Booked', tone: 'green', icon: 'check' };
  if (e.booking_status === 'to_book') return { text: 'To book', tone: 'amber', dashed: true, icon: 'alert' };
  const h = e.custom_metadata?.[HOURS_KEY] as OpeningHours | undefined;
  if (hasHours(e.type) && h?.periods) {
    const t = dayText(h.periods, weekdayOf(date), fmt);
    return { text: t === 'Closed' ? 'Closed' : t === 'Open 24 hours' ? t : `Open ${t}`, tone: 'mute' };
  }
  return null;
}

function Row({
  ev,
  date,
  format,
  selected,
  onSelect,
  fmt,
  mark,
  numbered,
}: {
  ev: CalEvent;
  date: string;
  format: TimeFormat;
  selected: boolean;
  onSelect: (id: string) => void;
  fmt: (t: string) => string;
  /** The entry's mark on the map (H, 1, 2, ✈), when the map numbers this scope. */
  mark?: string;
  numbered: boolean;
}) {
  const e = ev.entry;
  const facts: string[] = [];
  if (ev.label) facts.push(ev.label);
  if (ev.stay?.notSet) facts.push('time not set');
  if (e.transport && (e.transport.origin || e.transport.destination)) facts.push(`${e.transport.origin || '?'} → ${e.transport.destination || '?'}`);
  if (e.transport?.provider_number) facts.push(e.transport.provider_number);
  const span = localSpan(e);
  if (!e.transport && !ev.stay && span && span.endDate === date && span.endMin !== null && span.startDate === date && span.endMin > ev.s) facts.push(`until ${minutesText(span.endMin, format)}`);
  const st = rowStatus(e, date, fmt);
  const h = e.custom_metadata?.[HOURS_KEY] as OpeningHours | undefined;
  const start = e.start_at && e.start_time_zone ? utcToLocal(e.start_at, e.start_time_zone) : null;
  const end = e.end_at && (e.end_time_zone ?? e.start_time_zone) ? utcToLocal(e.end_at, (e.end_time_zone ?? e.start_time_zone)!) : null;
  const note = ev.stay?.note ?? (hasHours(e.type) && start && start.date === date ? visitNote(h, date, start.time, end?.date === date ? end.time : null, fmt) : null);
  // The same colour as the entry's pin on the map.
  const markColor = mark === 'H' ? teal[700] : mapColors[e.transport ? 'travel' : e.breakfast_of ? 'eat' : mapGroup(e.type)];
  const tone = st?.tone === 'green' ? colors.green : st?.tone === 'amber' ? colors.amber : colors.mute;
  const fixed = timeFixed(e);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => onSelect(e.id)}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.row, hovered && !selected && { backgroundColor: colors.hover }, selected && styles.rowOn]}
    >
      {/* A fixed time (booking, flight) is bold with a lock; a planned one is "~13:00", lighter. */}
      <View style={styles.timeCol} accessibilityLabel={`${fixed ? 'Fixed time' : 'Flexible time'} ${minutesText(ev.s, format)}`}>
        <Text style={[styles.time, fixed ? styles.timeFixed : styles.timePlanned, ev.stay?.notSet && styles.timeUnset]}>{timeShown(minutesText(ev.s, format), fixed)}</Text>
        {fixed ? <Icon name="lock" size={10} color={colors.ink} strokeWidth={2.4} /> : null}
      </View>
      {numbered ? (
        <View style={styles.markCol} accessibilityLabel={mark ? `Map mark ${mark}` : undefined}>
          {mark ? (
            <View style={[styles.mark, { borderColor: markColor }, mark === 'H' && styles.markHotel]}>
              <Text style={[styles.markText, { color: markColor }, mark === 'H' && { color: '#ffffff' }]}>{mark}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      <View style={styles.iconCol}>
        <Icon name={entryIcon(e)} size={15} color={colors.mute} />
      </View>
      <View style={styles.main}>
        <Text style={styles.title} numberOfLines={2}>
          {e.title}
          {facts.length ? <Text style={styles.facts}>{`  ${facts.join(' · ')}`}</Text> : null}
        </Text>
        {note ? <Text style={styles.note}>{note}</Text> : null}
      </View>
      {st ? (
        <View style={[styles.status, st.dashed && { borderColor: colors.amberLine, borderStyle: 'dashed', borderWidth: 1 }]}>
          {st.icon ? <Icon name={st.icon} size={12} color={tone} strokeWidth={2.2} /> : null}
          <Text style={[styles.statusText, { color: tone }]}>{st.text}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function AllDayLine({ item, fmt, selectedId, onSelect, onAdd }: { item: AllDayItem; fmt: (t: string) => string; selectedId: string | null; onSelect: (id: string) => void; onAdd: () => void }) {
  if (item.kind === 'missing') {
    return (
      <View style={styles.inline}>
        <Icon name="alert" size={13} color={colors.red} />
        <Text style={[styles.small, { color: colors.red }]}>{item.text}</Text>
        <Pressable accessibilityRole="button" onPress={onAdd}>
          <Text style={styles.link}>Add</Text>
        </Pressable>
      </View>
    );
  }
  const e = item.kind === 'deadline' ? item.item.entry : item.entry;
  const text =
    item.kind === 'deadline'
      ? `${item.item.status === 'paid' ? '✓ Paid' : item.item.what}${item.item.time ? ` ${fmt(item.item.time)}` : ''}: `
      : '';
  const tail = item.kind === 'deadline' ? '' : ` · ${item.text}`;
  return (
    <Pressable accessibilityRole="button" onPress={() => onSelect(e.id)} style={[styles.inline, e.id === selectedId && styles.allDayOn]}>
      <Icon name={item.kind === 'deadline' ? (item.item.kind === 'pay' ? 'money' : 'clock') : entryIcon(e)} size={13} color={item.kind === 'deadline' ? colors.amber : colors.mute} />
      <Text style={styles.small} numberOfLines={1}>
        {text}
        <Text style={{ fontWeight: '600' }}>{e.title}</Text>
        <Text style={styles.facts}>{tail}</Text>
      </Text>
    </Pressable>
  );
}

function NightBand({ night, readOnly, date, selectedId, onSelect, onAdd }: { night: ReturnType<typeof nightOf>; readOnly?: boolean; date: string; selectedId: string | null; onSelect: (id: string) => void; onAdd: () => void }) {
  if (night.kind === 'outside' || (readOnly && night.kind === 'missing')) return null;
  if (night.kind === 'trip_ends') {
    return (
      <View style={[styles.band, styles.bandNight]}>
        <Text style={[styles.bandLabel, { color: calColors.moonInk }]}>NIGHT</Text>
        <Text style={[styles.small, { color: calColors.moonInk }]}>Last day of the trip</Text>
      </View>
    );
  }
  if (night.kind === 'missing') {
    return (
      <View style={[styles.band, styles.bandMissing]}>
        <Text style={[styles.bandLabel, { color: colors.red }]}>NIGHT</Text>
        <Icon name="alert" size={13} color={colors.red} />
        <Text style={[styles.small, { color: colors.red, flex: 1 }]}>No accommodation tonight</Text>
        <Pressable accessibilityRole="button" onPress={onAdd}>
          <Text style={styles.link}>Add a stay</Text>
        </Pressable>
      </View>
    );
  }
  const e = night.entry;
  return (
    <Pressable accessibilityRole="button" onPress={() => onSelect(e.id)} style={[styles.band, styles.bandNight, e.id === selectedId && styles.nightOn]}>
      <Text style={[styles.bandLabel, { color: calColors.moonInk }]}>NIGHT</Text>
      <Icon name="moon" size={13} color={calColors.moonInk} />
      <Text style={[styles.small, { color: calColors.moonInk, flex: 1 }]} numberOfLines={1}>
        <Text style={{ fontWeight: '700' }}>{e.title}</Text>
        {` · ${nightText(e, date)}`}
        {night.inTour ? ` · in ${night.inTour.title}` : ''}
        {e.booking_status === 'to_book' && !night.inTour ? ' · to book' : ''}
      </Text>
    </Pressable>
  );
}

/**
 * A place's entries with no date yet. Each broad type (Restaurants, Do and see, …) opens on its
 * own and starts closed (owner, Dec 13, 2026); the place's heading always shows.
 */
function NotScheduled(p: Inner & { place: Place | null; list: Entry[] }) {
  const { place, list } = p;
  const hotels = distanceHotels(p.scope, p.days, p.entries, place?.id ?? null);
  const groups = groupByType(list);
  const summary = notScheduledSummary(list);
  const over = !!p.drag.draggingId && p.drag.over?.key === nsKey(place?.id ?? null);
  return (
    <View nativeID={p.drag.enabled ? `${NS_DROP}${place?.id ?? ''}` : undefined} style={[styles.ns, over && styles.nsOver]}>
      <View style={styles.nsHead}>
        <Text accessibilityRole="header" style={styles.nsTitle}>
          {place ? `Not scheduled in ${place.name}` : 'Not scheduled, no place yet'}
        </Text>
        <Text style={styles.mute}>{list.length ? (p.readOnly ? summary : `${summary} · give one a date to plan it`) : 'Nothing waiting'}</Text>
      </View>
      {groups.map((g) => {
        const key = `ns:${place?.id ?? 'none'}:${g.heading}`;
        const isClosed = p.closed[key] ?? true;
        return (
          <View key={g.heading}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: !isClosed }}
              onPress={() => p.onToggle(key, !isClosed)}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.groupRow, hovered && { backgroundColor: colors.hover }]}
            >
              <Icon name={isClosed ? 'chevronRight' : 'caret'} size={13} color={colors.mute} />
              <Text style={styles.groupHead}>{g.heading}</Text>
              <Text style={styles.mute}>{g.entries.length}</Text>
            </Pressable>
            {isClosed
              ? null
              : g.entries.map((e) => (
                  <Draggable key={e.id} drag={p.drag} entry={e}>
                    <NsRow e={e} hotels={hotels} selected={e.id === p.selectedId} onSelect={p.onSelect} onStar={p.readOnly ? undefined : p.onStar} />
                  </Draggable>
                ))}
          </View>
        );
      })}
      {p.readOnly ? null : (
      <Pressable accessibilityRole="button" onPress={() => p.onAdd(place?.id ?? null)} style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.addTo, hovered && { backgroundColor: colors.hover }]}>
        <Icon name="add" size={13} color={colors.accent} strokeWidth={2.2} />
        <Text style={styles.link}>{place ? `Add to ${place.name}` : 'Add an idea'}</Text>
      </Pressable>
      )}
    </View>
  );
}

/** onStar left out (the public page): the star only shows, it cannot be changed. */
function NsRow({ e, hotels, selected, onSelect, onStar }: { e: Entry; hotels: Entry[]; selected: boolean; onSelect: (id: string) => void; onStar?: (e: Entry) => void }) {
  const on = e.stage !== 'idea';
  const locked = e.stage === 'done' || !!e.archived_at;
  const facts: string[] = [];
  if (isPlanned(e) && !e.archived_at && onStar) facts.push('needs a date');
  if (e.archived_at) facts.push('archived');
  const near = nearestHotel(e, hotels);
  if (near) facts.push(`${distanceText(near.metres)} from ${near.hotel.title}`);
  if (e.booking_status === 'to_book') facts.push('to book');
  const money = useMoney();
  const desc = money.text((e.description ?? '').replace(/\s+/g, ' ').trim());
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => onSelect(e.id)}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.nsRow, hovered && !selected && { backgroundColor: colors.hover }, selected && styles.rowOn]}
    >
      {onStar ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={on ? `Unstar ${e.title}` : `Star ${e.title}`}
          accessibilityState={{ checked: on, disabled: locked }}
          disabled={locked}
          onPress={() => onStar(e)}
          hitSlop={6}
          style={styles.star}
        >
          <Icon name="star" size={15} color={on ? colors.accent : colors.faint} fill={on ? colors.accent : 'none'} />
        </Pressable>
      ) : (
        <View style={styles.star} accessibilityLabel={on ? 'Shortlisted' : undefined}>
          {on ? <Icon name="star" size={15} color={colors.accent} fill={colors.accent} /> : null}
        </View>
      )}
      <View style={styles.iconCol}>
        <Icon name={entryIcon(e)} size={15} color={colors.mute} />
      </View>
      <View style={styles.main}>
        <Text style={styles.title} numberOfLines={1}>
          {e.title}
          {facts.length ? <Text style={styles.facts}>{`  ${facts.join(' · ')}`}</Text> : null}
        </Text>
        {desc ? (
          <Text style={styles.desc} numberOfLines={1}>
            {desc}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { gap: space.xl },
  // Not scheduled below Week and Month: close under the calendar.
  below: { gap: space.md, marginTop: -space.sm },
  quiet: { fontFamily: font.family, fontSize: 14, color: colors.mute },
  overview: { gap: 4 },
  overLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  todo: { borderWidth: 1, borderColor: colors.amberLine, backgroundColor: colors.amberBg, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 },
  todoOn: { borderColor: colors.amber, borderWidth: 2 },
  todoText: { fontFamily: font.family, fontSize: 12.5, fontWeight: '600', color: colors.amber },
  issueCount: { fontFamily: font.family, fontSize: 12.5, color: colors.red },
  section: { gap: space.lg },
  placeHead: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: space.sm, paddingBottom: 6, borderBottomWidth: 2, borderBottomColor: colors.ink },
  placeless: { fontFamily: font.family, fontSize: 13, fontWeight: '700', color: colors.mute, textTransform: 'uppercase', letterSpacing: 0.4 },
  h1: { fontFamily: font.family, fontSize: 22, fontWeight: '700', color: colors.ink },
  mute: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  amberText: { color: colors.amber, fontWeight: '600' },
  guide: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: colors.line },
  guideText: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.accent },
  day: { gap: 4 },
  dayHead: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm, paddingVertical: 2 },
  dayTitle: { fontFamily: font.family, fontSize: 15, fontWeight: '700', color: colors.ink },
  band: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 },
  bandAllDay: { backgroundColor: colors.sel },
  bandDue: { backgroundColor: '#fbecdd' },
  bandNight: { backgroundColor: calColors.moon },
  bandMissing: { backgroundColor: status.danger[50] },
  nightOn: { borderWidth: 2, borderColor: colors.accent },
  bandLabel: { width: 58, fontFamily: font.family, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, color: colors.mute, alignSelf: 'flex-start', paddingTop: 2 },
  small: { fontFamily: font.family, fontSize: 13, color: colors.ink, flexShrink: 1 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 4 },
  allDayOn: { backgroundColor: teal[50] },
  link: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.accent },
  nothing: { paddingLeft: 72, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6, borderLeftWidth: 3, borderLeftColor: 'transparent' },
  rowOn: { backgroundColor: teal[50], borderLeftColor: colors.accent },
  timeCol: { width: 70, flexDirection: 'row', alignItems: 'center', gap: 3, paddingTop: 1, alignSelf: 'flex-start' },
  time: { fontFamily: font.family, fontSize: 13, color: colors.ink },
  timeFixed: { fontWeight: '700' },
  timePlanned: { fontWeight: '400', color: colors.mute },
  timeUnset: { color: colors.mute, fontStyle: 'italic' },
  iconCol: { width: 20, alignItems: 'center', paddingTop: 2 },
  markCol: { width: 22, alignItems: 'center', paddingTop: 1 },
  mark: { width: 19, height: 19, borderRadius: 10, borderWidth: 2, borderColor: teal[700], backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  markHotel: { backgroundColor: teal[700] },
  markText: { fontFamily: font.family, fontSize: 10, fontWeight: '700', color: teal[800] },
  main: { flex: 1, minWidth: 0, gap: 1 },
  title: { fontFamily: font.family, fontSize: 14, fontWeight: '600', color: colors.ink },
  facts: { fontFamily: font.family, fontSize: 12.5, fontWeight: '400', color: colors.mute },
  note: { fontFamily: font.family, fontSize: 12, color: colors.amber },
  desc: { fontFamily: font.family, fontSize: 12.5, color: colors.mute },
  status: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4 },
  statusText: { fontFamily: font.family, fontSize: 12, fontWeight: '600' },
  legRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 80 },
  leg: { fontFamily: font.family, fontSize: 11.5, color: colors.mute, flexShrink: 1 },
  legShort: { color: colors.amber },
  ns: { gap: 2, borderTopWidth: 2, borderTopColor: colors.line, paddingTop: space.sm },
  nsOver: { borderTopColor: colors.accent, backgroundColor: colors.hover, borderRadius: 6 },
  nsHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, paddingVertical: 4 },
  nsTitle: { fontFamily: font.family, fontSize: 15, fontWeight: '700', color: colors.ink },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 },
  groupHead: { fontFamily: font.family, fontSize: 12, fontWeight: '700', color: colors.ink, textTransform: 'uppercase', letterSpacing: 0.4 },
  nsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6, borderLeftWidth: 3, borderLeftColor: 'transparent' },
  star: { width: 22, alignItems: 'center', paddingTop: 1 },
  addTo: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6 },
  addBox: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space.md },
});
