// Gives iOS what the Home Screen widget shows for the coming week (V3.4), each time the trip loads
// on the phone. The widget reads only this; it never asks the server.
import { Platform } from 'react-native';

import type { Entry } from '@/data/models';
import { EMPTY_WIDGET, widgetTimeline } from '@/domain/widget';

let last = '';

export function syncWidget(opts: Parameters<typeof widgetTimeline>[0] & { entries: Entry[] }): void {
  if (Platform.OS !== 'ios') return;
  const list = widgetTimeline(opts);
  // Nothing new to show: leave the widget as it is (iOS counts reloads).
  const same = JSON.stringify([opts.trip.id, list.map((e, i) => [i ? e.at : '', e.props])]);
  if (same === last) return;
  last = same;
  void import('@/widgets/NextUp').then(({ default: widget }) => widget.updateTimeline(list.map((e) => ({ date: new Date(e.at), props: e.props })))).catch(() => (last = ''));
}

/** Signing out empties the widget. */
export function clearWidget(): void {
  if (Platform.OS !== 'ios') return;
  last = '';
  void import('@/widgets/NextUp').then(({ default: widget }) => widget.updateSnapshot(EMPTY_WIDGET)).catch(() => undefined);
}
