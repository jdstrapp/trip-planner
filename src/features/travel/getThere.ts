// Get me there on the iPhone (doc 14 §4): open the app if it is installed, else its web link.
// Opening a maps or ride app never books anything.
import { Linking } from 'react-native';

import type { DirectionsApp } from './settings';
import { directionsApps, type Dest, type TravelMode } from './travel';

export async function openApp(app: string, web: string) {
  if (await Linking.canOpenURL(app).catch(() => false)) return Linking.openURL(app);
  return Linking.openURL(web);
}

/** Directions in the owner's directions app (Settings; Google Maps unless changed), from a mode button. */
export function directions(dest: Dest, mode: TravelMode, app: DirectionsApp = 'google') {
  const g = directionsApps(dest, mode)[{ google: 0, apple: 1, waze: 2 }[app]];
  return openApp(g.app, g.web);
}
