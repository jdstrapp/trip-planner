export type PublicConfig = {
  supabaseUrl: string;
  supabasePublishableKey: string;
  buildSha: string;
  /** Google Maps browser key: public by design, locked to this site and the Maps JavaScript API. Empty: maps are off. */
  mapsBrowserKey: string;
  /** Google Map ID (needed for map markers). Not secret. */
  mapsMapId: string;
};

/** Validates the public build configuration and refuses anything that looks like a secret. */
export function readPublicConfig(env: Record<string, string | undefined>): PublicConfig {
  const supabaseUrl = env.EXPO_PUBLIC_SUPABASE_URL ?? '';
  const supabasePublishableKey = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(supabaseUrl)) {
    throw new Error('EXPO_PUBLIC_SUPABASE_URL is missing or not a Supabase project URL.');
  }
  if (!supabasePublishableKey.startsWith('sb_publishable_')) {
    throw new Error('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be a publishable key (sb_publishable_...).');
  }
  const mapsBrowserKey = (env.EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ?? '').trim();
  // A browser key is an "AIza..." Google key; anything else (e.g. a pasted secret) is refused.
  if (mapsBrowserKey && !/^AIza[0-9A-Za-z_-]{35}$/.test(mapsBrowserKey)) {
    throw new Error('EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY must be a Google browser API key (AIza...).');
  }
  return {
    supabaseUrl,
    supabasePublishableKey,
    buildSha: (env.EXPO_PUBLIC_BUILD_SHA ?? 'local').slice(0, 7),
    mapsBrowserKey,
    mapsMapId: (env.EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID ?? '').trim() || 'DEMO_MAP_ID',
  };
}
