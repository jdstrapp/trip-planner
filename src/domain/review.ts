// AI-filled review markers (04-data-model §9): a map of field path -> time it was AI-filled.
// Editing a field clears its marker; "To check" (owner review) clears them all.

export type AiFields = Record<string, string>;

export function markAiFilled(ai: AiFields, fields: string[], at: string = new Date().toISOString()): AiFields {
  const next = { ...ai };
  for (const f of fields) next[f] = at;
  return next;
}

export function clearAiField(ai: AiFields, field: string): AiFields {
  if (!(field in ai)) return ai;
  const next = { ...ai };
  delete next[field];
  return next;
}

/** Clears markers for every field whose value changed between before and after. */
export function clearEditedFields<T extends Record<string, unknown>>(ai: AiFields, before: T, after: T): AiFields {
  let next = ai;
  for (const field of Object.keys(ai)) {
    const path = field.split('.');
    const read = (o: unknown) => path.reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), o);
    if (JSON.stringify(read(before)) !== JSON.stringify(read(after))) next = clearAiField(next, field);
  }
  return next;
}

export function needsCheck(ai: AiFields | null | undefined): boolean {
  return !!ai && Object.keys(ai).length > 0;
}

// Booking details completed by Claude (doc 13 §10, owner Dec 15, 2026). Both live in the entry's
// custom_metadata: what is still missing, and where each Claude-filled field came from.

/** custom_metadata key: what the booking still needs, e.g. ["cancellation deadline"]. */
export const MISSING_KEY = 'missing';
/** custom_metadata key: field path -> where Claude found it, e.g. "From the booking email". */
export const SOURCES_KEY = 'field_sources';

type Meta = Record<string, unknown> | null | undefined;

/** The entry's Missing list (empty when none). */
export function missingOf(meta: Meta): string[] {
  const v = meta?.[MISSING_KEY];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];
}

/** The metadata without one Missing item (the owner cleared it). */
export function withoutMissing(meta: Record<string, unknown>, item: string): Record<string, unknown> {
  const rest = missingOf(meta).filter((x) => x !== item);
  const next = { ...meta };
  if (rest.length) next[MISSING_KEY] = rest;
  else delete next[MISSING_KEY];
  return next;
}

/** Where a still-to-check field came from, or null. A checked or edited field has none. */
export function sourceOf(meta: Meta, ai: AiFields | null | undefined, path: string): string | null {
  const all = meta?.[SOURCES_KEY];
  if (!ai || !(path in ai) || !all || typeof all !== 'object') return null;
  const v = (all as Record<string, unknown>)[path];
  return typeof v === 'string' && v.trim() ? v : null;
}

/** Sources of the fields still to check, grouped: [{ source, paths }]. */
export function sourceGroups(meta: Meta, ai: AiFields | null | undefined): { source: string; paths: string[] }[] {
  const out = new Map<string, string[]>();
  for (const path of Object.keys(ai ?? {})) {
    const s = sourceOf(meta, ai, path);
    if (s) out.set(s, [...(out.get(s) ?? []), path]);
  }
  return [...out].map(([source, paths]) => ({ source, paths }));
}

/** The metadata once everything is checked: field sources go with the amber dots. */
export function withoutSources(meta: Record<string, unknown>): Record<string, unknown> {
  const next = { ...meta };
  delete next[SOURCES_KEY];
  return next;
}

/** Counted under Alerts > To check: Claude-filled values, or something still missing. */
export function needsReview(e: { ai_fields?: AiFields | null; custom_metadata?: Meta }): boolean {
  return needsCheck(e.ai_fields) || missingOf(e.custom_metadata).length > 0;
}

const FIELD_WORDS: Record<string, string> = {
  zone: 'time zone',
  'custom_metadata.opening_hours': 'opening hours',
  'custom_metadata.meeting_point': 'meeting point',
  'custom_metadata.time_fixed': 'fixed or flexible time',
  'stay.check_in_time': 'check-in time',
  'stay.check_out_time': 'check-out time',
  'booking.confirmation_number': 'confirmation number',
  'booking.total': 'total',
  'booking.book_by': 'book by',
  'booking.booked_through': 'booked through',
  'booking.booking_phone': 'booking phone',
};

/** "check-in time", "phone": a field path in plain words. */
export function fieldWords(path: string): string {
  return FIELD_WORDS[path] ?? path.split('.').pop()!.replace(/_/g, ' ');
}
