import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useProfile, useUpdateProfile } from '@/data/hooks';
import { DEFAULT_BREAKFAST_TIME, DEFAULT_DINNER_TIME, DEFAULT_LUNCH_TIME, type UiPreferences } from '@/data/models';
import { formatTime } from '@/domain/time';
import { BOC_CURRENCIES } from '@/domain/bocCurrencies';
import { useAuth } from '@/providers/AuthProvider';
import { colors, font, space } from '@/theme/tokens';
import { ConnectedApps } from './ConnectedApps';
import { GoogleConnect } from './GoogleConnect';
import { Icon } from './Icon';
import { Button, Dialog, IconButton, MenuChip, Notice } from './ui';

/** Half-hour choices from one hour to another, e.g. halfHours(5, 10) = 05:00 … 10:00. */
const halfHours = (from: number, to: number) => Array.from({ length: (to - from) * 2 + 1 }, (_, i) => `${String(from + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** The meal times (owner, Dec 14, 2026): breakfast drives generated breakfasts; lunch and dinner come into use later. */
const MEALS: { key: 'breakfast_time' | 'lunch_time' | 'dinner_time'; label: string; fallback: string; times: string[] }[] = [
  { key: 'breakfast_time', label: 'Breakfast', fallback: DEFAULT_BREAKFAST_TIME, times: halfHours(5, 10) },
  { key: 'lunch_time', label: 'Lunch', fallback: DEFAULT_LUNCH_TIME, times: halfHours(11, 15) },
  { key: 'dinner_time', label: 'Dinner', fallback: DEFAULT_DINNER_TIME, times: halfHours(17, 22) },
];

/** Home currency choices: Canadian dollars and the currencies Bank of Canada publishes. */
const HOME_CURRENCIES = ['CAD', ...BOC_CURRENCIES];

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
              <Pref label="Meal times" hint="Breakfast is when new breakfasts start at stays with breakfast included.">
                <View style={styles.meals}>
                  {MEALS.map((m) => (
                    <View key={m.key} style={styles.meal}>
                      <Text style={styles.mealLabel}>{m.label}</Text>
                      <MenuChip
                        label={`${m.label} time`}
                        value={(p.ui_preferences?.[m.key] as string | undefined) ?? m.fallback}
                        options={m.times.map((v) => ({ value: v, label: formatTime(v, p.time_format) }))}
                        onChange={(v) => save({ ui_preferences: { ...p.ui_preferences, [m.key]: v } as UiPreferences })}
                      />
                    </View>
                  ))}
                </View>
              </Pref>
              <Pref label="Home currency" hint="For every trip: prices in another currency show this amount in brackets, and the Budget adds up in it.">
                <MenuChip
                  label="Home currency"
                  value={p.home_currency}
                  options={HOME_CURRENCIES.map((c) => ({ value: c, label: c }))}
                  onChange={(v) => save({ home_currency: v })}
                />
              </Pref>
              <Pref label="Google photos" hint="Shown on entries after the free Wikimedia photos. Each Google photo is billed to the Google Maps account.">
                <MenuChip
                  label="Google photos"
                  value={p.ui_preferences?.google_photos === 'off' ? 'off' : 'on'}
                  options={[
                    { value: 'on', label: 'On' },
                    { value: 'off', label: 'Off' },
                  ]}
                  onChange={(v) => save({ ui_preferences: { ...p.ui_preferences, google_photos: v } as UiPreferences })}
                />
              </Pref>
              <Pref label="Claude">
                <ConnectedApps />
              </Pref>
              <Pref label="Google Calendar" hint="Turn sync on for a trip in its Share menu.">
                <GoogleConnect />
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
  meals: { gap: space.xs, alignItems: 'flex-end' },
  meal: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  mealLabel: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  prefHead: { flexShrink: 1, gap: 2, minWidth: 140 },
  prefLabel: { fontFamily: font.family, fontSize: 14, fontWeight: '600', color: colors.ink },
  hint: { fontFamily: font.family, fontSize: 12, color: colors.mute },
  foot: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space.sm, alignItems: 'flex-start' },
});
