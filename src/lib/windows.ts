// Pop-out windows (change H, Dec 12, 2026): the map, the details panel and the Guide can each
// open in their own browser window (computer only). The windows talk directly through a
// BroadcastChannel (same site, same browser); nothing goes through a server. Layout only:
// the trip data itself is loaded by each window from the database as usual.
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import type { Filters } from '@/domain/filters';
import type { Scope } from '@/features/trip/Sidebar';

import type { OpenWindow, WindowKind } from './windowList';

export { withoutWindow, withWindow, type OpenWindow, type WindowKind } from './windowList';

/** What the main window tells its pop-outs: the scope, the open entry and the filter. */
/** `taps` counts entry taps, so the map re-centres even on the same entry again. */
export type MainState = { scope: Scope; selectedId: string | null; filters: Filters; findingPins: string | null; taps?: number };

export type WindowMsg =
  | { type: 'state'; state: MainState }
  /** A pop-out opened (or answers "who is there?"). */
  | { type: 'hello'; win: OpenWindow }
  | { type: 'bye'; kind: WindowKind }
  /** The main window asks which pop-outs are open. */
  | { type: 'who' }
  /** An entry was chosen in a pop-out (on the map, or a related entry in the details). */
  | { type: 'select'; id: string | null }
  | { type: 'findPins' }
  /** Something was saved: every window reloads its data. */
  | { type: 'changed' };

const CHANNEL = 'tp.windows';
const LAST = 'tp.lastWindows';
const SIZES: Record<WindowKind, string> = { map: 'width=900,height=700', details: 'width=520,height=860', guide: 'width=640,height=860', budget: 'width=820,height=860' };

let shared: BroadcastChannel | null = null;
function channel(): BroadcastChannel | null {
  if (Platform.OS !== 'web' || typeof BroadcastChannel === 'undefined') return null;
  shared ??= new BroadcastChannel(CHANNEL);
  return shared;
}

/** Sends to every other window of this trip (a window never hears its own messages). */
export function post(tripId: string, msg: WindowMsg): void {
  channel()?.postMessage({ trip: tripId, ...msg });
}

/** Saves anywhere tell the other windows to reload; used by the app's query client. */
export function postChanged(): void {
  channel()?.postMessage({ trip: '*', type: 'changed' });
}

/** Listens for this trip's messages ('*' = every trip). */
export function useWindowMessages(tripId: string | undefined, onMsg: (m: WindowMsg) => void): void {
  const ref = useRef(onMsg);
  useEffect(() => {
    ref.current = onMsg;
  }, [onMsg]);
  useEffect(() => {
    const ch = channel();
    if (!ch || !tripId) return;
    const listen = (ev: MessageEvent) => {
      const d = ev.data as { trip?: string } & WindowMsg;
      if (d && (d.trip === tripId || d.trip === '*')) ref.current(d);
    };
    ch.addEventListener('message', listen);
    return () => ch.removeEventListener('message', listen);
  }, [tripId]);
}

/**
 * Pop-outs are for a computer: a browser with a mouse and room for windows. Not on an iPad
 * or a phone (touch screens), where the Guide opens full-screen instead.
 */
export function canPopOut(width: number): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return false;
  const touch = (navigator.maxTouchPoints ?? 0) > 1 && !window.matchMedia?.('(pointer: fine)').matches;
  return !touch && width >= 760;
}

/** The app's address up to its routes (the site lives under /trip-planner/ on GitHub Pages). */
export function appBase(): string {
  const p = window.location.pathname;
  const at = p.indexOf('/trip/');
  return at >= 0 ? p.slice(0, at + 1) : p.replace(/[^/]*$/, '');
}

export function windowUrl(tripId: string, w: OpenWindow): string {
  const q = new URLSearchParams({ kind: w.kind, trip: tripId, ...(w.place ? { place: w.place } : {}) });
  return `${appBase()}window?${q.toString()}`;
}

/**
 * Opens (or brings forward) a pop-out. Each kind has one window: opening it again reuses it.
 * Null when the browser blocked it.
 */
export function openWindow(tripId: string, w: OpenWindow): Window | null {
  if (typeof window === 'undefined') return null;
  const win = window.open(windowUrl(tripId, w), `tp-${w.kind}`, `popup,${SIZES[w.kind]}`);
  win?.focus();
  return win;
}

/**
 * The published page's pop-outs (read only): the map, an entry and a Guide. Their messages use
 * their own channel key, so they never mix with the owner's windows in the same browser.
 */
export const publicKey = (slug: string) => `pub:${slug}`;

export function publicWindowUrl(slug: string, w: OpenWindow): string {
  const p = window.location.pathname;
  const at = p.indexOf('/p/');
  const base = at >= 0 ? p.slice(0, at + 1) : p.replace(/[^/]*$/, '');
  const q = new URLSearchParams({ kind: w.kind, slug, ...(w.place ? { place: w.place } : {}) });
  return `${base}pwindow?${q.toString()}`;
}

export function openPublicWindow(slug: string, w: OpenWindow): Window | null {
  if (typeof window === 'undefined') return null;
  const win = window.open(publicWindowUrl(slug, w), `tpp-${w.kind}`, `popup,${SIZES[w.kind]}`);
  win?.focus();
  return win;
}

/** The last set of pop-outs, for Restore windows. Layout only, kept on this device. */
export function readLastWindows(): OpenWindow[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(LAST) ?? '[]') as OpenWindow[];
    return Array.isArray(v) ? v.filter((x) => x && (x.kind === 'map' || x.kind === 'details' || x.kind === 'guide' || x.kind === 'budget')) : [];
  } catch {
    return [];
  }
}

export function writeLastWindows(list: OpenWindow[]): void {
  try {
    if (list.length) window.localStorage.setItem(LAST, JSON.stringify(list));
  } catch {
    // Storage unavailable: Restore windows forgets the set.
  }
}

