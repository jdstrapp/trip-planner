// Pieces shared by the planning views (Overview, place, day, List).
import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { AiDot, IconButton } from '@/components/ui';
import type { Entry, Place, Trip, TripDay } from '@/data/models';
import type { DayIssue, QuickFix } from '@/domain/alerts';
import { groupEntries } from '@/domain/entryTypes';
import type { TimeFormat } from '@/domain/time';
import { EntryRow } from '@/features/entries/EntryList';
import type { Scope } from '@/features/trip/Sidebar';
import { colors, font, grey, space, teal } from '@/theme/tokens';

/** Everything a planning view needs; the trip screen owns the state. */
export type PlanProps = {
  trip: Trip;
  places: Place[];
  days: TripDay[];
  /** All entries of the trip, archived included; each view filters. */
  entries: Entry[];
  format: TimeFormat;
  today: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onScope: (s: Scope) => void;
  /** Collapsed state of groups, remembered while the app is open. */
  closed: Record<string, boolean>;
  onToggle: (key: string, closedNow: boolean) => void;
  onFix: (fix: QuickFix) => void;
  onAdd: () => void;
  /** "Find all on the map": pins for entries without one (the whole trip, or one place). */
  onFindPins?: (placeId?: string) => void;
  /** Progress while finding pins ("3 of 12"), else null. */
  findingPins?: string | null;
};

