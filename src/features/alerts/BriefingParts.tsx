// A briefing and an alert as shown on the iPhone and the website (V3.3, docs/14 §8 "How you see
// it"). The colours come from the caller, so the phone's day/night theme and the website's tokens
// both work. AI-written parts are marked; every item keeps its source links.
import * as Clipboard from 'expo-clipboard';
import { useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, Share, StyleSheet, Switch, Text, View, type ColorValue } from 'react-native';

import type { Briefing, TripAlert } from '@/data/alerts';
import { briefingText, type BItem } from '@/domain/briefing';
import { useMoney } from '@/features/money/money';

export type Palette = { ink: ColorValue; sub: ColorValue; mute: ColorValue; line: ColorValue; panel: ColorValue; accent: ColorValue; warnBg: ColorValue; warnInk: ColorValue };

export const SEVERITY: Record<TripAlert['severity'], string> = { warning: 'Warning', advisory: 'Advisory', information: 'Information' };
export const CATEGORY: Record<TripAlert['category'], string> = { weather: 'Weather', hazard: 'Hazard', advice: 'Official advice', strike: 'Strike', protest: 'Protest', news: 'News' };

function ItemRow({ item, p }: { item: BItem; p: Palette }) {
  const money = useMoney();
  const time = item.time ? `${item.fixed === false ? '~' : ''}${item.time}` : null;
  return (
    <View style={styles.item}>
      <Text style={[styles.itemText, { color: p.ink }]} selectable>
        {time ? <Text style={{ fontWeight: item.fixed === false ? '400' : '700', color: item.fixed === false ? p.sub : p.ink }}>{time}  </Text> : null}
        {money.text(item.text)}
      </Text>
      {item.label || item.sources?.length ? (
        <View style={styles.meta}>
          {item.label ? <Text style={[styles.label, { color: p.sub }]}>{item.label}</Text> : null}
          {(item.sources ?? []).slice(0, 3).map((s) => (
            <Pressable key={s.url} accessibilityRole="link" accessibilityLabel={`Source: ${s.name}`} onPress={() => void Linking.openURL(s.url)} hitSlop={6}>
              <Text style={[styles.link, { color: p.accent }]}>{s.name}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** The briefing's sections, Ask the hotel, and Copy and Share (deadlines and prices left out unless switched on). */
export function BriefingBodyView({ briefing, p, icons }: { briefing: Briefing; p: Palette; /** The iPhone's symbols for the buttons. */ icons?: { copy: ReactNode; copied: ReactNode; share: ReactNode } }) {
  const [includePrivate, setIncludePrivate] = useState(false);
  const [copied, setCopied] = useState(false);
  const body = briefing.body;
  if (briefing.status === 'writing') return <Text style={[styles.note, { color: p.mute }]}>Being written: news and weather take a minute or two.</Text>;
  if (briefing.status === 'failed') return <Text style={[styles.note, { color: p.mute }]}>{briefing.error ?? 'This briefing could not be written.'}</Text>;
  const sections = body.sections ?? [];
  const text = () => briefingText(body, briefing.title, { includePrivate });
  const hasPrivate = sections.some((s) => s.private);
  const ai = sections.some((s) => s.items.some((i) => i.ai));
  return (
    <View style={styles.body}>
      {sections.length === 0 ? <Text style={[styles.note, { color: p.mute }]}>Nothing to report.</Text> : null}
      {sections.map((s) => (
        <View key={s.key} style={styles.section}>
          <Text accessibilityRole="header" style={[styles.head, { color: s.key === 'attention' ? p.warnInk : p.mute }]}>
            {s.title.toUpperCase()}
          </Text>
          {s.items.map((i, n) => (
            <ItemRow key={`${s.key}-${n}`} item={i} p={p} />
          ))}
        </View>
      ))}
      {body.askHotel ? (
        <View style={[styles.ask, { backgroundColor: p.warnBg }]}>
          <Text style={[styles.head, { color: p.warnInk }]}>ASK THE HOTEL</Text>
          <Text style={[styles.askEn, { color: p.ink }]} selectable>
            {body.askHotel.en}
          </Text>
          <Text style={[styles.askLocal, { color: p.ink }]} selectable>
            {body.askHotel.local}
          </Text>
        </View>
      ) : null}
      {ai ? <Text style={[styles.note, { color: p.mute }]}>News, weather and advice are summarised by AI from the sources linked. Times, deadlines and your plan come from the app.</Text> : null}
      {body.note ? <Text style={[styles.note, { color: p.mute }]}>{body.note}</Text> : null}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          onPress={async () => {
            await Clipboard.setStringAsync(text());
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          style={[styles.btn, { borderColor: p.line }]}
        >
          {copied ? icons?.copied : icons?.copy}
          <Text style={[styles.btnText, { color: p.accent }]}>{copied ? 'Copied' : 'Copy'}</Text>
        </Pressable>
        {Platform.OS !== 'web' ? (
          <Pressable accessibilityRole="button" onPress={() => void Share.share({ message: text() })} style={[styles.btn, { borderColor: p.line }]}>
            {icons?.share}
            <Text style={[styles.btnText, { color: p.accent }]}>Share</Text>
          </Pressable>
        ) : null}
        {hasPrivate ? (
          <View style={styles.switch}>
            <Switch value={includePrivate} onValueChange={setIncludePrivate} accessibilityLabel="Include deadlines and payments when copying or sharing" />
            <Text style={[styles.switchText, { color: p.sub }]}>Include deadlines and payments</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** One urgent alert: what, where it touches the plans, the source link, and Dismiss. */
export function AlertCard({ alert, p, onDismiss }: { alert: TripAlert; p: Palette; onDismiss: (dismissed: boolean) => void }) {
  const warn = alert.severity !== 'information';
  const when = new Date(alert.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <View style={[styles.alert, { borderColor: warn ? p.warnInk : p.line, backgroundColor: warn ? p.warnBg : p.panel }]}>
      <Text style={[styles.head, { color: warn ? p.warnInk : p.mute }]}>
        {SEVERITY[alert.severity].toUpperCase()} · {CATEGORY[alert.category].toUpperCase()}
      </Text>
      <Text style={[styles.alertTitle, { color: p.ink }]} selectable>
        {alert.title}
      </Text>
      {alert.summary && alert.summary !== `${alert.title}.` ? (
        <Text style={[styles.itemText, { color: p.ink }]} selectable>
          {alert.summary}
          {alert.summary_ai ? <Text style={{ color: p.mute }}> (AI summary)</Text> : null}
        </Text>
      ) : null}
      {alert.affected_text ? <Text style={[styles.itemText, { color: p.sub }]}>Affects: {alert.affected_text}</Text> : null}
      <View style={styles.meta}>
        <Text style={[styles.label, { color: p.mute }]}>
          {alert.official ? 'Official source' : alert.confirmed ? `Confirmed by ${alert.source_count} sources` : 'Unconfirmed: one source'} · {when}
        </Text>
        {alert.original_url ? (
          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(alert.original_url!)} hitSlop={6}>
            <Text style={[styles.link, { color: p.accent }]}>Original</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" onPress={() => onDismiss(!alert.dismissed_at)} hitSlop={6}>
          <Text style={[styles.link, { color: p.accent }]}>{alert.dismissed_at ? 'Bring back' : 'Dismiss'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 14 },
  section: { gap: 6 },
  head: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  item: { gap: 2 },
  itemText: { fontSize: 15, lineHeight: 21 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 2 },
  label: { fontSize: 12 },
  link: { fontSize: 13, fontWeight: '600', paddingVertical: 4 },
  note: { fontSize: 13, lineHeight: 18 },
  ask: { borderRadius: 12, padding: 12, gap: 6 },
  askEn: { fontSize: 16, fontWeight: '600' },
  askLocal: { fontSize: 24, fontWeight: '700', lineHeight: 32 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  btn: { minHeight: 44, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 7, justifyContent: 'center' },
  btnText: { fontSize: 15, fontWeight: '600' },
  switch: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  switchText: { fontSize: 13 },
  alert: { borderRadius: 14, borderWidth: 1, padding: 12, gap: 6 },
  alertTitle: { fontSize: 16, fontWeight: '700', lineHeight: 22 },
});
