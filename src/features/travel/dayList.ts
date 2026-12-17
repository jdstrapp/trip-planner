// iPhone read-only trip (V3.0): the trip's days in order, each with its entries in time order,
// then the entries not scheduled yet, by place. Deterministic only; tested in tests/dayList.test.ts.
import type { Entry, Place, TripDay } from '@/data/models';
import { entriesOnDay } from '@/domain/places';
import { entrySortKey } from '@/features/entries/present';
import { unscheduled } from '@/features/plan/itineraryRules';

export type DaySection = { key: string; title: string; date: string | null; entries: Entry[] };

export function dayList(days: TripDay[], places: Place[], entries: Entry[]): DaySection[] {
  const live = entries.filter((e) => !e.archived_at);
  const placeName = new Map(places.map((p) => [p.id, p.name]));
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const out: DaySection[] = sorted.map((d) => ({
    key: d.id,
    title: placeName.get(d.place_id ?? '') ?? '',
    date: d.date,
    entries: entriesOnDay(d, live).sort((a, b) => entrySortKey(a, d.date).localeCompare(entrySortKey(b, d.date))),
  }));
  const loose = live.filter((e) => !e.parent_entry_id && !e.breakfast_of && unscheduled(e));
  const byPlace = new Map<string, Entry[]>();
  for (const e of loose) {
    const k = e.place_id ?? '';
    byPlace.set(k, [...(byPlace.get(k) ?? []), e]);
  }
  const order = [...places].sort((a, b) => a.sort_order - b.sort_order).map((p) => p.id);
  for (const k of [...order, '']) {
    const list = byPlace.get(k);
    if (!list?.length) continue;
    out.push({
      key: `loose-${k || 'none'}`,
      title: `Not scheduled${k ? ` · ${placeName.get(k) ?? ''}` : ''}`,
      date: null,
      entries: list.sort((a, b) => a.title.localeCompare(b.title)),
    });
  }
  return out;
}
