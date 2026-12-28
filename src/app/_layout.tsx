import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Button } from '@/components/ui';
import { clearSavedLegs } from '@/data/maps';
import { PushListener } from '@/features/alerts/push';
import { clearWidget } from '@/features/widget/sync';
import { WidgetKeeper } from '@/features/widget/WidgetKeeper';
import { clearOfflineCopy, startOfflineCopy } from '@/features/travel/offlineSync';
import { installErrorLog, logError } from '@/lib/errorLog';
import { postChanged, useWindowMessages } from '@/lib/windows';
import { AuthProvider, useAuth } from '@/providers/AuthProvider';
import { colors, font, space } from '@/theme/tokens';

// Errors nothing else caught go to the owner's error log (Phase 7).
installErrorLog();

// Supabase builds the Claude connector approval address from the site URL plus a path, which can
// leave a double slash (/trip-planner//oauth/consent). Collapse it before the router reads the URL.
const DOUBLE_SLASH = /\/{2,}/g;
if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location.pathname.includes('//')) {
  const { pathname, search, hash } = window.location;
  window.history.replaceState(null, '', pathname.replace(DOUBLE_SLASH, '/') + search + hash);
}

// Keyboard focus ring for every clickable thing and field (colour system: teal 600), shown only
// for keyboard focus, never after a mouse click.
if (typeof document !== 'undefined' && !document.getElementById('focus-ring')) {
  const style = document.createElement('style');
  style.id = 'focus-ring';
  style.textContent = `
    [role="button"]:focus-visible, [role="checkbox"]:focus-visible, [role="radio"]:focus-visible,
    [role="menuitem"]:focus-visible, [role="link"]:focus-visible, a:focus-visible,
    input:focus-visible, textarea:focus-visible {
      outline: 2px solid ${colors.accent} !important; outline-offset: 2px;
    }
    input:focus, textarea:focus { border-color: ${colors.accent} !important; }
  `;
  document.head.appendChild(style);
}

/** Reloads this window's data when another window of the app saved something. */
function WindowSync() {
  const qc = useQueryClient();
  useWindowMessages('*', (m) => {
    if (m.type === 'changed') void qc.invalidateQueries();
  });
  return null;
}

function RootNavigator() {
  const { loading, session } = useAuth();

  // Never render private or sign-in screens until the session state is known, so a
  // returning owner does not see a flash of the sign-in page (and vice versa).
  if (loading) {
    return (
      <View style={styles.loading} accessibilityLabel="Loading">
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  const signedIn = !!session;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="health" options={{ title: 'Status · Trip Planner' }} />
      <Stack.Screen name="privacy" options={{ title: 'Privacy · Trip Planner' }} />
      {/* Handles its own signed-out case: remembers the request and sends the owner to sign in. */}
      <Stack.Screen name="oauth/consent" options={{ title: 'Connect Claude · Trip Planner' }} />
      {/* A published trip (Phase 6): open to everyone, signed in or not; read only. */}
      <Stack.Screen name="p/[slug]" options={{ title: 'Trip · Trip Planner' }} />
      <Stack.Screen name="pwindow" options={{ title: 'Trip · Trip Planner' }} />
      {/* iPhone: the sign-in email link opens the app here (V3.0). */}
      <Stack.Screen name="auth-callback" options={{ title: 'Signing in · Trip Planner' }} />
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="trips" options={{ title: 'Trips · Trip Planner' }} />
        <Stack.Screen name="trip/[id]" options={{ title: 'Trip · Trip Planner', gestureEnabled: false }} />
        {/* iPhone: what another app shared (V3.4). */}
        <Stack.Screen name="share" options={{ title: 'Save to a trip · Trip Planner' }} />
        <Stack.Screen name="window" options={{ title: 'Trip Planner' }} />
        <Stack.Screen name="google-callback" options={{ title: 'Google Calendar · Trip Planner' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" options={{ title: 'Sign in · Trip Planner' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        // A save in any window tells the trip's other windows to reload (pop-outs, change H).
        mutationCache: new MutationCache({ onSuccess: () => postChanged(), onError: (e) => logError(e) }),
        // A failed load is shown on screen and saved to the error log.
        queryCache: new QueryCache({ onError: (e) => logError(e) }),
        defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true } },
      }),
  );
  // The iPhone keeps an offline copy of the trips (V3.2); nothing on the website.
  useEffect(() => startOfflineCopy(queryClient), [queryClient]);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider
          onSignedOut={() => {
            queryClient.clear();
            clearSavedLegs();
            void clearOfflineCopy();
            clearWidget();
          }}
        >
          <StatusBar style={Platform.OS === 'ios' ? 'auto' : 'dark'} />
          <WindowSync />
          {/* iPhone: push addresses and notification taps (V3.3); nothing on the website. */}
          <PushListener />
          <WidgetKeeper />
          <RootNavigator />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

/**
 * Shown instead of a blank page when a screen breaks (Phase 7). The error is saved to the log;
 * Reload starts the page again. Saved data is never affected.
 */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  useEffect(() => {
    logError(error);
  }, [error]);
  return (
    <View style={styles.loading}>
      <View style={styles.broken}>
        <Text accessibilityRole="header" style={styles.h1}>
          Something went wrong on this page
        </Text>
        <Text style={styles.body}>Your trips are safe: nothing was lost. Reload the page to carry on. If it keeps happening, the Status page lists the error.</Text>
        <View style={styles.actions}>
          <Button
            label="Reload"
            compact
            onPress={() => {
              if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.reload();
              else void retry();
            }}
          />
          <Button label="Try again" variant="secondary" compact onPress={() => void retry()} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  broken: { maxWidth: 480, gap: space.md, padding: space.xl },
  h1: { fontFamily: font.family, fontSize: 22, fontWeight: '700', color: colors.ink },
  body: { fontFamily: font.family, fontSize: 15, color: colors.ink, lineHeight: 21 },
  actions: { flexDirection: 'row', gap: space.sm },
});
