import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useProfile, useUpdateProfile } from '@/data/hooks';
import { DEFAULT_BREAKFAST_TIME } from '@/data/models';
import { formatTime } from '@/domain/time';
import { useAuth } from '@/providers/AuthProvider';
import { colors, font, space } from '@/theme/tokens';
import { ConnectedApps } from './ConnectedApps';
import { Icon } from './Icon';
import { Button, Dialog, IconButton, MenuChip, Notice } from './ui';

/** Breakfast start choices, 05:00 to 10:00 in half hours. */
const BREAKFAST_TIMES = Array.from({ length: 11 }, (_, i) => `${String(5 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/**
 * The account icon at the top right (owner change, Dec 10, 2026). Opens the preferences,
 * with Sign out quietly at the bottom.
 */
/** `light`: the round icon at the right of the trip's white top banner (change P). */
export function AccountMenu({ light }: { light?: boolean } = {}) {
  const { session, signOut } = useAuth();
  const profile = useProfile();
  const update = useUpdateProfile();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const p = profile.data;
  const save = (patch: Parameters<typeof update.mutate>[0]['patch']) => p && update.mutate({ id: p.id, patch });

  return (
    <>
      {light ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Preferences and account"
          {...({ title: 'Preferences and account' } as object)}
          onPress={() => setOpen(true)}
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.avatar, hovered && { backgroundColor: colors.sel }]}
        >
          <Icon name="user" size={16} color={colors.accent} />
        </Pressable>
      ) : (
        <IconButton label="Account and preferences" icon="user" onDark onPress={() => setOpen(true)} />
      )}
      <Dialog visible={open} title="Account and preferences" onClose={() => setOpen(false)} width={420}>
        <View style={styles.body}>
          {session?.user.email ? <Text style={styles.who}>Signed in as {session.user.email}</Text> : null}
          {update.error ? <Notice tone="error">Could not save the preference. Try again.</Notice> : null}
          {p ? (
            <View style={styles.prefs}>
              <Pref label="Times">
                <MenuChip
                  label="Time format"
                  value={p.time_format}
                  options={[
                    { value: '24h', label: '24-hour (15:30)' },
                    { value: '12h', label: '12-hour (3:30 pm)' },
                  ]}
                  onChange={(v) => save({ time_format: v })}
                />
              </Pref>
              <Pref label="Breakfast" hint="Start time for new breakfasts at stays with breakfast included.">
                <MenuChip
                  label="Breakfast time"
                  value={p.ui_preferences?.breakfast_time ?? DEFAULT_BREAKFAST_TIME}
                  options={BREAKFAST_TIMES.map((v) => ({ value: v, label: formatTime(v, p.time_format) }))}
                  onChange={(v) => save({ ui_preferences: { ...p.ui_preferences, breakfast_time: v } })}
                />
              </Pref>
              <Pref label="Maps" hint="Directions open in this app.">
                <MenuChip
                  label="Map app"
                  value={p.map_app}
                  options={[
                    { value: 'google', label: 'Google Maps' },
                    { value: 'apple', label: 'Apple Maps' },
                  ]}
                  onChange={(v) => save({ map_app: v })}
                />
              </Pref>
              <Pref label="Claude">
                <ConnectedApps />
              </Pref>
            </View>
          ) : null}
          <View style={styles.foot}>
            <Button
              label="Sign out"
              variant="link"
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
      </Dialog>
    </>
  );
}

function Pref({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={styles.pref}>
      <View style={styles.prefHead}>
        <Text style={styles.prefLabel}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.hover, alignItems: 'center', justifyContent: 'center' },
  body: { gap: space.md },
  who: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  prefs: { gap: space.md },
  pref: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, flexWrap: 'wrap' },
  prefHead: { flexShrink: 1, gap: 2, minWidth: 140 },
  prefLabel: { fontFamily: font.family, fontSize: 14, fontWeight: '600', color: colors.ink },
  hint: { fontFamily: font.family, fontSize: 12, color: colors.mute },
  foot: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space.sm, alignItems: 'flex-start' },
});
