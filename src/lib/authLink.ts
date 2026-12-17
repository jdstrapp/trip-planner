// iPhone sign-in (V3.0): the email link opens the app at tripplanner://auth-callback with the
// session in the URL fragment (implicit flow), or an error. Pure parsing, tested in tests/authLink.test.ts.

export const NATIVE_REDIRECT_URL = 'tripplanner://auth-callback';

export type AuthLink =
  | { kind: 'session'; accessToken: string; refreshToken: string }
  | { kind: 'error'; message: string }
  | { kind: 'none' };

/** Reads the tokens (or the error) Supabase put on the return link. */
export function parseAuthLink(url: string | null | undefined): AuthLink {
  if (!url || !url.includes('auth-callback')) return { kind: 'none' };
  const params = new URLSearchParams();
  const hash = url.indexOf('#');
  const query = url.indexOf('?');
  for (const part of [query >= 0 ? url.slice(query + 1, hash > query ? hash : undefined) : '', hash >= 0 ? url.slice(hash + 1) : '']) {
    for (const pair of part.split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      const k = decodeURIComponent((eq >= 0 ? pair.slice(0, eq) : pair).replace(/\+/g, ' '));
      const v = eq >= 0 ? decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' ')) : '';
      params.set(k, v);
    }
  }
  const error = params.get('error_description') ?? params.get('error');
  if (error) return { kind: 'error', message: error };
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken) return { kind: 'session', accessToken, refreshToken };
  return { kind: 'none' };
}
