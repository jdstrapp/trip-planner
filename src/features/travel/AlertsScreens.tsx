// Briefings and alerts on the iPhone (V3.3, doc 14 §8 and §9): the briefing card at the top of
// the panel, Menu > Briefings and alerts, and the Notifications card in Settings.
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { currentAlerts, currentBriefing, sendTestPush, useBriefingNow, useBriefings, useDismiss, useTripAlerts, type Briefing } from '@/data/alerts';
import { formatDate } from '@/domain/dates';
import { AlertCard, BriefingBodyView, type Palette } from '@/features/alerts/BriefingParts';
import { disableNearby, enableNearby, nearbyState, type NearbyState } from '@/features/alerts/nearby';
import { enablePush, pushState, type PushState } from '@/features/alerts/push';
import { Card, Head, MenuPage } from './MenuScreens';
import { Tap } from './Tap';
import { t } from './theme';

const p: Palette = { ink: t.ink, sub: t.sub, mute: t.mute, line: t.line, panel: t.panel, accent: t.blue, warnBg: t.amberTint, warnInk: t.amber };

const KIND = { daily: 'Daily briefing', weekly: 'Weekly briefing' } as const;
const whenLine = (b: Briefing) => `${KIND[b.kind]} · ${formatDate(b.for_date, { weekday: true })}`;

/** Top of the panel: today's (or this week's) briefing headline and any current warnings. */
/**
 * Urgent alerts at the top of the list (change request 77): the daily briefing no longer shows here
 * (it is in Menu > Briefings and alerts and comes as a notification). Each alert has an X that
 * clears it to Dismissed, where it can be brought back.
 */
export function AlertsCard({ tripId, onOpen }: { tripId: string; onOpen: () => void }) {
  const alerts = useTripAlerts(tripId);
  const dismiss = useDismiss(tripId);
  const warnings = currentAlerts(alerts.data).filter((a) => a.severity !== 'information' && !a.dismissed_at);
  if (!warnings.length) return null;
  return (
    <View style={{ gap: 6 }}>
      {warnings.map((a) => (
        <View key={a.id} style={[styles.card, styles.cardWarn]}>
          <Tap accessibilityRole="button" accessibilityHint="Opens briefings and alerts" onPress={onOpen} style={({ pressed }) => [styles.cardMain, pressed && { opacity: 0.7 }]}>
            <SymbolView name="exclamationmark.triangle.fill" size={18} tintColor={t.amber} />
            <Text style={[styles.cardTitle, { flex: 1 }]} numberOfLines={2}>
              {a.title}
            </Text>
          </Tap>
          <Tap
            accessibilityRole="button"
            accessibilityLabel={`Clear the alert: ${a.title}`}
            hitSlop={8}
            onPress={() => dismiss.mutate({ table: 'trip_alerts', id: a.id, dismissed: true }, { onError: (e) => Alert.alert('Could not clear the alert', e.message) })}
            style={styles.clear}
          >
            <SymbolView name="xmark" size={14} tintColor={t.sub} />
          </Tap>
        </View>
      ))}
    </View>
  );
}

function Button({ label, onPress, busy, primary }: { label: string; onPress: () => void; busy?: boolean; primary?: boolean }) {
  return (
    <Tap accessibilityRole="button" disabled={busy} onPress={onPress} style={[styles.btn, primary && styles.btnOn, busy && { opacity: 0.5 }]}>
      <Text style={[styles.btnText, primary && styles.btnTextOn]}>{label}</Text>
    </Tap>
  );
}

