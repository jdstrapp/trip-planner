// Website: the bell in the trip's top banner opens this (V3.3, doc 14 §8). The newest briefing,
// current urgent alerts, earlier briefings, Dismissed, and "Write a briefing now". Copy puts the
// briefing on the clipboard (deadlines and payments only when switched on).
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Dialog } from '@/components/ui';
import { currentAlerts, currentBriefing, useBriefingNow, useBriefings, useDismiss, useTripAlerts, type Briefing } from '@/data/alerts';
import { formatDate } from '@/domain/dates';
import { colors, font, space } from '@/theme/tokens';
import { AlertCard, BriefingBodyView, type Palette } from './BriefingParts';

const p: Palette = { ink: colors.ink, sub: colors.mute, mute: colors.mute, line: colors.line, panel: colors.card, accent: colors.accent, warnBg: colors.amberBg, warnInk: colors.amber };
const KIND = { daily: 'Daily briefing', weekly: 'Weekly briefing' } as const;
const whenLine = (b: Briefing) => `${KIND[b.kind]} · ${formatDate(b.for_date, { weekday: true })}`;

/** How many current alerts are warnings or advisories (the bell turns teal). */
export function useAlertCount(tripId: string): number {
  const alerts = useTripAlerts(tripId);
  return currentAlerts(alerts.data).filter((a) => a.severity !== 'information').length;
}

function Link({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

export function AlertsDialog({ visible, tripId, today, onClose }: { visible: boolean; tripId: string; today: string; onClose: () => void }) {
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
  const toggle = (table: 'briefings' | 'trip_alerts', id: string, dismissed: boolean) => dismiss.mutate({ table, id, dismissed });

  return (
    <Dialog
      visible={visible}
      title="Briefings and alerts"
      onClose={onClose}
      width={640}
      footer={
        <>
          {now.isSuccess ? <Text style={styles.note}>Started: it shows here in a minute or two.</Text> : null}
          {now.error ? <Text style={[styles.note, { color: colors.red }]}>{now.error.message}</Text> : null}
          <Button label="Write a briefing now" variant="secondary" compact busy={now.isPending} onPress={() => now.mutate()} />
          <Button label="Close" compact onPress={onClose} />
        </>
      }
    >
      {briefings.error || alerts.error ? <Text style={[styles.note, { color: colors.red }]}>Could not load: {(briefings.error ?? alerts.error)?.message}</Text> : null}
      {live.length ? <Text style={styles.head}>ALERTS</Text> : null}
      {live.map((a) => (
        <AlertCard key={a.id} alert={a} p={p} onDismiss={(d) => toggle('trip_alerts', a.id, d)} />
      ))}
      {latest ? (
        <View style={styles.card}>
          <Text style={styles.head}>{whenLine(latest).toUpperCase()}</Text>
          <Text style={styles.title}>{latest.title}</Text>
          <BriefingBodyView briefing={latest} p={p} />
          <Link label="Dismiss" onPress={() => toggle('briefings', latest.id, true)} />
        </View>
      ) : briefings.isPending ? null : (
        <Text style={styles.note}>No briefing yet. Weekly briefings start 8 weeks before the trip, daily ones 7 days before; urgent alerts start 2 days before.</Text>
      )}
      {earlier.length ? <Text style={styles.head}>EARLIER</Text> : null}
      {earlier.map((b) => (
        <View key={b.id} style={styles.card}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open === b.id }} onPress={() => setOpen(open === b.id ? null : b.id)}>
            <Text style={styles.note}>{whenLine(b)}</Text>
            <Text style={styles.small}>{b.title}</Text>
          </Pressable>
          {open === b.id ? <BriefingBodyView briefing={b} p={p} /> : null}
        </View>
      ))}
      {dismissedAlerts.length || dismissedBriefings.length ? (
        <Link label={showDismissed ? 'Hide dismissed' : `Dismissed (${dismissedAlerts.length + dismissedBriefings.length})`} onPress={() => setShowDismissed(!showDismissed)} />
      ) : null}
      {showDismissed ? dismissedAlerts.map((a) => <AlertCard key={a.id} alert={a} p={p} onDismiss={(d) => toggle('trip_alerts', a.id, d)} />) : null}
      {showDismissed
        ? dismissedBriefings.map((b) => (
            <View key={b.id} style={styles.card}>
              <Text style={styles.note}>{whenLine(b)}</Text>
              <Text style={styles.small}>{b.title}</Text>
              <Link label="Bring back" onPress={() => toggle('briefings', b.id, false)} />
            </View>
          ))
        : null}
      <Text style={styles.note}>Official sources: GDACS (CC BY 4.0), USGS, Government of Canada travel advice. Briefings also arrive on the iPhone.</Text>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  head: { fontFamily: font.family, fontSize: 11, fontWeight: '700', letterSpacing: 0.6, color: colors.mute },
  title: { fontFamily: font.family, fontSize: 17, fontWeight: '700', color: colors.ink },
  small: { fontFamily: font.family, fontSize: 14, fontWeight: '600', color: colors.ink },
  note: { fontFamily: font.family, fontSize: 13, color: colors.mute, lineHeight: 18 },
  link: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.accent, paddingVertical: 4 },
  card: { gap: space.sm, padding: space.md, borderRadius: 8, borderWidth: 1, borderColor: colors.line },
});
