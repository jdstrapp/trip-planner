// Drag to reorder in the Itinerary (change P): drag a timed entry up or down, or a Not scheduled
// item onto a day; on the drop a small prompt asks for the new time. Web only (pointer events).
// With a mouse the whole row drags; on a touch screen only the six-dot handle does, so the page
// still scrolls with a finger.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { Floating } from '@/components/Floating';
import { DragHandle, dragAllowed } from '@/components/DragHandle';
import { TimeField } from '@/components/TimeField';
import { useMealPicks } from '@/data/hooks';
import { Button, Dialog } from '@/components/ui';
import type { Entry } from '@/data/models';
import { minToHhmm } from '@/domain/alerts';
import { parseTypedTime, type TimeFormat } from '@/domain/time';
import { minutesText } from '@/features/calendar/parts';
import { colors, dense, font, touchTarget } from '@/theme/tokens';
import { dayLong } from './itineraryRules';
import { canReorder, canUnschedule, lengthOf, suggestStart, type DropSpot } from './reorder';

/** The gap a drop lands in: the end of the row above and the start of the row below. */
export type Gap = { prev: number | null; next: number | null };
/** Where the drop line shows: either side of a row, or one fixed side of a band. */
export type LineAt = 'split' | 'top' | 'bottom' | 'fill';
type Over = { key: string; half: 'top' | 'bottom' };
type Hit = Over & { spot: DropSpot };

export type DragApi = {
  enabled: boolean;
  draggingId: string | null;
  over: Over | null;
  start: (ev: PointerLike, e: Entry) => void;
};
type PointerLike = { nativeEvent: { clientX: number; clientY: number; button?: number }; preventDefault?: () => void };

const PREFIX = 'itdrop~';
const n = (v: number | null) => (v === null ? 'x' : String(v));
const num = (s: string) => (s === 'x' ? null : Number(s));

/** Week and Month day cells: dropping there plans the entry on that day ('' place = none). */
const CAL = /^(?:wkdrop|caldrop)-(\d{4}-\d{2}-\d{2})$/;

/** A place's Not scheduled list: dropping there takes the date and times away (V1.2). */
export const NS_DROP = 'nsdrop~';
/** The key a Not scheduled list is highlighted by while an entry is over it. */
export const nsKey = (placeId: string | null) => `ns:${placeId ?? ''}`;

function hitAt(x: number, y: number, placeOf?: (date: string) => string | null | undefined): Hit | null {
  const el = document.elementFromPoint(x, y)?.closest(`[id^="${PREFIX}"],[id^="wkdrop-"],[id^="caldrop-"],[id^="${NS_DROP}"]`);
  if (!el) return null;
  // An empty date means Not scheduled.
  if (el.id.startsWith(NS_DROP)) {
    const place = el.id.slice(NS_DROP.length) || null;
    return { key: nsKey(place), half: 'top', spot: { date: '', placeId: place, prevEnd: null, nextStart: null } };
  }
  const cal = CAL.exec(el.id);
  if (cal) {
    const place = placeOf?.(cal[1]);
    // Only a day of the trip takes a drop.
    return place === undefined ? null : { key: `cal:${cal[1]}`, half: 'top', spot: { date: cal[1], placeId: place, prevEnd: null, nextStart: null } };
  }
  const [, key, date, place, bp, bn, ap, an] = el.id.split('~');
  const r = el.getBoundingClientRect();
  const half = y < r.top + r.height / 2 ? 'top' : 'bottom';
  const g = half === 'top' ? { prev: num(bp), next: num(bn) } : { prev: num(ap), next: num(an) };
  return { key, half, spot: { date, placeId: place || null, prevEnd: g.prev, nextStart: g.next } };
}

