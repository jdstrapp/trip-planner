// An entry on the public page (Phase 6): read-only place facts, as the owner chose on
// Dec 13, 2026: name, type, when, description, address, opening hours, phone and website, with
// a Directions link. Nothing here can change anything.
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { IconButton } from '@/components/ui';
import type { Entry } from '@/data/models';
import { MEETING_KEY } from '@/domain/entryTypes';
import { HOURS_KEY, weekLines, type OpeningHours } from '@/domain/hours';
import { formatTime, type TimeFormat } from '@/domain/time';
import { entryIcon } from '@/features/calendar/parts';
import { directionsUrl, mapTarget, telUrl } from '@/features/entries/facts';
import { whenText } from '@/features/entries/present';
import { colors, font, space } from '@/theme/tokens';

const STAGE_TEXT: Record<Entry['stage'], string> = { idea: 'Idea', shortlisted: 'Shortlisted', planned: 'Planned', done: 'Done' };

export function PublicEntryCard({ entry: e, format, onClose, onPopOut }: { entry: Entry; format: TimeFormat; onClose: () => void; onPopOut?: () => void }) {
  const fmt = (t: string) => formatTime(t, format);
  const when = whenText(e, format);
  const address = e.address_lookup?.google || e.address;
  const hours = (e.custom_metadata?.[HOURS_KEY] as OpeningHours | undefined)?.periods ?? null;
  const meeting = typeof e.custom_metadata?.[MEETING_KEY] === 'string' ? (e.custom_metadata[MEETING_KEY] as string) : '';
  const hasPlace = !!(address || e.local_address || (e.latitude != null && e.longitude != null));
  const open = (url: string) => void Linking.openURL(url);
  return (
    <View style={styles.panel}>
      <View style={styles.head}>
        <Icon name={entryIcon(e)} size={18} color={colors.mute} />
        <Text accessibilityRole="header" style={styles.title}>
          {e.title}
        </Text>
        {onPopOut ? <IconButton label="Open the details in their own window" icon="open" onPress={onPopOut} /> : null}
        <IconButton label="Close" icon="close" onPress={onClose} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.chips}>
          {[e.type, STAGE_TEXT[e.stage], e.booking_status === 'booked' ? '✓ Booked' : ''].filter(Boolean).join(' · ')}
        </Text>
        {when ? <Fact icon="clock" text={when} /> : null}
        {e.description ? <Text style={styles.desc}>{e.description}</Text> : null}
        {meeting ? <Fact icon="flag" text={`Meeting point: ${meeting}`} /> : null}
        {address ? <Fact icon="pin" text={address} /> : null}
        {e.local_name || e.local_address ? <Fact icon="translate" text={[e.local_name, e.local_address].filter(Boolean).join('\n')} /> : null}
        {hasPlace ? <Fact icon="directions" text="Directions" link onPress={() => open(directionsUrl(mapTarget(e)))} /> : null}
        {e.phone ? <Fact icon="phone" text={e.phone} link onPress={() => open(telUrl(e.phone!))} /> : null}
        {e.website ? <Fact icon="globe" text={e.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')} link onPress={() => open(e.website!)} /> : null}
        {hours ? (
          <View style={styles.hours}>
            <Text style={styles.label}>Opening hours</Text>
            {weekLines(hours, fmt).map(([d, t]) => (
              <View key={d} style={styles.hoursRow}>
                <Text style={styles.day}>{d}</Text>
                <Text style={styles.text}>{t}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Fact({ icon, text, link, onPress }: { icon: IconName; text: string; link?: boolean; onPress?: () => void }) {
  return (
    <View style={styles.fact}>
      <Icon name={icon} size={15} color={link ? colors.accent : colors.mute} />
      <Text
        style={[styles.text, link && styles.link]}
        accessibilityRole={link ? 'link' : undefined}
        onPress={onPress}
        selectable={!link}
      >
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, backgroundColor: colors.card },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.line },
  title: { flex: 1, fontFamily: font.family, fontSize: 17, fontWeight: '700', color: colors.ink },
  body: { padding: space.lg, gap: space.md },
  chips: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  text: { flex: 1, fontFamily: font.family, fontSize: 14, color: colors.ink, lineHeight: 20 },
  link: { color: colors.accent, fontWeight: '600' },
  desc: { fontFamily: font.family, fontSize: 14, color: colors.ink, lineHeight: 21 },
  hours: { gap: 2 },
  label: { fontFamily: font.family, fontSize: 12, fontWeight: '700', color: colors.mute, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 2 },
  hoursRow: { flexDirection: 'row', gap: space.sm },
  day: { width: 40, fontFamily: font.family, fontSize: 14, color: colors.mute },
});
