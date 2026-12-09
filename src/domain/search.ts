// Trip search over entries, places and days (05-feature-specification §9).
// Opening a result sets the matching scope; the caller decides how.
import type { Entry, Place, TripDay } from '@/data/models';
import { formatDate } from './dates';

export type SearchResult =
  | { kind: 'entry'; id: string; label: string; sub: string; score: number }
  | { kind: 'place'; id: string; label: string; sub: string; score: number }
  | { kind: 'day'; id: string; label: string; sub: string; score: number };

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

/** 3 = whole text starts with the query, 2 = a word starts with it, 1 = contains it, 0 = no match. */
function score(haystack: string, q: string): number {
  const h = norm(haystack);
  if (!h || !q) return 0;
  if (h.startsWith(q)) return 3;
  if (h.split(/[\s,·\-/()]+/).some((w) => w.startsWith(q))) return 2;
  return h.includes(q) ? 1 : 0;
}

export function searchTrip(query: string, data: { entries: Entry[]; places: Place[]; days: TripDay[] }, limit = 20): SearchResult[] {
  const q = norm(query);
  if (!q) return [];
  const out: SearchResult[] = [];
  const placeName = (id: string | null) => (id ? data.places.find((p) => p.id === id)?.name ?? '' : '');

  for (const p of data.places) {
    const s = Math.max(score(p.name, q), score(p.country ?? '', q) - 1);
    if (s > 0) out.push({ kind: 'place', id: p.id, label: p.name, sub: `Place · ${formatDate(p.first_day)} – ${formatDate(p.last_day)}`, score: s + 0.5 });
  }

  data.days.forEach((d, i) => {
    const label = formatDate(d.date, { weekday: true });
    const s = Math.max(score(label, q), score(formatDate(d.date), q), score(d.date, q), score(`day ${i + 1}`, q));
    if (s > 0) out.push({ kind: 'day', id: d.id, label, sub: ['Day ' + (i + 1), placeName(d.place_id)].filter(Boolean).join(' · '), score: s });
  });

  for (const e of data.entries) {
    const s = Math.max(
      score(e.title, q) + 0.25,
      score(e.type, q) - 1,
      score(e.stay?.place_name ?? '', q) - 1,
      score(e.stay?.accommodation_name ?? '', q),
      score(e.local_name ?? '', q),
      score(e.address ?? '', q) - 1,
      score(e.transport ? `${e.transport.origin ?? ''} ${e.transport.destination ?? ''} ${e.transport.provider_number ?? ''}` : '', q) - 0.5,
      score(e.booking?.confirmation_number ?? '', q),
      score(e.notes ?? '', q) - 2,
    );
    if (s > 0) {
      out.push({
        kind: 'entry',
        id: e.id,
        label: e.title,
        sub: [e.type, placeName(e.place_id), e.archived_at ? 'Archived' : ''].filter(Boolean).join(' · '),
        score: s - (e.archived_at ? 1 : 0),
      });
    }
  }

  const kindOrder = { place: 0, day: 1, entry: 2 } as const;
  return out
    .sort((a, b) => b.score - a.score || kindOrder[a.kind] - kindOrder[b.kind] || a.label.localeCompare(b.label))
    .slice(0, limit);
}