/** Entry groups (Stay, Getting around, …) with collapsible headings. */
export function CollapsibleGroups({
  entries,
  keyPrefix,
  defaultClosed = false,
  closed,
  onToggle,
  selectedId,
  onSelect,
  format,
  dayDates,
  hideIdeaBadge,
  rowExtras,
  closedSummary,
}: {
  entries: Entry[];
  keyPrefix: string;
  defaultClosed?: boolean | ((heading: string, list: Entry[]) => boolean);
  closed: Record<string, boolean>;
  onToggle: (key: string, closedNow: boolean) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  format: TimeFormat;
  dayDates?: Map<string, string>;
  hideIdeaBadge?: boolean;
  rowExtras?: (e: Entry) => { whenLabel?: string; warn?: string };
  closedSummary?: (heading: string, list: Entry[]) => string | undefined;
}) {
  return (
    <View style={{ gap: space.md }}>
      {groupEntries(entries).map((g) => {
        const key = keyPrefix + g.heading;
        const def = typeof defaultClosed === 'function' ? defaultClosed(g.heading, g.entries) : defaultClosed;
        const shut = closed[key] ?? def;
        const ideaOnly = hideIdeaBadge ?? g.entries.every((e) => (e.stage === 'idea' || e.stage === 'shortlisted') && !e.archived_at);
        const summary = shut ? closedSummary?.(g.heading, g.entries) : undefined;
        return (
          <View key={g.heading} style={{ gap: space.xs }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: !shut }}
              accessibilityLabel={`${g.heading}, ${g.entries.length}`}
              onPress={() => onToggle(key, !shut)}
              style={styles.groupHead}
            >
              <Text style={styles.caret}>{shut ? '▸' : '▾'}</Text>
              <Text accessibilityRole="header" style={styles.groupTitle}>
                {g.heading}
              </Text>
              {summary ? (
                <Text style={styles.summary} numberOfLines={1}>
                  {summary}
                </Text>
              ) : (
                <Text style={styles.count}>{g.entries.length}</Text>
              )}
            </Pressable>
            {shut ? null : (
              <View style={styles.group}>
                {g.entries.map((e) => (
                  <EntryRow
                    key={e.id}
                    entry={e}
                    selected={e.id === selectedId}
                    onPress={() => onSelect(e.id)}
                    format={format}
                    dayDate={e.day_id ? dayDates?.get(e.day_id) : undefined}
                    hideIdeaBadge={ideaOnly}
                    {...rowExtras?.(e)}
                  />
                ))}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

/** One alert line: text plus Fix (overlaps), Open, or Add. */
export function IssueLine({
  issue,
  fixes,
  onFix,
  onOpen,
  onDay,
  onAdd,
  prefix,
}: {
  issue: DayIssue;
  fixes?: QuickFix[];
  onFix?: (f: QuickFix) => void;
  onOpen?: (id: string) => void;
  onDay?: () => void;
  onAdd?: () => void;
  prefix?: string;
}) {
  return (
    <View accessibilityRole="alert" style={[styles.issue, issue.kind === 'night' && styles.issueNight]}>
      <Text style={styles.issueIcon}>!</Text>
      <Text style={styles.issueText}>
        {prefix ? `${prefix}: ` : ''}
        {issue.text}
      </Text>
      {onDay ? <LinkButton label="Go to day" onPress={onDay} /> : null}
      {issue.kind === 'overlap' && fixes?.length && onFix ? (
        <FixMenu fixes={fixes} onFix={onFix} />
      ) : issue.kind === 'overlap' && onOpen ? (
        <LinkButton label="Open" onPress={() => onOpen(issue.a.id)} />
      ) : !onDay && onAdd ? (
        <LinkButton label="Add" onPress={onAdd} />
      ) : null}
    </View>
  );
}

function FixMenu({ fixes, onFix }: { fixes: QuickFix[]; onFix: (f: QuickFix) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <LinkButton label="Fix ▾" onPress={() => setOpen(true)} hint="Shows ways to resolve this overlap" />
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityLabel="Close list" style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.menu} onPress={() => undefined} accessibilityRole="menu">
            <Text style={styles.menuTitle}>Fix overlap</Text>
            {fixes.map((f) => (
              <Pressable
                key={f.label}
                accessibilityRole="menuitem"
                onPress={() => {
                  setOpen(false);
                  onFix(f);
                }}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.menuItem, hovered && { backgroundColor: colors.sel }]}
              >
                <Text style={styles.menuText}>{f.label}</Text>
              </Pressable>
            ))}
            <Text style={styles.menuNote}>Booked entries and tour nights are never moved. You can undo any fix.</Text>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

export function LinkButton({ label, onPress, hint }: { label: string; onPress: () => void; hint?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      hitSlop={8}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.link, hovered && { backgroundColor: colors.hover }]}
    >
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

/** Scope chip for List (and later Calendar): shows the place or day, × returns to the whole trip. */
export function ScopeChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Showing ${label}. Show the whole trip`} onPress={onClear} style={styles.scopeChip}>
      <Text style={styles.scopeText}>{label}</Text>
      <Text style={styles.scopeX}>×</Text>
    </Pressable>
  );
}

export function Card({ title, children, flex = 1 }: { title?: string; children: ReactNode; flex?: number }) {
  return (
    <View style={[styles.card, { flex }]}>
      {title ? (
        <Text accessibilityRole="header" style={styles.cardTitle}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

export function SectionHead({ title, count, right }: { title: string; count?: number; right?: ReactNode }) {
  return (
    <View style={styles.sectionHead}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
        {count !== undefined ? <Text style={styles.count}>  {count}</Text> : null}
      </Text>
      {right}
    </View>
  );
}

export function ReviewDot({ on }: { on: boolean }) {
  return on ? <AiDot /> : null;
}

/** Short message at the bottom of the screen, with an optional Undo. */
export function Toast({ message, onUndo, onDone }: { message: string | null; onUndo?: () => void; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDone, 8000);
    return () => clearTimeout(t);
  }, [message, onDone]);
  if (!message) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.toast}>
      <Text style={styles.toastText}>{message}</Text>
      {onUndo ? (
        <Pressable accessibilityRole="button" onPress={onUndo} style={styles.toastBtn}>
          <Text style={styles.toastUndo}>Undo</Text>
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDone} style={styles.toastBtn}>
        <Text style={styles.toastX}>×</Text>
      </Pressable>
    </View>
  );
}

export const planStyles = StyleSheet.create({
  title: { fontFamily: font.family, fontSize: 26, fontWeight: '700', color: colors.ink },
  sub: { fontFamily: font.family, fontSize: 14, color: colors.mute },
  quiet: { fontFamily: font.family, fontSize: 14, color: colors.mute, paddingVertical: space.sm },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, flexWrap: 'wrap' },
  cards: { flexDirection: 'row', gap: space.md, flexWrap: 'wrap' },
});

const styles = StyleSheet.create({
  dayNav: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 },
  caret: { fontSize: 12, color: colors.mute, width: 12 },
  groupTitle: { fontFamily: font.family, fontSize: 13, fontWeight: '700', color: colors.ink },
  count: { fontFamily: font.family, fontSize: 13, color: colors.mute, fontWeight: '400' },
  summary: { fontFamily: font.family, fontSize: 13, color: colors.mute, flexShrink: 1 },
  group: { borderWidth: 1, borderColor: colors.line, borderRadius: 8, overflow: 'hidden', borderBottomWidth: 0 },
  issue: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', backgroundColor: colors.amberBg, borderRadius: 8, paddingHorizontal: space.md, paddingVertical: 6, minHeight: 40 },
  issueNight: { backgroundColor: colors.redBg },
  issueIcon: { fontFamily: font.family, fontWeight: '800', color: colors.amber, width: 12, textAlign: 'center' },
  issueText: { fontFamily: font.family, fontSize: 14, color: colors.ink, flex: 1, minWidth: 160 },
  link: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 6 },
  linkText: { fontFamily: font.family, fontSize: 14, fontWeight: '600', color: colors.accent },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.15)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  menu: { width: '100%', maxWidth: 420, backgroundColor: colors.card, borderRadius: 10, borderWidth: 1, borderColor: colors.line, paddingVertical: space.sm },
  menuTitle: { fontFamily: font.family, fontSize: 12, fontWeight: '700', color: colors.mute, paddingHorizontal: space.md, paddingBottom: space.xs, textTransform: 'uppercase' },
  menuItem: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.md },
  menuText: { fontFamily: font.family, fontSize: 15, color: colors.ink },
  menuNote: { fontFamily: font.family, fontSize: 12, color: colors.mute, paddingHorizontal: space.md, paddingTop: space.sm },
  scopeChip: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 32, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.accentTint },
  scopeText: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.accent },
  scopeX: { fontSize: 16, color: colors.accent },
  card: { minWidth: 240, borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: space.lg, gap: space.sm, backgroundColor: colors.card },
  cardTitle: { fontFamily: font.family, fontSize: 13, fontWeight: '700', color: colors.mute, textTransform: 'uppercase', letterSpacing: 0.4 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  sectionTitle: { fontFamily: font.family, fontSize: 16, fontWeight: '700', color: colors.ink },
  toast: { position: 'absolute', left: space.lg, right: space.lg, bottom: space.lg, alignSelf: 'center', maxWidth: 560, flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: grey[900], borderRadius: 10, paddingLeft: space.lg, paddingRight: space.xs, paddingVertical: space.xs, minHeight: 48 },
  toastText: { fontFamily: font.family, fontSize: 14, color: grey[50], flex: 1 },
  toastBtn: { minHeight: 40, minWidth: 40, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.sm },
  toastUndo: { fontFamily: font.family, fontSize: 14, fontWeight: '700', color: teal[200] },
  toastX: { fontSize: 20, color: grey[300] },
});

/**
 * « ‹ › » for a single day, as on the calendar (owner change, Dec 10, 2026): first day of the
 * trip, previous day, next day, last day of the trip. Used by the List and the day page.
 */
export function DayNav({ days, day, onScope }: { days: TripDay[]; day: TripDay; onScope: (s: Scope) => void }) {
  const idx = days.findIndex((d) => d.id === day.id);
  const go = (i: number) => {
    const d = days[i];
    if (d && d.id !== day.id) onScope({ kind: 'day', id: d.id });
  };
  const atStart = idx <= 0;
  const atEnd = idx >= days.length - 1;
  return (
    <View style={styles.dayNav}>
      <IconButton label="First day of the trip" icon="first" disabled={atStart} onPress={() => go(0)} />
      <IconButton label="Previous day" icon="chevronLeft" disabled={atStart} onPress={() => go(idx - 1)} />
      <IconButton label="Next day" icon="chevronRight" disabled={atEnd} onPress={() => go(idx + 1)} />
      <IconButton label="Last day of the trip" icon="last" disabled={atEnd} onPress={() => go(days.length - 1)} />
    </View>
  );
}
