import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useProfile, useUpdateProfile } from '@/data/hooks';
import { DEFAULT_BREAKFAST_TIME } from '@/data/models';
import { formatTime } from '@/domain/time';
import { useAuth } from '@/providers/AuthProvider';
import { colors, font, space } from '@/theme/tokens';
import { ConnectedApps } from './ConnectedApps';
import { Button, MenuChip } from './ui';

/** Breakfast start choices, 05:00 to 10:00 in half hours. */
const BREAKFAST_TIMES = Array.from({ length: 11 }, (_, i) => `${String(5 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** Top bar: brand or trip title on the left, time format and sign-out on the right. */
export function AppBar({ left }: { left?: ReactNode }) {
  const { signOut } = useAuth();
  const profile = useProfile();
  const update = useUpdateProfile();
  const [signingOut, setSigningOut] = useState(false);

  return (
    <View style={styles.bar}>
      <View style={styles.left}>
        {left ?? (
          <Text accessibilityRole="header" style={styles.brand}>
            Trip Planner
          </Text>
        )}
      </View>
      <View style={styles.right}>
        {profile.data ? (
          <MenuChip
            label="Time format"
            value={profile.data.time_format}
            options={[
              { value: '24h', label: '24-hour (15:30)' },
              { value: '12h', label: '12-hour (3:30 pm)' },
            ]}
            onChange={(v) => update.mutate({ id: profile.data!.id, patch: { time_format: v } })}
          />
        ) : null}
        {profile.data ? (
          <MenuChip
            label="Breakfast time"
            value={profile.data.ui_preferences?.breakfast_time ?? DEFAULT_BREAKFAST_TIME}
            options={BREAKFAST_TIMES.map((v) => ({
              value: v,
              label: `Breakfast ${formatTime(v, profile.data!.time_format)}`,
              hint: 'For new breakfasts at hotels with breakfast included',
            }))}
            onChange={(v) =>
              update.mutate({ id: profile.data!.id, patch: { ui_preferences: { ...profile.data!.ui_preferences, breakfast_time: v } } })
            }
          />
        ) : null}
        <ConnectedApps />
        <Button
          label="Sign out"
          variant="secondary"
          compact
          busy={signingOut}
          onPress={async () => {
            setSigningOut(true);
            try {
              await signOut();
            } finally {
              setSigningOut(false);
            }
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    backgroundColor: colors.side,
    minHeight: 56,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  right: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  brand: { fontFamily: font.family, fontSize: 17, fontWeight: '700', color: colors.sideInk },
});
