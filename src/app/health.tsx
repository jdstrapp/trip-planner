import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { publicConfig } from '@/config/env';
import { useAuth } from '@/providers/AuthProvider';
import { colors, font, space } from '@/theme/tokens';

type Check = 'checking' | 'ok' | 'failed';

/** Public status page: shows build and service reachability, never private data. */
export default function Health() {
  const { session } = useAuth();
  const [auth, setAuth] = useState<Check>('checking');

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
});
