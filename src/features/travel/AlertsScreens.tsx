// Briefings and alerts on the iPhone (V3.3, doc 14 §8 and §9): the alerts at the top of the panel,
// Menu > Briefings and alerts, and the Notifications card in Settings. Alerts are red (change
// request 102); the page moves between briefings as the main screen moves between days.
import { useEffect, useState } from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { SymbolView, type SFSymbol } from 'expo-symbols';

import { checkText, currentAlerts, newsList, sendTestPush, useBriefingNow, useBriefings, useCheckAlerts, useDismiss, useTripAlerts, type Briefing, type Listed, type TripAlert } from '@/data/alerts';
import { formatDate } from '@/domain/dates';
import { Act, Btn, Line } from '@/features/capture/parts';
import { BriefingBodyView, CATEGORY, SEVERITY, type Palette } from '@/features/alerts/BriefingParts';
import { disableNearby, enableNearby, nearbyState, type NearbyState } from '@/features/alerts/nearby';
import { enablePush, pushState, type PushState } from '@/features/alerts/push';
import { DayLine } from './DayLine';
import { ActionRow, Group, Inside, SwitchRow } from './SettingRows';
import { Card, Head, MenuPage } from './MenuScreens';
import { useSideSwipe } from './swipe';
import { Tap } from './Tap';
import { t } from './theme';

const p: Palette = { ink: t.ink, sub: t.sub, mute: t.mute, line: t.line, panel: t.panel, accent: t.blue, warnBg: t.amberTint, warnInk: t.amber };

const KIND = { daily: 'Daily briefing', weekly: 'Weekly briefing' } as const;
const whenLine = (b: Briefing) => `${KIND[b.kind]} · ${formatDate(b.for_date, { weekday: true })}`;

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
            <SymbolView name="exclamationmark.triangle.fill" size={18} tintColor={t.red} />
            <Text style={[styles.cardTitle, { flex: 1, color: t.red }]} numberOfLines={2}>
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

const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const stamp = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const sign = (name: SFSymbol) => <SymbolView name={name} size={16} tintColor={t.blue} />;
const BODY_ICONS = { copy: sign('doc.on.doc'), copied: sign('checkmark'), share: sign('square.and.arrow.up') };

/** One alert: what, where it touches the plans, its source, and Dismiss. */
function AlertBox({ alert: a, onDismiss }: { alert: TripAlert; onDismiss: (dismissed: boolean) => void }) {
  return (
    <View style={styles.alert}>
      <View style={styles.alertHead}>
        <SymbolView name="exclamationmark.triangle.fill" size={18} tintColor={t.red} />
        <Text style={styles.alertKind}>{`${SEVERITY[a.severity]} · ${CATEGORY[a.category]}`}</Text>
      </View>
      <Text style={styles.alertTitle} selectable>
        {a.title}
      </Text>
      {a.summary && a.summary !== `${a.title}.` ? (
        <Text style={styles.text} selectable>
          {a.summary}
          {a.summary_ai ? <Text style={{ color: t.sub }}> (AI summary)</Text> : null}
        </Text>
      ) : null}
      {a.affected_text ? <Line icon="mappin.and.ellipse">Affects: {a.affected_text}</Line> : null}
      <Line icon="clock">
        {a.official ? 'Official source' : a.confirmed ? `Confirmed by ${a.source_count} sources` : 'Unconfirmed: one source'} · {stamp(a.created_at)}
      </Line>
      <View style={[styles.row, { columnGap: 20 }]}>
        {a.original_url ? <Act link icon="safari" label="Read the source" onPress={() => void Linking.openURL(a.original_url!)} /> : null}
        {a.dismissed_at ? <Act icon="arrow.uturn.backward" label="Bring back" onPress={() => onDismiss(false)} /> : <Act icon="xmark.circle" label="Dismiss" onPress={() => onDismiss(true)} />}
      </View>
    </View>
  );
}

const SPOKEN = { prev: 'Previous briefing', next: 'Next briefing', pick: 'Choose a briefing or an alert', swipe: 'Swipe left or right to change briefing', last: 'Latest briefing' };

/**
 * Menu > Briefings and alerts (change request 102): one briefing at a time, with the current alerts
 * above it. Swipe right for the previous briefing and left for the next; tap the date for the list.
 */
