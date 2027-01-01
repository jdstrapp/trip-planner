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

/** Kinds offered for a new place on the iPhone (change request 99); the website has them all. */
export const PHONE_KINDS = [
  { value: 'Restaurants', label: 'Restaurant' },
  { value: 'Sites', label: 'Sight' },
  { value: 'Museums and galleries', label: 'Museum' },
  { value: 'Shopping', label: 'Shop' },
  { value: 'Nature and walks', label: 'Nature' },
  { value: 'Activities', label: 'Activity' },
] as const;

/** A guessed type as the phone saves it: a café with the restaurants, a market with the shops. */
export const phoneKind = (type: string): string => (type === 'Cafés and treats' ? 'Restaurants' : type === 'Markets' ? 'Shopping' : type);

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

/** Reservation as shown in the details panel (change C): "Not needed" reads "Not booked". No data change. */
export const RESERVATION_LABEL: Record<BookingStatus, string> = {
  not_needed: 'Not booked',
  to_book: 'To book',
  booked: 'Booked',
};

/** A tour's meeting point (change O), kept in custom_metadata like opening hours. */
export const MEETING_KEY = 'meeting_point';
export const MEETING_AI_PATH = `custom_metadata.${MEETING_KEY}`;

/** Fields a type shows in the details panel even when blank (change O). */
export type StandardField = 'stay_policy' | 'breakfast' | 'route' | 'hours' | 'phone' | 'website' | 'meeting_point';

const DO_AND_SEE_FIELDS: StandardField[] = ['hours', 'website'];
const STANDARD_FIELDS: Record<StandardType, StandardField[]> = {
  Stay: ['stay_policy', 'phone', 'website', 'breakfast'],
  'Getting around': ['route'],
  Restaurants: ['hours', 'phone', 'website'],
  'Tours and tickets': ['meeting_point', 'website'],
  Activities: DO_AND_SEE_FIELDS,
  Sites: DO_AND_SEE_FIELDS,
  'Museums and galleries': DO_AND_SEE_FIELDS,
  'Nature and walks': DO_AND_SEE_FIELDS,
  Markets: DO_AND_SEE_FIELDS,
  'Cafés and treats': DO_AND_SEE_FIELDS,
  Shopping: DO_AND_SEE_FIELDS,
  'To buy or try': [],
};

/** The standard fields of a type (custom types have none beyond date, address and description). */
export function standardFields(type: string): StandardField[] {
  return isStandardType(type) ? STANDARD_FIELDS[type] : [];
}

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

/** Map colour groups (owner, Dec 13, 2026): four broad kinds, plus journeys. */
export type MapGroup = 'stay' | 'eat' | 'see' | 'shop' | 'travel';
export const MAP_GROUP_LABEL: Record<MapGroup, string> = { stay: 'stay', eat: 'eat and drink', see: 'see and do', shop: 'shop and other', travel: 'getting around' };

export function mapGroup(type: string): MapGroup {
  switch (type) {
    case 'Stay':
      return 'stay';
    case 'Getting around':
      return 'travel';
    case 'Restaurants':
    case 'Cafés and treats':
      return 'eat';
    case 'Sites':
    case 'Museums and galleries':
    case 'Nature and walks':
    case 'Activities':
    case 'Tours and tickets':
      return 'see';
    default:
      return 'shop';
  }
}

/** A short name for a map pin: "Flight BR 35: Toronto to Taipei" reads "Flight BR 35". */
export function shortName(title: string, max = 22): string {
  const cut = title.split(/:| \(| – | - | \| /)[0].trim() || title.trim();
  return cut.length > max ? `${cut.slice(0, max - 1).trimEnd()}…` : cut;
}

/**
 * A new journey's mode from its name: "Private transfer" is a ride, "Train to Hue" a train,
 * "Bus to Sapa" a bus, "Ferry to Cat Ba" a ferry, "Car rental" a rental car; anything else
 * starts as a flight. The owner can change it.
 */
export function guessMode(title: string): 'flight' | 'train' | 'bus' | 'ferry' | 'ride' | 'rental_car' {
  const t = title.toLowerCase();
  if (/rental car|car rental|car hire|hire car|rent a car/.test(t)) return 'rental_car';
  if (/\btrain\b|\brail\b|railway|shinkansen/.test(t)) return 'train';
  if (/\bflight\b|\bfly\b|airline/.test(t)) return 'flight';
  if (/\bferry\b|\bboat\b|speedboat|hydrofoil|catamaran/.test(t)) return 'ferry';
  if (/\bbus\b|\bcoach\b|sleeper bus/.test(t)) return 'bus';
  if (/transfer|taxi|\bride\b|grab|uber|driver|\bcar\b|shuttle|\bvan\b|limousine|pick-?up/.test(t)) return 'ride';
  return 'flight';
}
