// The map's compass (change requests 61 and 64): which way the phone faces, as words and degrees,
// and what a tap does. Plain code, tested in tests/compass.test.ts.
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** 0–359 degrees as one of eight points: 42 → "NE", 350 → "N". */
export function compassPoint(deg: number): string {
  const d = ((deg % 360) + 360) % 360;
  return POINTS[Math.round(d / 45) % 8];
}

/** "NE 42°" */
export const facingText = (deg: number) => `${compassPoint(deg)} ${Math.round(((deg % 360) + 360) % 360)}°`;

export type CompassMode = 'free' | 'follow';

/**
 * A tap on the compass: when following, back to north up; when the map is turned, north up; when
 * it is already north up, follow the way the phone faces (owner, Dec 21, 2026).
 */
export function compassTap(mode: CompassMode, mapHeading: number): { mode: CompassMode; northUp: boolean } {
  if (mode === 'follow') return { mode: 'free', northUp: true };
  const turned = Math.abs(((mapHeading + 180) % 360) - 180) >= 1;
  return turned ? { mode: 'free', northUp: true } : { mode: 'follow', northUp: false };
}

/** Whether a new reading differs enough to move the map (avoids jitter): 3 degrees or more. */
export function headingMoved(prev: number | null, next: number): boolean {
  if (prev === null) return true;
  const diff = Math.abs(((next - prev + 540) % 360) - 180);
  return diff >= 3;
}

/**
 * Where real north is on the screen, in degrees clockwise from the top (change request 70): the
 * phone faces "facing", so north is that far the other way. Without the phone's compass, the map's
 * north (the map turned by "mapHeading").
 */
export function northOnScreen(facing: number | null, mapHeading: number): number {
  const v = facing === null ? -mapHeading : -facing;
  return Math.round(((v % 360) + 360) % 360);
}
