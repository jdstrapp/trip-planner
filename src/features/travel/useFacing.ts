// Which way the phone faces, from its compass (change request 64).
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';

import { headingMoved } from './compass';

/** The way the phone faces (true north when known, else magnetic), while location is allowed. */
export function useFacing(enabled: boolean): number | null {
  const [deg, setDeg] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let sub: Location.LocationSubscription | null = null;
    let gone = false;
    let last: number | null = null;
    void Location.watchHeadingAsync((h) => {
      const v = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
      if (v < 0 || !headingMoved(last, v)) return;
      last = v;
      setDeg(v);
    })
      .then((s) => {
        sub = s;
        if (gone) s.remove();
      })
      .catch(() => undefined);
    return () => {
      gone = true;
      sub?.remove();
    };
  }, [enabled]);
  return deg;
}
