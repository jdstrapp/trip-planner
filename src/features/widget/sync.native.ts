// Gives iOS what the widget shows for the coming week (V3.4), each time the trip loads on the phone
// (WidgetKeeper). The widget reads only this; it never asks the server. Travel times for "Leave by" are looked up
// here for the next plans and kept on the phone for a week (change request 88). A notification
// marks the widget at once, also with the app closed (the push listener's background task).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { travelLeg } from '@/data/maps';
import { EMPTY_WIDGET, legsWanted, markTimeline, widgetTimeline, type LegWanted, type WidgetEntry, type WidgetLeg } from '@/domain/widget';

type Opts = Omit<Parameters<typeof widgetTimeline>[0], 'legs'>;

const LEGS = 'trip-planner.widget.legs.v1';
const LEG_DAYS = 7;
/** null: Google knows no way there. */
type SavedLegs = Record<string, { at: number; leg: WidgetLeg | null }>;

let last = '';
let turn = 0;

const near = (p: { lat: number; lng: number }) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
const legKey = (w: LegWanted) => `${near(w.from)}>${near(w.to)}`;

async function savedLegs(): Promise<SavedLegs> {
  try {
    const all = JSON.parse((await AsyncStorage.getItem(LEGS)) ?? '{}') as SavedLegs;
    return Object.fromEntries(Object.entries(all).filter(([, v]) => Date.now() - v.at < LEG_DAYS * 86_400_000));
  } catch {
    return {};
  }
}

/** The way you would go: walk up to an hour, else transit, else car (as on the entry's details). */
async function lookUpLeg(w: LegWanted): Promise<WidgetLeg | null> {
  const walk = await travelLeg(w.from, w.to, 'walk');
  if (walk && walk.minutes <= 60) return { mode: 'walk', minutes: walk.minutes };
  const transit = await travelLeg(w.from, w.to, 'transit');
  if (transit) return { mode: 'transit', minutes: transit.minutes };
  const drive = await travelLeg(w.from, w.to, 'drive');
  return drive ? { mode: 'drive', minutes: drive.minutes } : null;
}

async function show(list: WidgetEntry[], tripId: string): Promise<void> {
  // Nothing new to show: leave the widget as it is (iOS counts reloads).
  const same = JSON.stringify([tripId, list.map((e, i) => [i ? e.at : '', e.props])]);
  if (same === last) return;
  last = same;
  try {
    const { default: widget } = await import('@/widgets/NextUp');
    widget.updateTimeline(list.map((e) => ({ date: new Date(e.at), props: e.props })));
  } catch {
    last = '';
  }
}

export async function syncWidget(opts: Opts): Promise<void> {
  if (Platform.OS !== 'ios') return;
  const mine = ++turn;
  const wanted = legsWanted(opts.entries, opts.now);
  const saved = await savedLegs();
  const legs = () => Object.fromEntries(wanted.flatMap((w) => (saved[legKey(w)]?.leg ? [[w.id, saved[legKey(w)].leg!]] : [])));
  if (mine !== turn) return;
  await show(widgetTimeline({ ...opts, legs: legs() }), opts.trip.id);

  const missing = wanted.filter((w) => !(legKey(w) in saved));
  if (!missing.length) return;
  await Promise.all(missing.map((w) => lookUpLeg(w).then((leg) => (saved[legKey(w)] = { at: Date.now(), leg })).catch(() => undefined)));
  if (mine !== turn) return;
  await AsyncStorage.setItem(LEGS, JSON.stringify(saved)).catch(() => undefined);
  if (mine === turn) await show(widgetTimeline({ ...opts, legs: legs() }), opts.trip.id);
}

/** A notification came in: the widget gets its mark without the app being opened. */
export async function markWidget(type: string | undefined, tripId: string | undefined): Promise<void> {
  if (Platform.OS !== 'ios' || !type || !tripId) return;
  try {
    const { default: widget } = await import('@/widgets/NextUp');
    const list = (await widget.getTimeline()).map((e) => ({ at: e.date.toISOString(), props: e.props }));
    const next = markTimeline(list, type, tripId, new Date());
    if (JSON.stringify(next) === JSON.stringify(list)) return;
    last = ''; // The next sync writes the whole widget again.
    widget.updateTimeline(next.map((e) => ({ date: new Date(e.at), props: e.props })));
  } catch {
    // No widget yet: the next opening of the trip fills it.
  }
}

/** Signing out empties the widget. */
export function clearWidget(): void {
  if (Platform.OS !== 'ios') return;
  last = '';
  turn += 1;
  void AsyncStorage.removeItem(LEGS).catch(() => undefined);
  void import('@/widgets/NextUp').then(({ default: widget }) => widget.updateSnapshot(EMPTY_WIDGET)).catch(() => undefined);
}
