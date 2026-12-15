// Google sends the owner back here after the Google Calendar sign-in (V1.2). The code is passed
// to the gcal server function, which swaps it for the token and keeps it there; then the owner
// goes back to where they started.
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Notice } from '@/components/ui';
import { finishGoogleSignIn, RETURN_KEY } from '@/data/gcal';
import { appBase } from '@/lib/windows';
import { colors, font, space } from '@/theme/tokens';

/** The app path to go back to (only a path inside the app, never another site). */
function backPath(): string {
  const saved = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(RETURN_KEY);
  const base = appBase();
  if (!saved || !saved.startsWith(base)) return '/trips';
  return `/${saved.slice(base.length)}`;
}

export default function GoogleCallback() {
  const { code, state, error } = useLocalSearchParams<{ code?: string; state?: string; error?: string }>();
  const qc = useQueryClient();
  const [done, setDone] = useState<{ ok: boolean; text: string } | null>(null);
  const started = useRef(false);
  const missing = !!error || !code || !state;
  const result = missing
    ? { ok: false, text: error === 'access_denied' ? 'Google Calendar was not connected: access was not allowed.' : 'Google did not send the sign-in back. Try Connect again.' }
    : done;

  useEffect(() => {
    if (started.current || missing) return;
    started.current = true;
    finishGoogleSignIn(code, state)
      .then((r) => {
        void qc.invalidateQueries({ queryKey: ['google-status'] });
        setDone({ ok: true, text: `Google Calendar connected${r.email ? ` as ${r.email}` : ''}. Turn sync on for a trip in its Share menu.` });
      })
      .catch((e) => setDone({ ok: false, text: e instanceof Error ? e.message : 'The sign-in did not finish. Try Connect again.' }));
  }, [code, state, missing, qc]);

  const back = () => {
    const to = backPath();
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(RETURN_KEY);
    router.replace(to as never);
  };

  return (
    <View style={styles.page}>
      <View style={styles.box}>
        <Text accessibilityRole="header" style={styles.h1}>
          Google Calendar
        </Text>
        {result ? <Notice tone={result.ok ? 'success' : 'error'}>{result.text}</Notice> : <Text style={styles.body}>Finishing the connection…</Text>}
        {result ? <Button label="Back to Trip Planner" onPress={back} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.lg, backgroundColor: colors.bg },
  box: { maxWidth: 460, width: '100%', gap: space.md },
  h1: { fontFamily: font.family, fontSize: 20, fontWeight: '700', color: colors.ink },
  body: { fontFamily: font.family, fontSize: 15, color: colors.ink },
});
