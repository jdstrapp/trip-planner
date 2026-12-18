// Which map pins show their names, and which close pins merge into one circle with a count
// (V3.2, change request 26). Plain code, tested in tests/mapLayout.test.ts.
import type { MapMark } from './mapTypes';

/** Street level: from here every pin shows its name and nothing merges. */
export const STREET_ZOOM = 15;

/** Google's zoom level from the map's width in degrees of longitude. */
export function zoomOf(longitudeDelta: number): number {
  return Math.log2(360 / Math.max(longitudeDelta, 1e-6));
}

/** Names for the hotel, the next entry, numbered stops and the chosen pin; others at street level. */
export function labelShown(m: MapMark, zoom: number, selectedId: string | null): boolean {
  return m.kind !== 'near' || m.id === selectedId || zoom >= STREET_ZOOM;
}

export type Cluster = {
  id: string;
  at: { lat: number; lng: number };
  count: number;
};

/**
 * Grey dots closer than about 44 points on screen merge into a cluster. The hotel, the next
 * entry, numbered stops and the chosen pin never merge.
 */
export function clusterMarks(marks: MapMark[], zoom: number, selectedId: string | null): { marks: MapMark[]; clusters: Cluster[] } {
  if (zoom >= STREET_ZOOM + 2) return { marks, clusters: [] };
  const cell = (44 * 360) / (256 * 2 ** zoom);
  const keep: MapMark[] = [];
  const cells = new Map<string, MapMark[]>();
  for (const m of marks) {
    if (m.kind !== 'near' || m.id === selectedId) {
      keep.push(m);
      continue;
    }
    const key = `${Math.floor(m.at.lng / cell)}:${Math.floor(m.at.lat / cell)}`;
    cells.set(key, [...(cells.get(key) ?? []), m]);
  }
  const clusters: Cluster[] = [];
  for (const [key, group] of cells) {
    if (group.length === 1) {
      keep.push(group[0]);
      continue;
    }
    clusters.push({
      id: `cluster:${key}`,
      count: group.length,
      at: {
        lat: group.reduce((s, m) => s + m.at.lat, 0) / group.length,
        lng: group.reduce((s, m) => s + m.at.lng, 0) / group.length,
      },
    });
  }
  return { marks: keep, clusters };
}
