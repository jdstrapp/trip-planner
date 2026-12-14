// Share and export (Phase 6, FR-11 and FR-12): publish the trip as a read-only public page,
// stop it, and download the trip as a file. What visitors see is decided by the database
// (owner's choices, Dec 13, 2026: every entry that is not archived, place facts, the Guides).
import { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { Button, Dialog, Notice } from '@/components/ui';
import { usePublishTrip } from '@/data/hooks';
import type { Trip } from '@/data/models';
import { exportFileName } from '@/data/publicTrip';
import { exportPublicTrip, exportTrip } from '@/data/repository';
import { formatDate, todayIn } from '@/domain/dates';
import { deviceTimeZone } from '@/domain/time';
import { downloadJson } from '@/lib/download';
import { appBase } from '@/lib/windows';
import { colors, font, space } from '@/theme/tokens';

/** The public page's full address. */
export function publicUrl(slug: string): string {
  if (typeof window === 'undefined') return `/p/${slug}`;
  return `${window.location.origin}${appBase()}p/${slug}`;
}

export function ShareDialog({ trip, visible, onClose }: { trip: Trip; visible: boolean; onClose: () => void }) {
  const publish = usePublishTrip(trip.id);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<'private' | 'public' | null>(null);
  const published = !!trip.published_at && !!trip.public_slug;
  const url = published ? publicUrl(trip.public_slug!) : null;
  const today = todayIn(deviceTimeZone());

  const toggle = (on: boolean) => {
    setMessage(null);
    publish.mutate(on, {
      onSuccess: () => setMessage({ tone: 'success', text: on ? 'Published. Anyone with the link can now read the trip.' : 'Unpublished. The link stopped working at once.' }),
      onError: (e) => setMessage({ tone: 'error', text: e instanceof Error ? e.message : 'That did not work. Try again.' }),
    });
  };

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setMessage({ tone: 'success', text: 'Link copied.' });
    } catch {
      setMessage({ tone: 'error', text: 'The browser would not copy it. Select the link and copy it yourself.' });
    }
  };

  const download = async (kind: 'private' | 'public') => {
    setMessage(null);
    setBusy(kind);
    try {
      const data = kind === 'private' ? await exportTrip(trip.id) : await exportPublicTrip(trip.id);
      const name = exportFileName(trip.name, kind, today);
      if (!downloadJson(name, data)) throw new Error('This browser cannot save files.');
      setMessage({ tone: 'success', text: `Saved ${name} to your downloads.` });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : 'The export did not work. Try again.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog visible={visible} title="Share and export" onClose={onClose} width={560}>
      <View style={styles.block}>
        <Text style={styles.h2}>Public page</Text>
        {published ? (
          <>
            <Text style={styles.body}>
              Published {trip.published_at ? formatDate(trip.published_at.slice(0, 10)) : ''}. Anyone with this link can read the trip; nobody can change it.
            </Text>
            <Text style={styles.url} selectable>
              {url}
            </Text>
            <View style={styles.row}>
              <Button label="Copy link" compact icon="link" onPress={() => void copy()} />
              <Button label="Open" variant="secondary" compact icon="open" onPress={() => void Linking.openURL(url!)} />
              <View style={{ flex: 1 }} />
              <Button label="Unpublish" variant="secondary" compact busy={publish.isPending} onPress={() => toggle(false)} />
            </View>
            <Text style={styles.note}>Unpublishing stops the page at once. Publishing again gives a new link; the old one never works again.</Text>
          </>
        ) : (
          <>
            <Text style={styles.body}>Private: only you can see this trip. Publish it to get a link anyone can read.</Text>
            <View style={styles.list}>
              <Text style={styles.body}>
                <Text style={styles.strong}>Visitors see: </Text>
                every entry that is not archived (ideas and shortlisted too), with its name, type, day and times, description, address, map pin, opening hours, phone and website; the map; and the place Guides.
              </Text>
              <Text style={styles.body}>
                <Text style={styles.strong}>Never shown: </Text>
                notes, booking details and references, booking links, payments, cancellation terms, prices, sources, archived entries, and what is still to book.
              </Text>
            </View>
            {trip.archived_at ? <Notice tone="info">Restore the trip to publish it.</Notice> : null}
            <View style={styles.row}>
              <Button label="Publish" compact icon="globe" busy={publish.isPending} disabled={!!trip.archived_at} onPress={() => toggle(true)} />
            </View>
          </>
        )}
      </View>

      <View style={[styles.block, styles.rule]}>
        <Text style={styles.h2}>Export</Text>
        <Text style={styles.body}>Download the trip as a JSON file, a plain format other programs can read.</Text>
        <View style={styles.row}>
          <Button label="Full trip (private)" variant="secondary" compact busy={busy === 'private'} onPress={() => void download('private')} />
          <Button label="What visitors see" variant="secondary" compact busy={busy === 'public'} onPress={() => void download('public')} />
        </View>
        <Text style={styles.note}>The full trip has everything, archived entries, notes and bookings included: keep it private.</Text>
      </View>

      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  block: { gap: space.sm },
  rule: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space.md, marginTop: space.sm },
  h2: { fontFamily: font.family, fontSize: 15, fontWeight: '700', color: colors.ink },
  body: { fontFamily: font.family, fontSize: 14, color: colors.ink, lineHeight: 20 },
  strong: { fontWeight: '700' },
  list: { gap: space.xs },
  url: { fontFamily: font.family, fontSize: 13.5, color: colors.accent, padding: space.sm, borderRadius: 6, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  note: { fontFamily: font.family, fontSize: 12.5, color: colors.mute },
});
