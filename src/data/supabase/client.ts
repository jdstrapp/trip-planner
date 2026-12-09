import { createClient } from '@supabase/supabase-js';

import { publicConfig } from '@/config/env';
import { createAuthStorage, createMemoryStore } from './authStorage';

const hasBrowserStorage =
  typeof window !== 'undefined' &&
  typeof window.localStorage !== 'undefined' &&
  typeof window.sessionStorage !== 'undefined';

export const authStorage = hasBrowserStorage
  ? createAuthStorage(window.localStorage, window.sessionStorage)
  : createAuthStorage(createMemoryStore(), createMemoryStore());

export const supabase = createClient(publicConfig.supabaseUrl, publicConfig.supabasePublishableKey, {
  auth: {
    storage: authStorage,
    persistSession: true,
    autoRefreshToken: true,
    // The email link returns with the session in the URL; the client reads it on load.
    // Implicit flow works when the link opens in a different browser context (e.g. a
    // phone's mail app), which PKCE does not.
    detectSessionInUrl: true,
    flowType: 'implicit',
  },
});
