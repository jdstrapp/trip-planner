// Turns an overlap quick fix into a normal save_entry payload, and builds the payload that
// undoes it. Fixes go through the same validation as an edit in the details panel.
import type { Entry, EntryPayload } from '@/data/models';
import { keptPairs, localSpan, minToHhmm, rangeOnStartDay, type QuickFix } from '@/domain/alerts';
import { draftToPayload, entryToDraft, type DraftContext } from '@/features/entries/draft';

export type FixPayloads = { apply: EntryPayload; undo: EntryPayload } | { error: string };

export function fixPayloads(fix: QuickFix, ctx: DraftContext): FixPayloads {
  const e: Entry = fix.entry;
  const original = entryToDraft(e, ctx);
  const draft = structuredClone(original);
  const span = localSpan(e);

  if (fix.kind === 'move' && span) {
    const r = rangeOnStartDay(span);
    draft.start_time = fix.time;
    if (draft.end_time) {
      const start = Number(fix.time.slice(0, 2)) * 60 + Number(fix.time.slice(3, 5));
      draft.end_time = minToHhmm(Math.min(1439, start + (r.e - r.s)));
      draft.end_date = '';
    }
  } else if (fix.kind === 'shorten') {
    draft.end_time = fix.endTime;
    draft.end_date = '';
  } else if (fix.kind === 'day') {
    draft.date = fix.date;
  } else if (fix.kind === 'keep') {
    draft.custom_metadata = { ...draft.custom_metadata, overlap_ok: [...new Set([...keptPairs(e), fix.other.id])] };
  }

  const apply = draftToPayload(draft, ctx, original);
  const undo = draftToPayload(original, ctx);
  if (!apply.ok) return { error: Object.values(apply.errors)[0] ?? 'This fix could not be applied.' };
  if (!undo.ok) return { error: 'This entry has a value that needs fixing first. Open it to check.' };
  return { apply: apply.payload, undo: undo.payload };
}

export function fixDoneText(fix: QuickFix, fmt: (hhmm: string) => string, fmtDate: (d: string) => string): string {
  switch (fix.kind) {
    case 'move':
      return `${fix.entry.title} moved to ${fmt(fix.time)}`;
    case 'shorten':
      return `${fix.entry.title} now ends ${fmt(fix.endTime)}`;
    case 'day':
      return `${fix.entry.title} moved to ${fmtDate(fix.date)}`;
    case 'keep':
      return 'Kept both; this overlap is no longer flagged';
  }
}
