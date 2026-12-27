// Something shared to Trip Planner from another app (V3.4) opens the app at an address of Expo's
// own; this sends it to the Share screen. Every other link opens as before.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return new URL(path).hostname === 'expo-sharing' ? '/share' : path;
  } catch {
    return path;
  }
}
