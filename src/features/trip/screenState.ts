// What the trip screen shows, kept in its web address so a refresh (or a bookmark) opens the
// same place or day, view and entry (owner, Dec 14, 2026): …/trip/<id>?s=day:<id>&v=week&e=<id>.
import type { MainView } from '@/features/plan/itineraryRules';
import type { Scope } from './Sidebar';

const VIEWS: readonly MainView[] = ['itinerary', 'week', 'month'];

export type ScreenParams = { s?: string; v?: string; e?: string };

/** The scope as an address part; the whole trip has none. */
export function scopeParam(s: Scope): string | undefined {
  return s.kind === 'trip' ? undefined : `${s.kind}:${s.id}`;
}

/** Reads the address part; anything unknown means the whole trip. */
export function readScope(v: string | string[] | undefined): Scope {
  const s = Array.isArray(v) ? v[0] : v;
  const m = s ? /^(place|day):([\w-]{1,64})$/.exec(s) : null;
  return m ? { kind: m[1] as 'place' | 'day', id: m[2] } : { kind: 'trip' };
}

export function readView(v: string | string[] | undefined): MainView {
  const s = Array.isArray(v) ? v[0] : v;
  return VIEWS.includes(s as MainView) ? (s as MainView) : 'itinerary';
}

export function readEntry(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s && /^[\w-]{1,64}$/.test(s) ? s : null;
}

/** The address parts for the current screen; the defaults are left out. */
export function screenParams(scope: Scope, view: MainView, entryId: string | null): ScreenParams {
  return { s: scopeParam(scope), v: view === 'itinerary' ? undefined : view, e: entryId ?? undefined };
}
