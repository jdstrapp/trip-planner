// Entry types, groups and booking defaults (data-catalogue.md, 05-feature-specification.md §4).

export const STANDARD_TYPES = [
  'Stay',
  'Getting around',
  'Restaurants',
  'Tours and tickets',
  'Activities',
  'Sites',
  'Museums and galleries',
  'Nature and walks',
  'Markets',
  'Cafés and treats',
  'Shopping',
  'To buy or try',
] as const;

export type StandardType = (typeof STANDARD_TYPES)[number];

/** Types that start as To book; every other type (including owner-defined) starts Not needed. */
const TO_BOOK_BY_DEFAULT: readonly string[] = ['Stay', 'Getting around', 'Restaurants', 'Tours and tickets'];

export type BookingStatus = 'not_needed' | 'to_book' | 'booked';
export type Stage = 'idea' | 'shortlisted' | 'planned' | 'done';
/** Stage as shown to the owner: archived entries display as Archived. */
export type DisplayStage = Stage | 'archived';

export const STAGES: readonly Stage[] = ['idea', 'shortlisted', 'planned', 'done'];
export const STAGE_LABEL: Record<DisplayStage, string> = {
  idea: 'Idea',
  shortlisted: 'Shortlisted',
  planned: 'Planned',
  done: 'Done',
  archived: 'Archived',
};
export const BOOKING_LABEL: Record<BookingStatus, string> = {
  not_needed: 'Not needed',
  to_book: 'To book',
  booked: 'Booked',
};

export function defaultBookingStatus(type: string): BookingStatus {
  return TO_BOOK_BY_DEFAULT.includes(type) ? 'to_book' : 'not_needed';
}

export function isStandardType(type: string): type is StandardType {
  return (STANDARD_TYPES as readonly string[]).includes(type);
}

/** Museums and Nature use "Add ticket"; everything else "Add booking". */
export function addBookingLabel(type: string): string {
  return type === 'Museums and galleries' || type === 'Nature and walks' ? 'Add ticket' : 'Add booking';
}

/** The fixed group order used by day, place and list views. */
export const GROUP_ORDER = ['Stay', 'Getting around', 'Restaurants', 'Tours and tickets', 'Do and see'] as const;
export type Group = (typeof GROUP_ORDER)[number];

export function groupOf(type: string): Group {
  return (GROUP_ORDER as readonly string[]).includes(type) ? (type as Group) : 'Do and see';
}

/**
 * Do-and-see promotion: when a do-and-see list is large enough, types with enough entries
 * get their own heading. Thresholds are starting values (open decision; tune after use).
 */
export const PROMOTION = { minListSize: 8, minPerType: 3 } as const;

export type GroupedEntries<T> = { heading: string; entries: T[] }[];

export function groupEntries<T extends { type: string }>(
  entries: T[],
  thresholds: { minListSize: number; minPerType: number } = PROMOTION,
): GroupedEntries<T> {
  const byGroup = new Map<string, T[]>();
  for (const e of entries) {
    const g = groupOf(e.type);
    byGroup.set(g, [...(byGroup.get(g) ?? []), e]);
  }
  const out: GroupedEntries<T> = [];
  for (const g of GROUP_ORDER) {
    const list = byGroup.get(g);
    if (!list?.length) continue;
    if (g !== 'Do and see' || list.length < thresholds.minListSize) {
      out.push({ heading: g, entries: list });
      continue;
    }
    const byType = new Map<string, T[]>();
    for (const e of list) byType.set(e.type, [...(byType.get(e.type) ?? []), e]);
    const promoted = [...byType.entries()].filter(([, l]) => l.length >= thresholds.minPerType);
    const rest = list.filter((e) => !promoted.some(([t]) => t === e.type));
    for (const [t, l] of promoted) out.push({ heading: t, entries: l });
    if (rest.length) out.push({ heading: promoted.length ? 'More to do and see' : 'Do and see', entries: rest });
  }
  return out;
}
