import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useAuth } from '@/providers/AuthProvider';
import { colors } from '@/theme/tokens';

/**
 * iPhone (V3.0): the sign-in email link opens the app here. AuthProvider reads the session from
 * the link; this screen waits for it, then goes to Trips (or back to sign-in with the reason).
 */
export default function AuthCallback() {
  const { session, linkError } = useAuth();
  if (session) return <Redirect href="/trips" />;
  if (linkError) return <Redirect href="/sign-in" />;
  return (
    <View style={styles.page} accessibilityLabel="Signing in">
      <ActivityIndicator color={colors.accent} size="large" />
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg } });
