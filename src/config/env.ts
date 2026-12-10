// Public, build-time configuration. EXPO_PUBLIC_* values are compiled into the web bundle,
// so only non-secret values may be used here (project URL, publishable key, the site-locked
// Google Maps browser key and Map ID).
// Expo only inlines EXPO_PUBLIC_* when referenced literally as process.env.NAME.
import { readPublicConfig } from './readPublicConfig';

export const publicConfig = readPublicConfig({
  EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  EXPO_PUBLIC_BUILD_SHA: process.env.EXPO_PUBLIC_BUILD_SHA,
  EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: process.env.EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY,
  EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID: process.env.EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID,
});