/** Menu > Briefings and alerts: current alerts, the newest briefing, earlier ones, and Dismissed. */
export function AlertsView({ visible, tripId, today, onClose }: { visible: boolean; tripId: string; today: string; onClose: () => void }) {
  const briefings = useBriefings(tripId);
  const alerts = useTripAlerts(tripId);
  const dismiss = useDismiss(tripId);
  const now = useBriefingNow(tripId);
  const [open, setOpen] = useState<string | null>(null);
  const [showDismissed, setShowDismissed] = useState(false);

  const list = briefings.data ?? [];
  const latest = currentBriefing(list, today) ?? list.find((b) => !b.dismissed_at) ?? null;
  const earlier = list.filter((b) => b.id !== latest?.id && !b.dismissed_at);
  const live = currentAlerts(alerts.data);
  const dismissedAlerts = (alerts.data ?? []).filter((a) => a.dismissed_at);
  const dismissedBriefings = list.filter((b) => b.dismissed_at);
  const onDismiss = (table: 'briefings' | 'trip_alerts', id: string, dismissed: boolean) =>
    dismiss.mutate({ table, id, dismissed }, { onError: (e) => Alert.alert('Could not save', e.message) });

  return (
    <MenuPage visible={visible} title="Briefings and alerts" onClose={onClose}>
      {live.length ? <Head>ALERTS</Head> : null}
      {live.map((a) => (
        <AlertCard key={a.id} alert={a} p={p} onDismiss={(d) => onDismiss('trip_alerts', a.id, d)} />
      ))}
      {latest ? (
        <Card>
          <Head>{whenLine(latest).toUpperCase()}</Head>
          <Text style={styles.title}>{latest.title}</Text>
          <BriefingBodyView briefing={latest} p={p} />
          <Tap accessibilityRole="button" onPress={() => onDismiss('briefings', latest.id, true)} hitSlop={6}>
            <Text style={styles.link}>Dismiss</Text>
          </Tap>
        </Card>
      ) : (
        <Card>
          <Text style={styles.sub}>No briefing yet. Weekly briefings start 8 weeks before the trip, daily ones 7 days before.</Text>
        </Card>
      )}
      <Button
        label={now.isPending ? 'Starting…' : 'Write a briefing now'}
        busy={now.isPending}
        onPress={() =>
          now.mutate(undefined, {
            onSuccess: () => Alert.alert('Briefing started', 'It takes a minute or two; it shows here when ready.'),
            onError: (e) => Alert.alert('Could not start', e.message),
          })
        }
      />
      {earlier.length ? <Head>EARLIER</Head> : null}
      {earlier.map((b) => (
        <Card key={b.id}>
          <Tap accessibilityRole="button" accessibilityState={{ expanded: open === b.id }} onPress={() => setOpen(open === b.id ? null : b.id)}>
            <Text style={styles.note}>{whenLine(b)}</Text>
            <Text style={styles.cardTitle}>{b.title}</Text>
          </Tap>
          {open === b.id ? <BriefingBodyView briefing={b} p={p} /> : null}
        </Card>
      ))}
      {dismissedAlerts.length || dismissedBriefings.length ? (
        <Tap accessibilityRole="button" accessibilityState={{ expanded: showDismissed }} onPress={() => setShowDismissed(!showDismissed)} hitSlop={6}>
          <Text style={styles.link}>{showDismissed ? 'Hide dismissed' : `Dismissed (${dismissedAlerts.length + dismissedBriefings.length})`}</Text>
        </Tap>
      ) : null}
      {showDismissed
        ? dismissedAlerts.map((a) => <AlertCard key={a.id} alert={a} p={p} onDismiss={(d) => onDismiss('trip_alerts', a.id, d)} />)
        : null}
      {showDismissed
        ? dismissedBriefings.map((b) => (
            <Card key={b.id}>
              <Text style={styles.note}>{whenLine(b)}</Text>
              <Text style={styles.cardTitle}>{b.title}</Text>
              <Tap accessibilityRole="button" onPress={() => onDismiss('briefings', b.id, false)} hitSlop={6}>
                <Text style={styles.link}>Bring back</Text>
              </Tap>
            </Card>
          ))
        : null}
      <Text style={styles.note}>Official sources: GDACS (CC BY 4.0), USGS, Government of Canada travel advice.</Text>
    </MenuPage>
  );
}

const PUSH_TEXT: Record<PushState, string> = {
  on: 'On: briefings and urgent alerts arrive on this phone.',
  off: 'Off. Turn on to get briefings and urgent alerts.',
  denied: 'Turned off in the iPhone Settings app: Settings > Trip Planner > Notifications.',
  unavailable: 'Not available on this device.',
};
const NEARBY_TEXT: Record<NearbyState, string> = {
  on: 'On: a note when you are near a place on your list that is open now, once a day per place. Your location stays on this phone.',
  off: 'Off. Needs location set to Always; your location stays on this phone.',
  denied: 'Location is off for Trip Planner: Settings > Trip Planner > Location > Always.',
  unavailable: 'Not available on this device.',
};

/** Settings > Notifications: push on, a test, and nearby alerts on or off. */
export function NotificationsCard({ visible }: { visible: boolean }) {
  const [push, setPush] = useState<PushState | null>(null);
  const [near, setNear] = useState<NearbyState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!visible) return;
    void pushState().then(setPush);
    void nearbyState().then(setNear);
  }, [visible]);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } catch (e) {
      Alert.alert('Something went wrong', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Head>NOTIFICATIONS</Head>
      <Text style={styles.sub}>{push ? PUSH_TEXT[push] : ' '}</Text>
      <View style={styles.row}>
        {push === 'off' ? <Button primary label="Turn on" busy={busy} onPress={() => void run(async () => setPush(await enablePush()))} /> : null}
        {push === 'on' ? (
          <Button
            label="Send a test"
            busy={busy}
            onPress={() =>
              void run(async () => {
                const r = await sendTestPush();
                Alert.alert('Test sent', r.sent ? 'It should arrive in a few seconds.' : 'No phone is registered yet. Close and reopen the app, then try again.');
              })
            }
          />
        ) : null}
      </View>
      <Head>NEARBY ALERTS</Head>
      <Text style={styles.sub}>{near ? NEARBY_TEXT[near] : ' '}</Text>
      <View style={styles.row}>
        {near === 'off' ? <Button primary label="Turn on" busy={busy} onPress={() => void run(async () => setNear(await enableNearby()))} /> : null}
        {near === 'on' ? (
          <Button
            label="Turn off"
            busy={busy}
            onPress={() =>
              void run(async () => {
                await disableNearby();
                setNear('off');
              })
            }
          />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  cardMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  clear: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 12,
    marginTop: 8,
    marginBottom: 4,
    padding: 12,
    borderRadius: 14,
    backgroundColor: t.blueTint,
  },
  cardWarn: { backgroundColor: t.amberTint },
  cardTitle: { color: t.ink, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  cardSub: { color: t.sub, fontSize: 13, lineHeight: 18 },
  title: { color: t.ink, fontSize: 18, fontWeight: '800', lineHeight: 24 },
  sub: { color: t.sub, fontSize: 14, lineHeight: 20 },
  note: { color: t.mute, fontSize: 13, lineHeight: 18 },
  link: { color: t.blue, fontSize: 15, fontWeight: '600', paddingVertical: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btn: { minHeight: 44, paddingHorizontal: 16, borderRadius: 19, backgroundColor: t.chip, justifyContent: 'center', alignSelf: 'flex-start' },
  btnOn: { backgroundColor: t.blue },
  btnText: { color: t.ink, fontSize: 15, fontWeight: '600' },
  btnTextOn: { color: t.onBlue },
});
