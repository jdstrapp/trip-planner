import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { publicConfig } from '@/config/env';
import { fetchClientErrors } from '@/data/repository';
import { supabase } from '@/data/supabase/client';
import { useAuth } from '@/providers/AuthProvider';
import { colors, font, space } from '@/theme/tokens';

type Check = 'checking' | 'ok' | 'failed';

/** Public status page: shows build and service reachability, never private data. */
export default function Health() {
  const { session } = useAuth();
  const [auth, setAuth] = useState<Check>('checking');
  const [db, setDb] = useState<Check>('checking');
  const errors = useQuery({ queryKey: ['client-errors'], queryFn: fetchClientErrors, enabled: !!session });

  // The database answers a public read (an address no trip has) without any private data.
  useEffect(() => {
    let live = true;
    void supabase.rpc('get_public_trip', { p_slug: 'status-check' }).then(({ error }) => live && setDb(error ? 'failed' : 'ok'));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${publicConfig.supabaseUrl}/auth/v1/health`, {
      headers: { apikey: publicConfig.supabasePublishableKey },
      signal: controller.signal,
    })
      .then((r) => setAuth(r.ok ? 'ok' : 'failed'))
      .catch(() => !controller.signal.aborted && setAuth('failed'));
    return () => controller.abort();
  }, []);

  const rows: [string, string][] = [
    ['App', 'up'],
    ['Version', `${Constants.expoConfig?.version ?? '?'} (${publicConfig.buildSha})`],
    ['Sign-in service', auth === 'checking' ? 'checking…' : auth === 'ok' ? 'reachable' : 'NOT reachable'],
    ['Database', db === 'checking' ? 'checking…' : db === 'ok' ? 'reachable' : 'NOT reachable'],
    ['Session', session ? 'signed in' : 'signed out'],
  ];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text accessibilityRole="header" style={styles.title}>
        Status
      </Text>
      <View style={styles.table}>
        {rows.map(([k, v]) => (
          <View key={k} style={styles.row}>
            <Text style={styles.key}>{k}</Text>
            <Text testID={`health-${k}`} style={[styles.value, v === 'NOT reachable' && { color: colors.red }]}>
              {v}
            </Text>
          </View>
        ))}
      </View>
      {session ? (
        <View style={{ gap: space.sm }}>
          <Text accessibilityRole="header" style={styles.h2}>
            Recent app errors
          </Text>
          {errors.isPending ? (
            <Text style={styles.key}>Loading…</Text>
          ) : errors.error ? (
            <Text style={[styles.key, { color: colors.red }]}>{errors.error.message}</Text>
          ) : !errors.data?.length ? (
            <Text style={styles.key}>None in the last 90 days.</Text>
          ) : (
            <View style={styles.table}>
              {errors.data.map((e) => (
                <View key={e.id} style={styles.errRow}>
                  <Text style={styles.errWhen}>
                    {new Date(e.at).toLocaleString()} · {e.location || 'app'} · {e.version}
                  </Text>
                  <Text style={styles.errText} selectable>
                    {e.message}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.xl, gap: space.lg, maxWidth: 560, width: '100%', alignSelf: 'center' },
  title: { fontFamily: font.family, fontSize: 24, fontWeight: '700', color: colors.ink },
  table: { borderWidth: 1, borderColor: colors.line, borderRadius: 8 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  key: { fontFamily: font.family, fontSize: 15, color: colors.mute },
  value: { fontFamily: font.family, fontSize: 15, color: colors.ink, fontWeight: '600' },
  h2: { fontFamily: font.family, fontSize: 17, fontWeight: '700', color: colors.ink },
  errRow: { padding: space.md, gap: 2, borderBottomWidth: 1, borderBottomColor: colors.line },
  errWhen: { fontFamily: font.family, fontSize: 12.5, color: colors.mute },
  errText: { fontFamily: font.family, fontSize: 14, color: colors.ink },
});
