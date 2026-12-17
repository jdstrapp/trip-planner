import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { publicConfig } from '@/config/env';
import { createAuthStorage, createMemoryStore } from './authStorage';
import './polyfills';

const isWeb = Platform.OS === 'web';

const hasBrowserStorage =
  isWeb &&
  typeof window !== 'undefined' &&
  typeof window.localStorage !== 'undefined' &&
  typeof window.sessionStorage !== 'undefined';

/** Web: the "Remember me" storage. On the iPhone the session is always kept (in AsyncStorage). */
export const authStorage = hasBrowserStorage
  ? createAuthStorage(window.localStorage, window.sessionStorage)
  : createAuthStorage(createMemoryStore(), createMemoryStore());

export const supabase = createClient(publicConfig.supabaseUrl, publicConfig.supabasePublishableKey, {
  auth: {
    storage: isWeb ? authStorage : AsyncStorage,
    persistSession: true,
    autoRefreshToken: true,
    // Web: the email link returns with the session in the URL; the client reads it on load.
    // iPhone: the link opens the app, which reads the session itself (see AuthProvider).
    // Implicit flow works when the link opens in a different browser context (e.g. a
    // phone's mail app), which PKCE does not.
    detectSessionInUrl: isWeb,
    flowType: 'implicit',
  },
});

// iPhone: refresh the session only while the app is in front (Supabase's advice for React Native).
if (!isWeb) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void supabase.auth.startAutoRefresh();
    else void supabase.auth.stopAutoRefresh();
  });
}
