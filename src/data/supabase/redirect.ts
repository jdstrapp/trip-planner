/**
 * The URL the sign-in email link returns to: the app root under the site base path,
 * e.g. https://jdstrapp.github.io/trip-planner/ or http://localhost:8081/trip-planner/.
 * It must match one of the redirect URLs allowed in supabase/config.jsonc.
 */
export function buildEmailRedirectUrl(origin: string, baseUrl: string | undefined): string {
  const base = (baseUrl ?? '').replace(/^\/*/, '/').replace(/\/*$/, '');
  return `${origin.replace(/\/+$/, '')}${base === '/' ? '' : base}/`;
}
