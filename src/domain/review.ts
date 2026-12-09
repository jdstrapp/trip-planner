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
