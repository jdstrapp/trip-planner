// Drag to reorder in the Itinerary (change P, Dec 12, 2026). Dropping an entry between two rows
// of a day, or a Not scheduled item onto a day, asks for its new time. The suggested time and the
// save are ordinary deterministic code: the owner always confirms the time before it is saved.
import type { Entry, EntryPayload } from '@/data/models';
import { localSpan, minToHhmm } from '@/domain/alerts';
import { parseTypedTime } from '@/domain/time';
import { draftToPayload, entryToDraft, type DraftContext } from '@/features/entries/draft';
import { stageAfterDateChange, unscheduledDraft } from '@/features/entries/panel';

export type ReorderResult = { apply: EntryPayload; undo: EntryPayload } | { error: string };

/** Where a drop landed: the day, and the end of the row above and the start of the row below. */
export type DropSpot = { date: string; placeId: string | null; prevEnd: number | null; nextStart: number | null };

const DEFAULT_START = 9 * 60;
const STEP = 15;

/**
 * Only plain entries move this way. Stays and journeys keep their own dates (open them to
 * change), an entry in a tour follows its tour, an archived one stays put, and one that spans
 * several days is changed in its details.
 */
export function canReorder(e: Entry): boolean {
  if (e.stay || e.transport || e.parent_entry_id || e.archived_at) return false;
  const span = localSpan(e);
  return !span || span.endDate === null || span.endDate === span.startDate;
}

/** Whether an entry can go back to Not scheduled in one step: a plain entry that has a date. */
export function canUnschedule(e: Entry): boolean {
  return canReorder(e) && (!!e.day_id || !!localSpan(e));
}

/** The save for Remove from schedule, or a drop onto Not scheduled (V1.2, owner Dec 14, 2026). */
export function unschedulePayloads(e: Entry, ctx: DraftContext): ReorderResult {
  if (!canUnschedule(e)) return { error: e.stay || e.transport ? 'Stays and journeys keep their dates. Open the entry to change them.' : 'This entry is not scheduled.' };
  const original = entryToDraft(e, ctx);
  const apply = draftToPayload(unscheduledDraft(original), ctx, original);
  if (!apply.ok) return { error: Object.values(apply.errors)[0] ?? 'This change could not be saved.' };
  const undo = draftToPayload(original, ctx);
  if (!undo.ok) return { error: 'This entry has a value that needs fixing first. Open it to check.' };
  return { apply: apply.payload, undo: undo.payload };
}

/** The entry's length in minutes when it has a start and an end on the same day, else null. */
export function lengthOf(e: Entry): number | null {
  const span = localSpan(e);
  if (!span || span.endMin === null || span.endDate !== span.startDate) return null;
  return span.endMin - span.startMin;
}

/**
 * The time offered in the prompt: just after the row above (rounded up to the next quarter
 * hour), else an hour before the row below, else 09:00. Kept inside the day.
 */
export function suggestStart(spot: Pick<DropSpot, 'prevEnd' | 'nextStart'>): number {
  let t: number;
  if (spot.prevEnd !== null) t = Math.ceil(spot.prevEnd / STEP) * STEP;
  else if (spot.nextStart !== null) t = Math.floor((spot.nextStart - 60) / STEP) * STEP;
  else t = DEFAULT_START;
  return Math.max(0, Math.min(t, 1440 - STEP));
}

/**
 * The save for a drop: the new date and start time, the end moved to keep the same length, and
 * the stage after the date change (a date makes it Planned). `startTime` is what the owner typed
 * ('' = no time: the entry goes to All day). A drop onto a day in another place moves it there.
 */
export function reorderPayloads(e: Entry, spot: Pick<DropSpot, 'date' | 'placeId'>, startTime: string, ctx: DraftContext): ReorderResult {
  if (!canReorder(e)) return { error: 'Stays, journeys and entries in a tour are changed in their details. Open the entry to change its time.' };
  const parsed = parseTypedTime(startTime);
  if (parsed === null) return { error: 'Enter a time such as 15:30 or 3:30 pm.' };
  const original = entryToDraft(e, ctx);
  let d = structuredClone(original);
  const len = lengthOf(e);
  const sameDay = original.date === spot.date;
  d.date = spot.date;
  d.end_date = '';
  if (!sameDay && ctx.zoneOn) d.zone = ctx.zoneOn(spot.date);
  if (spot.placeId && spot.placeId !== d.place_id) d.place_id = spot.placeId;
  if (!parsed) {
    d.start_time = '';
    d.end_time = '';
  } else {
    const start = Number(parsed.slice(0, 2)) * 60 + Number(parsed.slice(3, 5));
    if (len !== null && start + len > 1439) return { error: 'That would end after midnight. Choose an earlier time, or open the entry to change its dates.' };
    d.start_time = parsed;
    d.end_time = len !== null ? minToHhmm(start + len) : '';
  }
  d = stageAfterDateChange(original, d);
  const apply = draftToPayload(d, ctx, original);
  if (!apply.ok) return { error: Object.values(apply.errors)[0] ?? 'This change could not be saved.' };
  const undo = draftToPayload(original, ctx);
  if (!undo.ok) return { error: 'This entry has a value that needs fixing first. Open it to check.' };
  return { apply: apply.payload, undo: undo.payload };
}