/** Holds the drag; the ghost label follows the pointer without re-drawing the whole page. */
export function useItineraryDrag(onDrop: (e: Entry, spot: DropSpot) => void, placeOf?: (date: string) => string | null | undefined, allowed = true): DragApi & { ghost: ReactNode } {
  const enabled = Platform.OS === 'web' && allowed;
  const [drag, setDrag] = useState<{ id: string; over: Over | null } | null>(null);
  const ghostSet = useRef<((g: GhostState | null) => void) | null>(null);
  const bind = useCallback((f: ((g: GhostState | null) => void) | null) => {
    ghostSet.current = f;
  }, []);
  const dropRef = useRef(onDrop);
  useEffect(() => {
    dropRef.current = onDrop;
  }, [onDrop]);

  const start = (ev: PointerLike, entry: Entry) => {
    if (!enabled || (ev.nativeEvent.button ?? 0) !== 0) return;
    ev.preventDefault?.();
    const x0 = ev.nativeEvent.clientX;
    const y0 = ev.nativeEvent.clientY;
    let moved = false;
    let hit: Hit | null = null;
    let shown = false;
    const move = (pe: PointerEvent) => {
      if (!moved && Math.hypot(pe.clientX - x0, pe.clientY - y0) <= 6) return;
      moved = true;
      const h = hitAt(pe.clientX, pe.clientY, placeOf);
      if (!shown || h?.key !== hit?.key || h?.half !== hit?.half) setDrag({ id: entry.id, over: h ? { key: h.key, half: h.half } : null });
      shown = true;
      hit = h;
      ghostSet.current?.({ x: pe.clientX, y: pe.clientY, title: entry.title, where: !h ? 'Drop between two plans, or on a day' : h.spot.date ? `To ${dayLong(h.spot.date)}: choose a time` : canUnschedule(entry) ? 'To Not scheduled' : 'Already not scheduled' });
    };
    const finish = (drop: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      setDrag(null);
      ghostSet.current?.(null);
      if (!moved) return;
      // The click that ends a drag must not also open the entry.
      const swallow = (ce: MouseEvent) => {
        ce.stopPropagation();
        ce.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
      if (drop && hit) dropRef.current(entry, hit.spot);
    };
    const up = () => finish(true);
    // The browser took the gesture (for example to scroll): drop nothing.
    const cancel = () => finish(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  return { enabled, draggingId: drag?.id ?? null, over: drag?.over ?? null, start, ghost: enabled ? <Ghost bind={bind} /> : null };
}

type GhostState = { x: number; y: number; title: string; where: string };

function Ghost({ bind }: { bind: (f: ((g: GhostState | null) => void) | null) => void }) {
  const [g, setG] = useState<GhostState | null>(null);
  useEffect(() => {
    bind(setG);
    return () => bind(null);
  }, [bind]);
  if (!g) return null;
  return (
    <Floating>
      <View pointerEvents="none" style={[ghost, { left: g.x + 12, top: g.y + 8 }]}>
        <Text style={styles.ghostTitle} numberOfLines={1}>
          {g.title}
        </Text>
        <Text style={styles.ghostWhere}>{g.where}</Text>
      </View>
    </Floating>
  );
}

/**
 * A place in a day where an entry can be dropped. Over its top half the drop goes in `before`,
 * over its bottom half in `after` (the same gap for a band or a travel line).
 */
export function DropTarget({
  drag,
  id,
  date,
  placeId,
  before,
  after = before,
  line,
  children,
}: {
  drag: DragApi;
  id: string;
  date: string;
  placeId: string | null;
  before: Gap;
  after?: Gap;
  line: LineAt;
  children: ReactNode;
}) {
  if (!drag.enabled) return <>{children}</>;
  const on = drag.draggingId && drag.over?.key === id ? drag.over.half : null;
  const side = !on ? null : line === 'split' ? on : line;
  return (
    <View nativeID={`${PREFIX}${id}~${date}~${placeId ?? ''}~${n(before.prev)}~${n(before.next)}~${n(after.prev)}~${n(after.next)}`} style={[styles.target, side === 'fill' && styles.fill]}>
      {children}
      {side === 'top' || side === 'bottom' ? <View pointerEvents="none" style={[styles.line, side === 'top' ? { top: -2 } : { bottom: -2 }]} /> : null}
    </View>
  );
}

/** Wraps a row that can be dragged: the whole row with a mouse, the handle with a finger. */
export function Draggable({ drag, entry, children }: { drag: DragApi; entry: Entry; children: ReactNode }) {
  if (!drag.enabled || !canReorder(entry)) return <>{children}</>;
  return (
    <View onPointerDown={(e) => dragAllowed(e) && drag.start(e, entry)} style={[styles.drag, !dense && styles.dragTouch, drag.draggingId === entry.id && { opacity: 0.45 }]}>
      {/* With a mouse a thin strip over the row's edge; for a finger its own 44 px column. */}
      <DragHandle label={`Drag ${entry.title} to another time`} style={dense ? styles.handle : styles.handleTouch} />
      {dense ? children : <View style={styles.rowTouch}>{children}</View>}
    </View>
  );
}

/** The prompt after a drop: the day, a suggested time (changeable), or no time at all. */
export function TimePrompt({
  pending,
  format,
  onCancel,
  onMove,
}: {
  pending: { entry: Entry; spot: DropSpot } | null;
  format: TimeFormat;
  onCancel: () => void;
  onMove: (e: Entry, spot: DropSpot, time: string) => void;
}) {
  const [time, setTime] = useState('');
  const meals = useMealPicks();
  const [err, setErr] = useState<string | undefined>();
  const key = pending ? `${pending.entry.id}|${pending.spot.date}|${pending.spot.prevEnd}|${pending.spot.nextStart}` : '';
  const [shownFor, setShownFor] = useState('');
  if (pending && shownFor !== key) {
    setShownFor(key);
    setTime(minToHhmm(suggestStart(pending.spot)));
    setErr(undefined);
  }
  if (!pending) return null;
  const { entry, spot } = pending;
  const len = lengthOf(entry);
  const between =
    spot.prevEnd !== null && spot.nextStart !== null
      ? `Between ${minutesText(spot.prevEnd, format)} and ${minutesText(spot.nextStart, format)}.`
      : spot.prevEnd !== null
        ? `After ${minutesText(spot.prevEnd, format)}.`
        : spot.nextStart !== null
          ? `Before ${minutesText(spot.nextStart, format)}.`
          : '';
  const move = () => {
    if (parseTypedTime(time) === null || !time.trim()) {
      setErr('Enter a time such as 15:30 or 3:30 pm, or choose No time.');
      return;
    }
    onMove(entry, spot, time);
  };
  return (
    <Dialog
      visible
      title={`Move to ${dayLong(spot.date)}`}
      onClose={onCancel}
      width={420}
      footer={
        <>
          <Button label="Cancel" variant="secondary" compact onPress={onCancel} />
          <Button label="No time" variant="secondary" compact onPress={() => onMove(entry, spot, '')} />
          <Button label="Move" compact onPress={move} />
        </>
      }
    >
      <Text style={styles.body}>
        {entry.title}
        {between ? ` · ${between}` : ''}
      </Text>
      <TimeField label="Start time" quick={meals} value={time} onChange={(v) => { setTime(v); setErr(undefined); }} format={format} error={err} />
      <Text style={styles.hint}>
        {len !== null ? `It keeps its length (${len} min). ` : ''}No time puts it under All day on that date.
      </Text>
    </Dialog>
  );
}

// Follows the pointer during a drag; React Native's types do not list fixed positioning.
const ghost = {
  position: 'fixed',
  zIndex: 1000,
  maxWidth: 260,
  paddingHorizontal: 10,
  paddingVertical: 6,
  borderRadius: 8,
  backgroundColor: colors.card,
  borderWidth: 2,
  borderColor: colors.accent,
  shadowColor: '#000',
  shadowOpacity: 0.2,
  shadowRadius: 10,
} as unknown as ViewStyle;

const styles = StyleSheet.create({
  target: { position: 'relative' },
  fill: { backgroundColor: colors.accentTint, borderRadius: 6 },
  line: { position: 'absolute', left: 0, right: 0, height: 3, borderRadius: 2, backgroundColor: colors.accent, zIndex: 2 },
  // @ts-expect-error web-only cursor and selection
  drag: { position: 'relative', cursor: 'grab', userSelect: 'none' },
  handle: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 11, zIndex: 1 },
  dragTouch: { flexDirection: 'row', alignItems: 'stretch' },
  handleTouch: { width: touchTarget, minHeight: touchTarget },
  rowTouch: { flex: 1, minWidth: 0 },
  ghostTitle: { fontFamily: font.family, fontSize: 13, fontWeight: '700', color: colors.ink },
  ghostWhere: { fontFamily: font.family, fontSize: 12, color: colors.accent, fontWeight: '600' },
  body: { fontFamily: font.family, fontSize: 14, color: colors.ink },
  hint: { fontFamily: font.family, fontSize: 12.5, color: colors.mute },
});
