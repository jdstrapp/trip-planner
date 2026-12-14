// Status, Type and Alerts: one shared filter for every view and window, the map included
// (change M, Dec 12, 2026). 02-information-architecture §6 and 05-feature-specification §7.
import type { Entry } from '@/data/models';
import { hasDeadlines } from './alerts';
import { STANDARD_TYPES, type DisplayStage } from './entryTypes';
import { needsCheck } from './review';

export type AlertFilter = 'all' | 'deadlines' | 'to_book' | 'to_check';
export const ALERT_OPTIONS: { value: AlertFilter; label: string }[] = [
  { value: 'all', label: 'All entries' },
  { value: 'deadlines', label: 'Deadlines and payments' },
  { value: 'to_book', label: 'Need to book' },
  { value: 'to_check', label: 'To check' },
];

export const STAGE_OPTIONS: DisplayStage[] = ['idea', 'shortlisted', 'planned', 'done', 'archived'];

export type Filters = {
  /** Independent checkboxes. */
  stages: DisplayStage[];
  /** null means every type (including types added later). */
  types: string[] | null;
  alert: AlertFilter;
};

/** Default: every stage except Archived (change M). */
export const DEFAULT_FILTERS = {
  // Done is left out by default (owner, Dec 13, 2026): tick it under Status to see it.
  shared: { stages: ['idea', 'shortlisted', 'planned'], types: null, alert: 'all' },
} as const satisfies Record<string, Filters>;

export type FilterView = keyof typeof DEFAULT_FILTERS;

export function defaultFilters(view: FilterView): Filters {
  const d = DEFAULT_FILTERS[view];
  return { stages: [...d.stages], types: null, alert: d.alert };
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** True when settings differ from the view's defaults (shows "Filtered" and Reset). */
export function isFiltered(f: Filters, view: FilterView): boolean {
  const d = DEFAULT_FILTERS[view];
  return !sameSet(f.stages, d.stages) || f.types !== null || f.alert !== d.alert;
}

export function entryStage(e: Pick<Entry, 'stage' | 'archived_at'>): DisplayStage {
  return e.archived_at ? 'archived' : e.stage;
}

export function matchesAlert(e: Entry, alert: AlertFilter): boolean {
  switch (alert) {
    case 'all':
      return true;
    case 'deadlines':
      return hasDeadlines(e);
    case 'to_book':
      return e.booking_status === 'to_book' && !e.parent_entry_id;
    case 'to_check':
      return needsCheck(e.ai_fields);
  }
}

export function applyFilters(entries: Entry[], f: Filters): Entry[] {
  return entries.filter(
    (e) => f.stages.includes(entryStage(e)) && (f.types === null || f.types.includes(e.type)) && matchesAlert(e, f.alert),
  );
}

/** Every type the owner can filter by: the standard types, then owner-defined types in use. */
export function typeOptions(entries: Pick<Entry, 'type'>[]): string[] {
  const own = [...new Set(entries.map((e) => e.type))].filter((t) => !(STANDARD_TYPES as readonly string[]).includes(t)).sort();
  return [...STANDARD_TYPES, ...own];
}

/** Toggle one type; going back to every type stores null so new types stay included. */
export function toggleType(f: Filters, type: string, all: string[]): Filters {
  const current = f.types ?? all;
  const next = current.includes(type) ? current.filter((t) => t !== type) : [...current, type];
  return { ...f, types: sameSet(next, all) ? null : next };
}

export function toggleStage(f: Filters, stage: DisplayStage): Filters {
  return { ...f, stages: f.stages.includes(stage) ? f.stages.filter((s) => s !== stage) : [...f.stages, stage] };
}
