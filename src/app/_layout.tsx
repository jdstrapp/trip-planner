import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from '@/providers/AuthProvider';
import { colors } from '@/theme/tokens';

// Supabase builds the Claude connector approval address from the site URL plus a path, which can
// leave a double slash (/trip-planner//oauth/consent). Collapse it before the router reads the URL.
const DOUBLE_SLASH = /\/{2,}/g;
if (typeof window !== 'undefined' && window.location.pathname.includes('//')) {
  const { pathname, search, hash } = window.location;
  window.history.replaceState(null, '', pathname.replace(DOUBLE_SLASH, '/') + search + hash);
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
      {/* Handles its own signed-out case: remembers the request and sends the owner to sign in. */}
      <Stack.Screen name="oauth/consent" options={{ title: 'Connect Claude · Trip Planner' }} />
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="trips" options={{ title: 'Trips · Trip Planner' }} />
        <Stack.Screen name="trip/[id]" options={{ title: 'Trip · Trip Planner' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" options={{ title: 'Sign in · Trip Planner' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true } } }),
  );
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider onSignedOut={() => queryClient.clear()}>
          <StatusBar style="dark" />
          <RootNavigator />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});
