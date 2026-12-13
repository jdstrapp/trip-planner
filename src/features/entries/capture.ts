// A pasted link's suggestions as the start of a new entry. Every suggested value is marked for
// review (amber dot) and nothing is saved until the owner presses Save entry.
import type { Captured } from '@/data/capture';
import { HOURS_AI_PATH, HOURS_KEY, parseHours, type OpeningHours } from '@/domain/hours';
import { markAiFilled } from '@/domain/review';
import type { EntryDraft } from './draft';

const TEXT = ['description', 'address', 'local_name', 'phone', 'email', 'reserve_url'] as const;

/** Draft values for a new entry from a link: the link is kept as the source. */
export function linkDraft(url: string, fallbackTitle: string, captured: Captured | null, now = new Date()): Partial<EntryDraft> {
  const f = captured?.fields ?? {};
  const marked: string[] = ['title'];
  const init: Partial<EntryDraft> = {
    title: f.title || fallbackTitle,
    source_url: url,
    source: 'Pasted link',
    // The link is the place's website unless Claude found the place's own site, or read the page and
    // found none (then the link is a listing or review page: it stays the source only).
    website: f.website ?? (captured?.by === 'claude' ? '' : url),
  };
  if (f.type) {
    init.type = f.type;
    marked.push('type');
  }
  if (f.website) marked.push('website');
  for (const k of TEXT) {
    const v = f[k];
    if (v) {
      init[k] = v;
      marked.push(k);
    }
  }
  if (f.opening_hours) {
    const r = parseHours(f.opening_hours);
    if (r.ok) {
      const h: OpeningHours = { periods: r.periods, source: 'claude', at: now.toISOString() };
      init.custom_metadata = { [HOURS_KEY]: h };
      marked.push(HOURS_AI_PATH);
    }
  }
  init.ai_fields = markAiFilled({}, marked, now.toISOString());
  return init;
}
