export type PublicConfig = {
  supabaseUrl: string;
  supabasePublishableKey: string;
  buildSha: string;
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
  return {
    supabaseUrl,
    supabasePublishableKey,
    buildSha: (env.EXPO_PUBLIC_BUILD_SHA ?? 'local').slice(0, 7),
  };
}
