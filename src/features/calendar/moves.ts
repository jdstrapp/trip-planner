// Calendar drags become ordinary saves: move (new start, same length), resize (new end),
// or move to another day (same times). Stays and multi-day entries never move this way.
import type { Entry, EntryPayload } from '@/data/models';
import { localSpan, minToHhmm, rangeOnStartDay } from '@/domain/alerts';
import { addDays, daysBetween } from '@/domain/dates';
import { draftToPayload, entryToDraft, type DraftContext } from '@/features/entries/draft';
import { reorderPayloads, unschedulePayloads } from '@/features/plan/reorder';

export type Move =
  | { kind: 'time'; startMin: number }
  | { kind: 'resize'; endMin: number }
  | { kind: 'day'; date: string }
  /** A stay's planned arrival or departure time (dates and nights never change by dragging). */
  | { kind: 'stay'; role: 'arrive' | 'leave'; startMin: number }
  /** Dropped on Week's All day row: the times go, the entry stays on that day (V1.2). */
  | { kind: 'allDay'; date: string; placeId: string | null }
  /** Dropped on Not scheduled: the date and times go (V1.2). */
  | { kind: 'unschedule' };

export type MoveResult = { apply: EntryPayload; undo: EntryPayload } | { error: string };

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export function canDrag(e: Entry): boolean {
  if (e.stay || e.archived_at) return false;
  const span = localSpan(e);
  return !!span && (span.endDate === null || span.endDate === span.startDate);
}

export function canResize(e: Entry): boolean {
  return canDrag(e) && !e.transport;
}

export function movePayloads(e: Entry, move: Move, ctx: DraftContext): MoveResult {
  if (move.kind === 'unschedule') return unschedulePayloads(e, ctx);
  if (move.kind === 'allDay') return reorderPayloads(e, { date: move.date, placeId: move.placeId }, '', ctx);
  if (move.kind === 'stay') {
    if (!e.stay || e.archived_at) return { error: 'This stay cannot be changed here. Open it to check.' };
    if (move.startMin < 0 || move.startMin >= 1440) return { error: 'Keep the time within the day.' };
    const original = entryToDraft(e, ctx);
    const d = structuredClone(original);
    d.stay![move.role === 'arrive' ? 'planned_arrival_time' : 'planned_departure_time'] = minToHhmm(move.startMin);
    const apply = draftToPayload(d, ctx, original);
    if (!apply.ok) return { error: Object.values(apply.errors)[0] ?? 'This change could not be saved.' };
    const undo = draftToPayload(original, ctx);
    if (!undo.ok) return { error: 'This entry has a value that needs fixing first. Open it to check.' };
    return { apply: apply.payload, undo: undo.payload };
  }
  if (!canDrag(e)) return { error: 'Stays and entries spanning several days cannot be dragged. Open the entry to change its dates.' };
  const span = localSpan(e)!;
  const r = rangeOnStartDay(span);
  const original = entryToDraft(e, ctx);
  const d = structuredClone(original);

  if (e.transport && d.transport) {
    const t = d.transport;
    if (move.kind === 'resize') return { error: 'Arrival times come from the provider. Open the entry to change them.' };
    if (move.kind === 'time') {
      const delta = move.startMin - toMin(t.dep_time);
      const arr = t.arr_time ? toMin(t.arr_time) + delta : null;
      if (move.startMin < 0 || move.startMin >= 1440 || (arr !== null && (arr < 0 || arr >= 1440))) return { error: 'That would move it past midnight. Open the entry to change its dates.' };
      t.dep_time = minToHhmm(move.startMin);
      if (arr !== null) t.arr_time = minToHhmm(arr);
    } else {
      const shift = daysBetween(t.dep_date, move.date);
      t.dep_date = move.date;
      if (t.arr_date) t.arr_date = addDays(t.arr_date, shift);
    }
  } else if (move.kind === 'time') {
    const len = r.e - r.s;
    if (move.startMin < 0 || move.startMin + (d.end_time ? len : 0) > 1440) return { error: 'That would move it past midnight. Open the entry to change its dates.' };
    d.start_time = minToHhmm(move.startMin);
    if (d.end_time) {
      d.end_time = minToHhmm(Math.min(1439, move.startMin + len));
      d.end_date = '';
    }
  } else if (move.kind === 'resize') {
    if (move.endMin <= r.s) return { error: 'The end must be after the start.' };
    d.end_time = minToHhmm(Math.min(1439, move.endMin));
    d.end_date = '';
  } else {
    d.date = move.date;
  }

  const apply = draftToPayload(d, ctx, original);
  if (!apply.ok) return { error: Object.values(apply.errors)[0] ?? 'This change could not be saved.' };
  const undo = draftToPayload(original, ctx);
  if (!undo.ok) return { error: 'This entry has a value that needs fixing first. Open it to check.' };
  return { apply: apply.payload, undo: undo.payload };
}
