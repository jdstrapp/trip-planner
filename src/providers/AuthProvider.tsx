import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import * as Linking from 'expo-linking';
import { Platform } from 'react-native';

import { supabase } from '@/data/supabase/client';
import { parseAuthLink } from '@/lib/authLink';

type AuthState = {
  /** True until the stored session (or one arriving in the URL) has been read. */
  loading: boolean;
  session: Session | null;
  signOut: () => Promise<void>;
  /** iPhone: why the last sign-in link did not work (expired, used), until the next try. */
  linkError: string | null;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children, onSignedOut }: { children: ReactNode; onSignedOut?: () => void }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      // Drop all cached private data the moment the session ends.
      if (event === 'SIGNED_OUT') onSignedOut?.();
      setSession(next);
      setLoading(false);
    });
    // iPhone: the sign-in email link opens the app with the session in the link.
    let linkSub: { remove: () => void } | null = null;
    if (Platform.OS !== 'web') {
      const handle = (url: string | null) => {
        const link = parseAuthLink(url);
        if (link.kind === 'error') setLinkError(link.message);
        if (link.kind !== 'session') return;
        setLinkError(null);
        void supabase.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken }).then(({ error }) => {
          if (error) setLinkError(error.message);
        });
      };
      void Linking.getInitialURL().then(handle);
      linkSub = Linking.addEventListener('url', (ev) => handle(ev.url));
    }
    return () => {
      active = false;
      data.subscription.unsubscribe();
      linkSub?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      loading,
      session,
      signOut: async () => {
        // scope 'local' revokes this browser's session on the server. It deliberately leaves the
        // Claude connector's separate session connected (disconnect that from the menu instead).
        await supabase.auth.signOut({ scope: 'local' });
        onSignedOut?.();
        setSession(null);
      },
      linkError,
    }),
    [loading, session, onSignedOut, linkError],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
