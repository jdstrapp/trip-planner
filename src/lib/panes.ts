// Sidebar and details-panel widths, remembered on this device. Layout only, never trip data.
const KEY = 'tp.panes';

export const PANE_LIMITS = {
  side: { min: 200, max: 420, default: 260 },
  details: { min: 360, max: 720, default: 460 },
} as const;

export type Panes = { side: number; details: number };

const clamp = (v: unknown, k: keyof typeof PANE_LIMITS) => {
  const l = PANE_LIMITS[k];
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(l.max, Math.max(l.min, Math.round(v))) : l.default;
};

export function readPanes(): Panes {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(KEY) : null;
    const v = raw ? (JSON.parse(raw) as Partial<Panes>) : {};
    return { side: clamp(v.side, 'side'), details: clamp(v.details, 'details') };
  } catch {
    return { side: PANE_LIMITS.side.default, details: PANE_LIMITS.details.default };
  }
}

export function writePanes(p: Panes): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ side: clamp(p.side, 'side'), details: clamp(p.details, 'details') }));
  } catch {
    // Storage unavailable: widths reset next time.
  }
}

export function resetPanes(): Panes {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // nothing to remove
  }
  return { side: PANE_LIMITS.side.default, details: PANE_LIMITS.details.default };
}

export function clampPane(k: keyof typeof PANE_LIMITS, v: number): number {
  return clamp(v, k);
}

const MAP_KEY = 'tp.mapHidden';

/** Whether the owner hid the map on top of the main area (remembered on this device). */
export function readMapHidden(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(MAP_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeMapHidden(hidden: boolean): void {
  try {
    if (hidden) window.localStorage.setItem(MAP_KEY, '1');
    else window.localStorage.removeItem(MAP_KEY);
  } catch {
    // Storage unavailable: the map shows next time.
  }
}