export function AlertsView({ visible, tripId, onClose }: { visible: boolean; tripId: string; onClose: () => void }) {
  const briefings = useBriefings(tripId);
  const alerts = useTripAlerts(tripId);
  const dismiss = useDismiss(tripId);
  const now = useBriefingNow(tripId);
  const check = useCheckAlerts(tripId);
  /** The briefing chosen; null: the latest. */
  const [chosen, setChosen] = useState<string | null>(null);
  /** An alert chosen in the list comes first on the page. */
  const [alertId, setAlertId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const list = briefings.data ?? [];
  const kept = list.filter((b) => !b.dismissed_at || b.id === chosen);
  const at = Math.max(
    0,
    kept.findIndex((b) => b.id === chosen),
  );
  const shown = kept[at] ?? null;
  const go = (by: number) => {
    const to = kept[at + by];
    if (!to) return;
    setAlertId(null);
    setChosen(at + by === 0 ? null : to.id);
  };
  const older = () => go(1);
  const newer = () => go(-1);
  const swipe = useSideSwipe(newer, older);

  const all = alerts.data ?? [];
  const first = all.filter((a) => a.id === alertId);
  const live = [...first, ...currentAlerts(all).filter((a) => a.id !== alertId)];
  const onDismiss = (table: 'briefings' | 'trip_alerts', id: string, dismissed: boolean) =>
    dismiss.mutate({ table, id, dismissed }, { onSuccess: () => dismissed && id === chosen && setChosen(null), onError: (e) => Alert.alert('Could not save', e.message) });
  const close = () => {
    setPicking(false);
    setChosen(null);
    setAlertId(null);
    onClose();
  };

  if (picking) {
    const open = (x: Listed) => {
      setPicking(false);
      if (x.kind === 'alert') return setAlertId(x.alert.id);
      setAlertId(null);
      setChosen(x.briefing.id);
    };
    const row = (x: Listed, off: boolean) => {
      const red = x.kind === 'alert';
      const id = red ? x.alert.id : x.briefing.id;
      const on = red ? id === alertId : !alertId && id === shown?.id;
      return (
        <View key={id} style={[styles.pick, red && { backgroundColor: t.redTint }, on && styles.pickOn, off && { opacity: 0.7 }]}>
          <Tap accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => open(x)} style={styles.pickMain}>
            <SymbolView name={red ? 'exclamationmark.triangle.fill' : 'newspaper.fill'} size={18} tintColor={red ? t.red : t.sub} />
            <View style={{ flex: 1 }}>
              <Text style={styles.note}>{red ? `Alert · ${stamp(x.alert.created_at)}` : whenLine(x.briefing)}</Text>
              <Text style={[styles.cardTitle, red && { color: t.red }]} numberOfLines={2}>
                {red ? x.alert.title : x.briefing.title}
              </Text>
            </View>
          </Tap>
          {off ? <Act icon="arrow.uturn.backward" label="Bring back" onPress={() => onDismiss(red ? 'trip_alerts' : 'briefings', id, false)} /> : null}
        </View>
      );
    };
    const gone = newsList(list, all, true);
    const current = newsList(list, all, false);
    return (
      <MenuPage visible={visible} title="Choose a briefing or alert" scrollKey="list" onClose={() => setPicking(false)}>
        {current.length ? null : <Text style={styles.sub}>No briefings or alerts yet.</Text>}
        {current.map((x) => row(x, false))}
        {gone.length ? <Head icon="tray">DISMISSED</Head> : null}
        {gone.map((x) => row(x, true))}
      </MenuPage>
    );
  }

  return (
    <MenuPage visible={visible} title="Briefings and alerts" scrollKey={`${shown?.id ?? ''}|${alertId ?? ''}`} onClose={close}>
      <DayLine
        title={shown ? formatDate(shown.for_date, { weekday: true }) : 'No briefing yet'}
        sub={shown ? `${KIND[shown.kind]} · ${kept.length - at} of ${kept.length}` : 'Show all'}
        hasPrev={at < kept.length - 1}
        hasNext={at > 0}
        onPrev={older}
        onNext={newer}
        onPick={() => setPicking(true)}
        onLast={at > 0 ? () => (setAlertId(null), setChosen(null)) : undefined}
        spoken={SPOKEN}
      />
      <View style={{ gap: 12 }} {...swipe}>
        {live.map((a) => (
          <AlertBox key={a.id} alert={a} onDismiss={(d) => onDismiss('trip_alerts', a.id, d)} />
        ))}
        {shown ? (
          <Card>
            <Head icon="newspaper">{whenLine(shown).toUpperCase()}</Head>
            <Text style={styles.title}>{shown.title}</Text>
            <BriefingBodyView key={shown.id} briefing={shown} p={p} icons={BODY_ICONS} />
            {shown.dismissed_at ? (
              <Act icon="arrow.uturn.backward" label="Bring back" onPress={() => onDismiss('briefings', shown.id, false)} />
            ) : (
              <Act icon="xmark.circle" label="Dismiss" onPress={() => onDismiss('briefings', shown.id, true)} />
            )}
          </Card>
        ) : (
          <Card>
            <Text style={styles.sub}>No briefing yet. Weekly briefings start 8 weeks before the trip, daily ones 7 days before.</Text>
          </Card>
        )}
      </View>
      <Btn
        label={check.isPending ? 'Checking…' : 'Check for alerts'}
        icon="exclamationmark.triangle"
        disabled={check.isPending}
        onPress={() => check.mutate(undefined, { onError: (e) => Alert.alert('Could not check', e.message) })}
      />
      {check.data && !check.isPending ? (
        <Text accessibilityLiveRegion="polite" style={styles.note}>
          {checkText(check.data, clock(check.data.checked_at))}
        </Text>
      ) : null}
      <Btn
        label={now.isPending ? 'Starting…' : 'Write a new briefing'}
        icon="square.and.pencil"
        disabled={now.isPending}
        onPress={() =>
          now.mutate(undefined, {
            onSuccess: () => {
              setChosen(null);
              setAlertId(null);
              Alert.alert('Briefing started', 'It takes a minute or two; it shows here when ready.');
            },
            onError: (e) => Alert.alert('Could not start', e.message),
          })
        }
      />
      <Text style={styles.note}>Official sources: GDACS (CC BY 4.0), USGS, Government of Canada travel advice.</Text>
    </MenuPage>
  );
}

