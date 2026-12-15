// The set of open pop-out windows (change H): pure, so it can be tested without a browser.
export type WindowKind = 'map' | 'details' | 'guide' | 'budget';
export type OpenWindow = { kind: WindowKind; place?: string };

const ORDER: WindowKind[] = ['map', 'details', 'guide', 'budget'];

/** The open set after a window says hello (one window per kind). */
export function withWindow(list: OpenWindow[], w: OpenWindow): OpenWindow[] {
  return [...list.filter((x) => x.kind !== w.kind), w].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** The open set after a window says bye. */
export function withoutWindow(list: OpenWindow[], kind: WindowKind): OpenWindow[] {
  return list.filter((x) => x.kind !== kind);
}
