import { describe, expect, it } from 'vitest';

import { readPublicConfig } from '@/config/readPublicConfig';
import { createAuthStorage, createMemoryStore, REMEMBER_KEY } from '@/data/supabase/authStorage';
import { buildEmailRedirectUrl } from '@/data/supabase/redirect';
import { describeSignInError, isPlausibleEmail } from '@/data/supabase/signInErrors';

describe('auth storage (remember me)', () => {
  it('defaults to remembering and keeps the session in local storage', () => {
    const local = createMemoryStore();
    const session = createMemoryStore();
    const s = createAuthStorage(local, session);
    expect(s.getRemember()).toBe(true);
    s.setItem('sb-token', 'abc');
    expect(local.getItem('sb-token')).toBe('abc');
    expect(session.getItem('sb-token')).toBeNull();
    expect(s.getItem('sb-token')).toBe('abc');
  });

  it('keeps the session only for the tab when remember me is off', () => {
    const local = createMemoryStore();
    const session = createMemoryStore();
    const s = createAuthStorage(local, session);
    s.setRemember(false);
    expect(local.getItem(REMEMBER_KEY)).toBe('false');
    s.setItem('sb-token', 'abc');
    expect(local.getItem('sb-token')).toBeNull();
    expect(session.getItem('sb-token')).toBe('abc');
  });

  it('moves the session when the choice changes and clears both on remove', () => {
    const local = createMemoryStore();
    const session = createMemoryStore();
    const s = createAuthStorage(local, session);
    s.setRemember(false);
    s.setItem('sb-token', 'one');
    s.setRemember(true);
    s.setItem('sb-token', 'two');
    expect(session.getItem('sb-token')).toBeNull();
    expect(local.getItem('sb-token')).toBe('two');
    s.removeItem('sb-token');
    expect(s.getItem('sb-token')).toBeNull();
  });

  it('honours the choice in a new tab (magic link opens a new tab)', () => {
    const local = createMemoryStore();
    createAuthStorage(local, createMemoryStore()).setRemember(false);
    const newTabSession = createMemoryStore();
    const newTab = createAuthStorage(local, newTabSession);
    newTab.setItem('sb-token', 'x');
    expect(newTabSession.getItem('sb-token')).toBe('x');
    expect(local.getItem('sb-token')).toBeNull();
  });
});

describe('email redirect URL', () => {
  it('returns the app root under the GitHub Pages base path', () => {
    expect(buildEmailRedirectUrl('https://jdstrapp.github.io', '/trip-planner')).toBe(
      'https://jdstrapp.github.io/trip-planner/',
    );
  });
  it('tolerates slashes in either part', () => {
    expect(buildEmailRedirectUrl('http://localhost:8081/', 'trip-planner/')).toBe(
      'http://localhost:8081/trip-planner/',
    );
  });
  it('works without a base path', () => {
    expect(buildEmailRedirectUrl('http://localhost:8081', undefined)).toBe('http://localhost:8081/');
    expect(buildEmailRedirectUrl('http://localhost:8081', '')).toBe('http://localhost:8081/');
  });
});

describe('public config', () => {
  const ok = {
    EXPO_PUBLIC_SUPABASE_URL: 'https://fhardgtsnacrrlndmtkn.supabase.co',
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abc',
  };
  it('accepts a project URL and publishable key', () => {
    expect(readPublicConfig(ok).buildSha).toBe('local');
    expect(readPublicConfig(ok).mapsBrowserKey).toBe('');
    expect(readPublicConfig({ ...ok, EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: 'AIza' + 'x'.repeat(35) }).mapsBrowserKey).toHaveLength(39);
    expect(() => readPublicConfig({ ...ok, EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: 'sk-ant-abc' })).toThrow();
  });
  it('refuses a secret key in the browser config', () => {
    expect(() => readPublicConfig({ ...ok, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abc' })).toThrow(
      /publishable/,
    );
  });
  it('refuses a legacy JWT key (which could be service_role)', () => {
    expect(() =>
      readPublicConfig({ ...ok, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'eyJhbGciOiJIUzI1NiJ9.x.y' }),
    ).toThrow();
  });
  it('refuses a missing URL', () => {
    expect(() => readPublicConfig({ ...ok, EXPO_PUBLIC_SUPABASE_URL: undefined })).toThrow(/URL/);
  });
});

describe('sign-in messages', () => {
  it('explains rate limits', () => {
    expect(describeSignInError({ status: 429, message: 'Email rate limit exceeded' })).toMatch(/Wait/);
  });
  it('explains that non-owner emails cannot sign in', () => {
    expect(describeSignInError({ status: 422, message: 'Signups not allowed for otp' })).toMatch(/cannot sign in/);
  });
  it('falls back to a generic message', () => {
    expect(describeSignInError({ message: 'something odd' })).toMatch(/Try again/);
  });
  it('checks email shape', () => {
    expect(isPlausibleEmail(' owner@example.com ')).toBe(true);
    expect(isPlausibleEmail('owner@example')).toBe(false);
    expect(isPlausibleEmail('')).toBe(false);
  });
});
