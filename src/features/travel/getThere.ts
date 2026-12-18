// Get me there on the iPhone (doc 14 §4): open the app if it is installed, else its web link.
// Opening a maps or ride app never books anything.
import * as Clipboard from 'expo-clipboard';
import { ActionSheetIOS, Linking } from 'react-native';

import type { DirectionsApp } from './settings';
import { directionsApps, rideApps, type Dest, type TravelMode } from './travel';

export async function openApp(app: string, web: string) {
  if (await Linking.canOpenURL(app).catch(() => false)) return Linking.openURL(app);
  return Linking.openURL(web);
}

/** Directions in the owner's directions app (Settings; Google Maps unless changed), from a mode button. */
export function directions(dest: Dest, mode: TravelMode, app: DirectionsApp = 'google') {
  const g = directionsApps(dest, mode)[{ google: 0, apple: 1, waze: 2 }[app]];
  return openApp(g.app, g.web);
}

/** The full choice: maps apps, the ride apps for the country, and copy the address. */
export function chooseGetThere(opts: { dest: Dest; mode: TravelMode; name: string; country: string | null; copyText: string; onAskTheWay?: () => void }) {
  const maps = directionsApps(opts.dest, opts.mode);
  const rides =
    opts.dest.lat != null && opts.dest.lng != null
      ? rideApps(opts.country, {
          lat: opts.dest.lat,
          lng: opts.dest.lng,
          name: opts.name,
        })
      : [];
  const actions: { label: string; run: () => unknown }[] = [
    ...maps.map((m) => ({ label: m.name, run: () => openApp(m.app, m.web) })),
    ...rides.map((r) => ({
      label: `Ride with ${r.name}`,
      run: () => Linking.openURL(r.url),
    })),
    ...(opts.onAskTheWay ? [{ label: 'Ask the way (show a driver)', run: opts.onAskTheWay }] : []),
    {
      label: 'Copy the address',
      run: () => Clipboard.setStringAsync(opts.copyText),
    },
  ];
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: `Get me there: ${opts.name}`,
      options: [...actions.map((a) => a.label), 'Cancel'],
      cancelButtonIndex: actions.length,
    },
    (i) => {
      if (i < actions.length) void actions[i].run();
    },
  );
}
