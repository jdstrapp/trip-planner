// Get me there on the iPhone (doc 14 §4): open the app if it is installed, else its web link.
// Opening a maps or ride app never books anything.
import { Linking } from 'react-native';

import type { DirectionsApp } from './settings';
import { directionsApps, type Dest, type TravelChoice, type TravelMode } from './travel';

export async function openApp(app: string, web: string) {
  if (await Linking.canOpenURL(app).catch(() => false)) return Linking.openURL(app);
  return Linking.openURL(web);
}

/** Directions in the owner's directions app (Settings; Google Maps unless changed), from a mode button. */
export function directions(dest: Dest, mode: TravelMode, app: DirectionsApp = 'google') {
  const g = directionsApps(dest, mode)[{ google: 0, apple: 1, waze: 2 }[app]];
  return openApp(g.app, g.web);
}

const GMODE = { walk: 'walking', bike: 'bicycling', transit: 'transit', drive: 'driving' } as const;

/** Straight to the way of getting there chosen last (change request 41). Ride opens the ride app;
 * with no ride app for this country it cannot, and the caller opens the directions box instead. */
export function goDirect(dest: Dest, mode: TravelChoice, app: DirectionsApp, rideUrl: string | null): boolean {
  if (mode === 'ride') {
    if (!rideUrl) return false;
    void Linking.openURL(rideUrl);
    return true;
  }
  void directions(dest, GMODE[mode], app);
  return true;
}
