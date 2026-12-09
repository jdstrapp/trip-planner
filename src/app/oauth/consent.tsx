import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Notice } from '@/components/ui';
import { supabase } from '@/data/supabase/client';
import { clearPendingConsent, readPendingConsent, savePendingConsent } from '@/lib/pendingConsent';
import { useAuth } from '@/providers/AuthProvider';
import { colors, font, space } from '@/theme/tokens';

type Details = { id: string; clientName: string; redirectHost: string };
type State =
  | { kind: 'loading' }
  | { kind: 'ask'; details: Details }
  | { kind: 'leaving'; message: string }
  | { kind: 'error'; message: string };

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Approval page for the Claude connector (docs/13-claude-connector.md §3). Supabase Auth's
 * OAuth server sends the browser here with ?authorization_id=...; the signed-in owner approves
 * or denies, and is sent back to Claude.
 */
export default function OAuthConsent() {
  const { session } = useAuth();
  const params = useLocalSearchParams<{ authorization_id?: string }>();
  const authorizationId = (typeof params.authorization_id === 'string' && params.authorization_id) || readPendingConsent();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null);

  useEffect(() => {
    if (!session || !authorizationId) return;
    let active = true;
    clearPendingConsent();
    supabase.auth.oauth.getAuthorizationDetails(authorizationId).then(({ data, error }) => {
      if (!active) return;
      if (error || !data) {
        setState({ kind: 'error', message: 'This approval request has expired or is not valid. Start connecting again from Claude.' });
      } else if ('authorization_id' in data) {
        setState({
          kind: 'ask',
          details: { id: data.authorization_id, clientName: data.client.name || 'An app', redirectHost: hostOf(data.redirect_uri) },
        });
      } else {
        // Already approved earlier: go straight back.
        setState({ kind: 'leaving', message: 'Already approved. Returning to Claude…' });
        window.location.assign(data.redirect_url);
      }
    });
    return () => {
      active = false;
    };
  }, [session, authorizationId]);

  if (!authorizationId) {
    return (
      <Page>
        <Notice tone="error">There is no approval request here. Start connecting from Claude.</Notice>
      </Page>
    );
  }

  if (!session) {
    // Keep the request through the email sign-in link, then come back here.
    savePendingConsent(authorizationId);
    return <Redirect href="/sign-in" />;
  }

  async function decide(approve: boolean, id: string) {
    setBusy(approve ? 'approve' : 'deny');
    const { data, error } = approve
      ? await supabase.auth.oauth.approveAuthorization(id)
      : await supabase.auth.oauth.denyAuthorization(id);
    setBusy(null);
    if (error || !data) {
      setState({ kind: 'error', message: 'That did not go through. Start connecting again from Claude.' });
      return;
    }
    setState({ kind: 'leaving', message: approve ? 'Approved. Returning to Claude…' : 'Denied. Returning to Claude…' });
    window.location.assign(data.redirect_url);
  }

  return (
    <Page>
      {state.kind === 'loading' ? <ActivityIndicator color={colors.accent} accessibilityLabel="Loading request" /> : null}
      {state.kind === 'error' ? <Notice tone="error">{state.message}</Notice> : null}
      {state.kind === 'leaving' ? <Notice tone="success">{state.message}</Notice> : null}
      {state.kind === 'ask' ? (
        <>
          <Text style={styles.lead}>
            <Text style={styles.strong}>{state.details.clientName}</Text> wants to read and change your trips.
          </Text>
          <View style={styles.list}>
            <Text style={styles.item}>• See your trips and entries</Text>
            <Text style={styles.item}>• Add trips, and add or change entries (marked To check for you to review)</Text>
            <Text style={styles.item}>• Archive or restore entries (archiving is reversible and never cancels anything with a provider)</Text>
            <Text style={styles.item}>• It cannot delete anything, publish trips, or book, cancel or pay with providers</Text>
          </View>
          <Text style={styles.mute}>
            After you approve, you go back to {state.details.redirectHost}. You can disconnect at any time from the
            app&rsquo;s menu or from Claude&rsquo;s settings.
          </Text>
          <View style={styles.buttons}>
            <Button label="Approve" onPress={() => decide(true, state.details.id)} busy={busy === 'approve'} disabled={!!busy} />
            <Button label="Deny" variant="secondary" onPress={() => decide(false, state.details.id)} busy={busy === 'deny'} disabled={!!busy} />
          </View>
        </>
      ) : null}
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>
          Connect Claude
        </Text>
        {children}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: space.lg, backgroundColor: colors.bg },
  card: {
    width: '100%',
    maxWidth: 460,
    gap: space.lg,
    padding: space.xl,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  title: { fontFamily: font.family, fontSize: 24, fontWeight: '700', color: colors.ink },
  lead: { fontFamily: font.family, fontSize: 16, color: colors.ink, lineHeight: 22 },
  strong: { fontWeight: '700' },
  list: { gap: space.xs },
  item: { fontFamily: font.family, fontSize: 15, color: colors.ink, lineHeight: 21 },
  mute: { fontFamily: font.family, fontSize: 13, color: colors.mute, lineHeight: 18 },
  buttons: { flexDirection: 'row', gap: space.md },
});