const PUSH_TEXT: Record<PushState, string | null> = {
  on: null,
  off: 'Briefings and urgent alerts on this iPhone.',
  denied: "Turned off in the iPhone's Settings > Trip Planner > Notifications.",
  unavailable: 'Notifications are not available on this device.',
};
const NEARBY_TEXT: Record<NearbyState, string> = {
  on: 'Once a day per place on your list that is near you and open. Your location stays on this iPhone.',
  off: 'Nearby alerts need location set to Always. Your location stays on this iPhone.',
  denied: "For nearby alerts: the iPhone's Settings > Trip Planner > Location > Always.",
  unavailable: 'Nearby alerts are not available on this device.',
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
  const off = (x: PushState | NearbyState | null) => x === 'denied' || x === 'unavailable';
  return (
    <Group icon="bell" title="NOTIFICATIONS" note={[push && PUSH_TEXT[push], near && NEARBY_TEXT[near]].filter(Boolean).join('\n')}>
      {push === 'on' ? (
        <Inside icon="bell.badge" label="Briefings and alerts" value="On" />
      ) : (
        <SwitchRow icon="bell.badge" label="Briefings and alerts" value={false} disabled={busy || !push || off(push)} onChange={(v) => v && void run(async () => setPush(await enablePush()))} />
      )}
      <SwitchRow
        icon="location"
        label="Nearby places"
        value={near === 'on'}
        disabled={busy || !near || off(near)}
        onChange={(v) =>
          void run(async () => {
            if (v) return setNear(await enableNearby());
            await disableNearby();
            setNear('off');
          })
        }
      />
      {off(push) || off(near) ? <ActionRow icon="gear" label="Open iPhone Settings" onPress={() => void Linking.openSettings()} /> : null}
      {push === 'on' ? (
        <ActionRow
          icon="paperplane"
          label="Send a test"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              const r = await sendTestPush();
              Alert.alert('Test sent', r.sent ? 'It should arrive in a few seconds.' : 'No phone is registered yet. Close and reopen the app, then try again.');
            })
          }
        />
      ) : null}
    </Group>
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
  cardWarn: { backgroundColor: t.redTint },
  cardTitle: { color: t.ink, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  title: { color: t.ink, fontSize: 17, fontWeight: '800', lineHeight: 24 },
  sub: { color: t.sub, fontSize: 15, lineHeight: 20 },
  note: { color: t.mute, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  text: { color: t.ink, fontSize: 15, lineHeight: 21 },
  alert: { borderRadius: 16, borderWidth: 1, borderColor: t.red, backgroundColor: t.redTint, padding: 14, gap: 6 },
  alertHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  alertKind: { color: t.red, fontSize: 13, fontWeight: '700' },
  alertTitle: { color: t.red, fontSize: 17, fontWeight: '700', lineHeight: 22 },
  pick: { borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.panel, paddingHorizontal: 12 },
  pickOn: { borderColor: t.blue, borderWidth: 2 },
  pickMain: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
});
