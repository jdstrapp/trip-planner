// Where the phone is, in words, for What's this? and a new journal place (V3.4). Apple's own
// address lookup; asked only when the owner opens one of those screens, never stored.
import * as Location from 'expo-location';

export type Spot = { address: string | null; town: string | null; country: string | null; name: string | null };
const NOWHERE: Spot = { address: null, town: null, country: null, name: null };

export async function spotAt(at: { lat: number; lng: number } | null): Promise<Spot> {
  if (!at) return NOWHERE;
  try {
    const a = (await Location.reverseGeocodeAsync({ latitude: at.lat, longitude: at.lng }))[0];
    if (!a) return NOWHERE;
    const street = [a.streetNumber, a.street].filter(Boolean).join(' ') || null;
    // Apple's name is a landmark's name, or just the street address again.
    const name = a.name && a.name !== street && a.name !== a.street && !/^\d/.test(a.name) ? a.name : null;
    return { address: [name, street, a.district].filter(Boolean).join(', ') || null, town: a.city ?? a.subregion ?? a.region ?? null, country: a.country ?? null, name };
  } catch {
    return NOWHERE;
  }
}

/** Where the phone is right now, as exactly as it can say within 8 seconds; else the last known. */
export async function exactly(last: { lat: number; lng: number } | null): Promise<{ lat: number; lng: number } | null> {
  if (!last) return null;
  const slow = new Promise<null>((done) => setTimeout(() => done(null), 8000));
  const now = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null);
  const p = await Promise.race([now, slow]);
  return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : last;
}
