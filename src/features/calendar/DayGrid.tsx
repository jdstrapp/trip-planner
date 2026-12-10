// Day view: All day band, hour-by-hour daytime timeline, Night band (05-feature-specification §8).
// Drag a timed entry to move it, drag its bottom edge to resize, click an empty time to add.
// Moves snap to 15 minutes and are saved through the normal save, with Undo.
import { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Entry } from '@/data/models';
import { overlapsFor } from '@/domain/alerts';
import { allDayItems, calEvents, DAY_END, DAY_START, layoutColumns, nightOf, snap, snapDelta } from '@/domain/calendar';
import { canDrag, canResize } from '@/features/calendar/moves';
import { calColors, colors, font, space } from '@/theme/tokens';
import { Icon } from '@/components/Icon';
import { AllDayChip, entryIcon, minutesText, NightChip, statusMark, toneStyle, type CalendarProps } from './parts';

const HOUR = 48;
const PX = HOUR / 60;
const GUTTER = 64;

type Drag = { id: string; kind: 'move' | 'resize'; s: number; e: number } | null;

type PointerLike = { nativeEvent: { clientY: number }; stopPropagation?: () => void; preventDefault?: () => void };

export function DayGrid(p: CalendarProps) {
  const { date, entries, format } = p;
  const [drag, setDrag] = useState<Drag>(null);
  const [early, setEarly] = useState(false);
  // Set while an entry is pressed, so releasing it never also counts as a click on the empty timeline.
  const pressing = useRef(false);
  const events = calEvents(date, entries, p.filters);
  const laid = layoutColumns(events);
  // The timeline starts at 6:00, or at the hour of an earlier entry; "Show early hours" opens 0:00–6:00.
  const firstMin = events.length ? Math.min(...events.map((x) => x.s)) : DAY_START;
  const base = early ? 0 : Math.min(DAY_START, Math.floor(firstMin / 60) * 60);
  const hours = Array.from({ length: (1440 - base) / 60 }, (_, i) => base / 60 + i);
  const allDay = allDayItems(date, { days: p.days, places: p.places, entries, today: p.today, defaultZone: p.trip.home_time_zone }, p.filters);
  const night = nightOf(date, p.days, entries);
  const inTrip = p.days.some((d) => d.date === date);
  const web = Platform.OS === 'web';

  /** Tracks a pointer drag on the window; a tiny movement counts as a click. */
  const startDrag = (e: PointerLike, entry: Entry, kind: 'move' | 'resize', s0: number, e0: number, role?: 'arrive' | 'leave') => {
    e.stopPropagation?.();
    e.preventDefault?.();
    pressing.current = true;
    const y0 = e.nativeEvent.clientY;
    let moved = false;
    let cur = { s: s0, e: e0 };
    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - y0;
      if (Math.abs(dy) > 4) moved = true;
      if (!moved) return;
      const delta = snapDelta(dy, PX); // snap the change, not the position
      cur = kind === 'move' ? { s: Math.max(base, Math.min(1440 - (e0 - s0), s0 + delta)), e: 0 } : { s: s0, e: Math.max(s0 + 15, Math.min(1440, snap(e0 + delta))) };
      if (kind === 'move') cur.e = cur.s + (e0 - s0);
      setDrag({ id: entry.id, kind, ...cur });
    };
    const finish = (drop: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      setDrag(null);
      pressing.current = false;
      if (!drop || !moved) return; // a plain click: the button's onPress selects it
      if (kind === 'move' && cur.s !== s0) p.onMove(entry, role ? { kind: 'stay', role, startMin: cur.s } : { kind: 'time', startMin: cur.s });
      else if (kind === 'resize' && cur.e !== e0) p.onMove(entry, { kind: 'resize', endMin: cur.e });
    };
    const up = () => finish(true);
    // The browser took the gesture (for example to scroll): change nothing.
    const cancel = () => finish(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  const addAt = (e: PointerLike & { currentTarget?: unknown; target?: unknown }) => {
    // Only a click on the empty timeline itself adds: never one that lands on (or started on) an entry.
    if (!inTrip || pressing.current || e.target !== e.currentTarget) return;
    const el = e.currentTarget as HTMLElement | undefined;
    const top = el?.getBoundingClientRect?.().top ?? 0;
    const m = Math.max(base, Math.min(1425, base + snap((e.nativeEvent.clientY - top) / PX - 7)));
    p.onAddAt(date, minutesText(m, '24h'));
  };

  return (
    <View style={{ gap: space.sm }}>
      <View style={[styles.band, { backgroundColor: colors.hover }]}>
        <Text style={styles.bandLabel}>All day</Text>
        <View style={styles.bandItems}>
          {allDay.length ? (
            allDay.map((x, i) => <AllDayChip key={i} item={x} format={format} selectedId={p.selectedId} onSelect={p.onSelect} onOpenDay={p.onOpenDay} />)
          ) : (
            <Text style={styles.quiet}>No deadlines, alerts or entries without a time</Text>
          )}
        </View>
      </View>

      {base > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => setEarly(true)} style={styles.earlyBtn}>
          <Text style={styles.earlyText}>Show early hours ({minutesText(0, format)}–{minutesText(base, format)})</Text>
        </Pressable>
      ) : early ? (
        <Pressable accessibilityRole="button" onPress={() => setEarly(false)} style={styles.earlyBtn}>
          <Text style={styles.earlyText}>Hide early hours</Text>
        </Pressable>
      ) : null}
      <View
        style={[styles.timeline, { height: (1440 - base) * PX }]}
        accessibilityLabel={inTrip ? 'Timeline. Click an empty time to add an entry there.' : 'Timeline'}
        onPointerUp={web ? addAt : undefined}
      >
        {base < DAY_START ? <View pointerEvents="none" style={[styles.shade, { top: 0, height: (DAY_START - base) * PX, backgroundColor: calColors.moon }]} /> : null}
        <View pointerEvents="none" style={[styles.shade, { top: (DAY_START - base) * PX, height: (DAY_END - DAY_START) * PX, backgroundColor: calColors.sun }]} />
        <View pointerEvents="none" style={[styles.shade, { top: (DAY_END - base) * PX, height: (1440 - DAY_END) * PX, backgroundColor: calColors.moon }]} />
        {hours.map((h) => (
          <View key={h} pointerEvents="none" style={[styles.hour, { top: (h * 60 - base) * PX }]}>
            <Text style={styles.hourText}>{h * 60 > base ? minutesText(h * 60, format) : ''}</Text>
          </View>
        ))}
        <View pointerEvents="box-none" style={styles.layer}>
        {laid.map(({ ev, col, cols }) => {
          const d = drag?.id === ev.entry.id ? drag : null;
          const s = d ? d.s : ev.s;
          const en = d ? d.e : ev.e;
          const movable = ev.movable && (ev.stay ? !ev.entry.archived_at : canDrag(ev.entry));
          const resizable = movable && !ev.stay && canResize(ev.entry);
          const tone = toneStyle(ev.entry);
          const mark = statusMark(ev.entry);
          const clash = !ev.entry.stay && overlapsFor(ev.entry, entries).length > 0;
          const selected = ev.entry.id === p.selectedId;
          const stayText = ev.stay ? (ev.stay.notSet ? ` · planned ${ev.stay.role === 'arrive' ? 'arrival' : 'departure'} not set` : ev.stay.note ? ` · ${ev.stay.note}` : '') : '';
          const label = `${ev.label ? `${ev.label} ` : ''}${minutesText(s, format)}${ev.label ? '' : `–${minutesText(en, format)}`}${clash ? ' · overlaps' : ''}${stayText}`;
          return (
            <View
              key={`${ev.entry.id}-${ev.label}`}
              style={[
                styles.event,
                {
                  top: (s - base) * PX + 1,
                  height: Math.max(26, (en - s) * PX - 2),
                  left: `${(col / cols) * 100}%`,
                  width: `${100 / cols}%`,
                  backgroundColor: tone.bg,
                  borderColor: clash ? colors.red : tone.border,
                },
                mark?.dashed && !selected ? { borderStyle: 'dashed' } : null,
                selected && styles.selected,
                d && styles.dragging,
                movable && web ? styles.grab : null,
              ]}
              onPointerDown={web && movable ? (e) => startDrag(e, ev.entry, 'move', ev.s, ev.e, ev.stay?.role) : undefined}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${ev.entry.title}, ${label}${movable ? '. Drag to move' : ''}`}
                onPress={() => p.onSelect(ev.entry.id)}
                style={[styles.eventInner, movable && web ? styles.grab : null]}
              >
                <View style={styles.eventLine}>
                  <Icon name={entryIcon(ev.entry)} size={12} color={tone.ink} strokeWidth={2} />
                  <Text style={[styles.eventTitle, { color: tone.ink }]} numberOfLines={1}>
                    {ev.entry.title}
                    {ev.entry.transport?.destination ? ` → ${ev.entry.transport.destination}` : ''}
                  </Text>
                  {mark ? <Icon name={mark.icon} size={12} color={tone.ink} strokeWidth={2.2} /> : null}
                  {mark ? <Text style={[styles.eventMark, { color: tone.ink }]}>{mark.word}</Text> : null}
                </View>
                <Text style={[styles.eventTime, { color: tone.ink }]} numberOfLines={2}>
                  {label}
                </Text>
              </Pressable>
              {resizable && web ? (
                <View
                  accessibilityLabel={`Drag to change when ${ev.entry.title} ends`}
                  style={styles.resize}
                  onPointerDown={(e) => startDrag(e, ev.entry, 'resize', ev.s, ev.e)}
                />
              ) : null}
            </View>
          );
        })}
        </View>
      </View>

      <View style={[styles.band, { backgroundColor: night.kind === 'missing' ? calColors.missing.bg : calColors.moon }, night.kind === 'missing' && styles.missingBand]}>
        <Text style={[styles.bandLabel, { color: calColors.moonInk }]}>Night</Text>
        <View style={styles.bandItems}>
          {night.kind === 'outside' ? <Text style={styles.quiet}>Outside the trip</Text> : <NightChip night={night} date={date} selectedId={p.selectedId} onSelect={p.onSelect} onOpenDay={p.onOpenDay} />}
        </View>
      </View>
      {web ? <Text style={styles.quiet}>Drag an entry to move it, or drag its bottom edge to change when it ends (15-minute steps). Click an empty time to add.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  band: { flexDirection: 'row', gap: space.md, borderRadius: 10, padding: space.sm, alignItems: 'flex-start' },
  missingBand: { borderWidth: 2, borderColor: calColors.missing.border },
  bandLabel: { width: 56, fontFamily: font.family, fontSize: 12, fontWeight: '700', color: colors.mute, paddingTop: 6 },
  bandItems: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  earlyBtn: { alignSelf: 'flex-start', paddingVertical: 4 },
  earlyText: { fontFamily: font.family, fontSize: 13, color: colors.accent, fontWeight: '600' },
  quiet: { fontFamily: font.family, fontSize: 12, color: colors.mute, paddingVertical: 6 },
  timeline: { position: 'relative', borderWidth: 1, borderColor: colors.line, borderRadius: 10, overflow: 'hidden' },
  layer: { position: 'absolute', top: 0, bottom: 0, left: GUTTER, right: 4 },
  shade: { position: 'absolute', left: 0, right: 0 },
  hour: { position: 'absolute', left: 0, right: 0, height: HOUR, borderTopWidth: 1, borderTopColor: colors.line },
  hourText: { width: GUTTER - 8, textAlign: 'right', fontFamily: font.family, fontSize: 11, color: colors.mute, marginTop: -7, backgroundColor: 'transparent' },
  event: { position: 'absolute', borderWidth: 1, borderRadius: 6, overflow: 'hidden' },
  selected: { borderColor: colors.accent, borderWidth: 2 },
  eventLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dragging: { opacity: 0.85, zIndex: 10, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8 },
  eventInner: { flex: 1, paddingHorizontal: 6, paddingVertical: 2 },
  // @ts-expect-error web-only cursor and touch handling
  grab: { cursor: 'grab', touchAction: 'none', userSelect: 'none' },
  // Title first (it is what short entries must show), then the time underneath.
  eventTitle: { fontFamily: font.family, fontSize: 12, fontWeight: '700', flexShrink: 1 },
  eventMark: { fontFamily: font.family, fontSize: 11, fontWeight: '700', flexShrink: 0 },
  eventTime: { fontFamily: font.family, fontSize: 11 },
  // @ts-expect-error web-only cursor
  resize: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 8, cursor: 'ns-resize', touchAction: 'none' },
});
