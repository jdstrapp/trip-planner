import { describe, expect, it } from 'vitest';

import { parseAuthLink } from '@/lib/authLink';

describe('parseAuthLink (iPhone sign-in link)', () => {
  it('reads the session from the fragment', () => {
    expect(parseAuthLink('tripplanner://auth-callback#access_token=a.b.c&refresh_token=r1&token_type=bearer&type=magiclink')).toEqual({
      kind: 'session',
      accessToken: 'a.b.c',
      refreshToken: 'r1',
    });
  });

  it('reports an expired or used link', () => {
    expect(parseAuthLink('tripplanner://auth-callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')).toEqual({
      kind: 'error',
      message: 'Email link is invalid or has expired',
    });
  });

  it('reads an error in the query too', () => {
    expect(parseAuthLink('tripplanner://auth-callback?error=server_error')).toEqual({ kind: 'error', message: 'server_error' });
  });

  it('ignores other links and links without tokens', () => {
    expect(parseAuthLink('tripplanner://trips')).toEqual({ kind: 'none' });
    expect(parseAuthLink('tripplanner://auth-callback')).toEqual({ kind: 'none' });
    expect(parseAuthLink('tripplanner://auth-callback#access_token=only')).toEqual({ kind: 'none' });
    expect(parseAuthLink(null)).toEqual({ kind: 'none' });
  });
});
