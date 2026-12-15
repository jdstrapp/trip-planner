// Who may start a drag (item 16): a mouse from anywhere on the row, a finger or pen only from
// the ⠿ handle, so a scroll never moves an entry.

export const HANDLE_ATTR = 'data-drag-handle';

type PointerStart = { nativeEvent: { pointerType?: string; target?: unknown } };

/** True when a drag may start here: any mouse press, or a touch or pen press on a handle. */
export function dragAllowed(ev: PointerStart): boolean {
  const type = ev.nativeEvent.pointerType;
  if (!type || type === 'mouse') return true;
  const target = ev.nativeEvent.target as { closest?: (s: string) => unknown } | undefined;
  return !!target?.closest?.(`[${HANDLE_ATTR}]`);
}
