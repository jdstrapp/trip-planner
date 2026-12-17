import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Button, Field, Notice } from '@/components/ui';
import { authStorage, supabase } from '@/data/supabase/client';
import { buildEmailRedirectUrl } from '@/data/supabase/redirect';
import { NATIVE_REDIRECT_URL } from '@/lib/authLink';
import { useAuth } from '@/providers/AuthProvider';
import { describeSignInError, isPlausibleEmail } from '@/data/supabase/signInErrors';
import { readPendingConsent } from '@/lib/pendingConsent';
import { colors, font, space } from '@/theme/tokens';

const RESEND_SECONDS = 60; // matches auth.email.max_frequency in supabase/config.jsonc
const isWeb = Platform.OS === 'web';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const [remember, setRemember] = useState(() => authStorage.getRemember());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [connecting] = useState(() => isWeb && !!readPendingConsent());
  const { linkError } = useAuth();

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function send() {
    const address = email.trim();
    if (!isPlausibleEmail(address)) {
      setError('Enter a valid email address.');
      return;
    }
    setBusy(true);
    setError(null);
    authStorage.setRemember(remember);
    const baseUrl = Constants.expoConfig?.experiments?.baseUrl;
    const { error: err } = await supabase.auth.signInWithOtp({
      email: address,
      options: {
        // Sign-ups are disabled: only the existing owner account can receive a link.
        shouldCreateUser: false,
        // iPhone (V3.0): the link opens the app, which reads the session from it.
        emailRedirectTo: isWeb ? buildEmailRedirectUrl(window.location.origin, baseUrl) : NATIVE_REDIRECT_URL,
      },
    });
    setBusy(false);
    if (err) {
      setError(describeSignInError(err));
      return;
    }
    setSentTo(address);
    setCooldown(RESEND_SECONDS);
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>
          Trip Planner
        </Text>
        <Text style={styles.subtitle}>Sign in with a link sent to your email.</Text>

        {connecting && !sentTo ? (
          <Notice tone="info">Sign in to finish connecting Claude to your trips.</Notice>
        ) : null}
        {sentTo ? (
          <Notice tone="success">
            {isWeb
              ? `Check ${sentTo} for a sign-in link and open it in this browser. The link works once and expires after an hour.`
              : `Check ${sentTo} for a sign-in link and open it on this iPhone: it opens Trip Planner. The link works once and expires after an hour.`}
          </Notice>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {!error && !sentTo && linkError ? (
          <Notice tone="error">That sign-in link did not work ({linkError}). Send a new one.</Notice>
        ) : null}

        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          onSubmitEditing={() => cooldown === 0 && !busy && send()}
          autoCapitalize="none"
          autoComplete="email"
          autoCorrect={false}
          inputMode="email"
          keyboardType="email-address"
          placeholder="you@example.com"
        />

        {/* The iPhone app always keeps you signed in; Remember me is for shared computers. */}
        {isWeb ? (
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: remember }}
          accessibilityLabel="Remember me on this device"
          onPress={() => setRemember((r) => !r)}
          style={styles.rememberRow}
        >
          <Switch
            value={remember}
            onValueChange={setRemember}
            trackColor={{ true: colors.accent, false: colors.line }}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <View style={styles.rememberText}>
            <Text style={styles.rememberLabel}>Remember me on this device</Text>
            <Text style={styles.hint}>
              Turn off on shared computers: you will be signed out when the tab closes.
            </Text>
          </View>
        </Pressable>
        ) : null}

        <Button
          label={cooldown > 0 ? `Send again in ${cooldown}s` : sentTo ? 'Send a new link' : 'Email me a sign-in link'}
          onPress={send}
          busy={busy}
          disabled={cooldown > 0}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.lg,
    backgroundColor: colors.bg,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    gap: space.lg,
    padding: space.xl,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  title: { fontFamily: font.family, fontSize: 26, fontWeight: '700', color: colors.ink },
  subtitle: { fontFamily: font.family, fontSize: 15, color: colors.mute, marginTop: -space.sm },
  rememberRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  rememberText: { flex: 1, gap: 2 },
  rememberLabel: { fontFamily: font.family, fontSize: 15, color: colors.ink },
  hint: { fontFamily: font.family, fontSize: 13, color: colors.mute },
});
