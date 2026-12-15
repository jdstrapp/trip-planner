// Share and export (Phase 6, FR-11 and FR-12): publish the trip as a read-only public page,
// stop it, and download the trip as a file. What visitors see is decided by the database
// (owner's choices, Dec 13, 2026: every entry that is not archived, place facts, the Guides).
// V1.2: the trip's Google Calendar (sync on or off, its status, and the sharing warning).
import { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { Button, Dialog, Notice } from '@/components/ui';
import { useQueryClient } from '@tanstack/react-query';

import { calendarUrl, setTripCalendar, syncTripCalendar } from '@/data/gcal';
import { keys, useGoogleStatus, usePublishTrip, useTripCalendar } from '@/data/hooks';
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

      <CalendarBlock trip={trip} />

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

/** "Synced 2 min ago" (from the last time the app wrote to or read from Google). */
function agoText(iso: string | null | undefined): string {
  if (!iso) return 'not yet';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : formatDate(iso.slice(0, 10));
}

/** The trip's Google Calendar (V1.2, docs/15 §7). */
function CalendarBlock({ trip }: { trip: Trip }) {
  const google = useGoogleStatus();
  const cal = useTripCalendar(trip.id);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<'on' | 'off' | 'sync' | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const c = cal.data;
  const connected = !!google.data?.connected;
  const last = [c?.last_pushed_at, c?.last_pulled_at].filter(Boolean).sort().pop() ?? null;

  const run = async (kind: 'on' | 'off' | 'sync') => {
    setMessage(null);
    setBusy(kind);
    try {
      if (kind === 'sync') await syncTripCalendar(trip.id);
      else await setTripCalendar(trip.id, kind === 'on');
      setMessage({
        tone: 'success',
        text:
          kind === 'on'
            ? 'Sync is on. The trip is now in its own Google calendar.'
            : kind === 'off'
              ? 'Sync is off. The Google calendar and its events stay in Google; delete the calendar there if you no longer want it.'
              : 'Synced.',
      });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : 'That did not work. Try again.' });
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: keys.calendar(trip.id) });
    }
  };

  return (
    <View style={[styles.block, styles.rule]}>
      <Text style={styles.h2}>Google Calendar</Text>
      {!connected ? (
        <Text style={styles.body}>Connect Google Calendar first, in Account and preferences (the round icon at the top right). Then turn sync on here.</Text>
      ) : c?.enabled ? (
        <>
          <Text style={styles.body}>
            On. This trip has its own Google calendar. {c.last_error ? '' : c.pending ? 'Sending the latest changes…' : `Synced ${agoText(last)}.`}
          </Text>
          {c.last_error ? <Notice tone="error">{c.last_error}</Notice> : null}
          <View style={styles.row}>
            {c.calendar_id ? <Button label="Open in Google Calendar" compact icon="open" onPress={() => void Linking.openURL(calendarUrl(c.calendar_id!))} /> : null}
            <Button label="Sync now" variant="secondary" compact busy={busy === 'sync'} onPress={() => void run('sync')} />
            <View style={{ flex: 1 }} />
            <Button label="Turn off" variant="secondary" compact busy={busy === 'off'} onPress={() => void run('off')} />
          </View>
          <Text style={styles.note}>To let others subscribe, open the calendar&apos;s settings in Google and, under Access permissions, choose Make available to public.</Text>
        </>
      ) : (
        <>
          <Text style={styles.body}>Off. Turn it on to put this trip in its own Google calendar, kept up to date both ways.</Text>
          {trip.archived_at ? <Notice tone="info">Restore the trip to sync it.</Notice> : null}
          <View style={styles.row}>
            <Button label="Turn on sync" compact icon="calendar" busy={busy === 'on'} disabled={!!trip.archived_at || cal.isPending} onPress={() => void run('on')} />
          </View>
        </>
      )}
      {connected ? (
        <Text style={styles.note}>
          In the calendar: Planned and Done entries with a date (name, time, address and your notes), and for booked entries their payment and free-cancellation dates, without amounts. Anyone you share the calendar with, or everyone if it is public, can read all of this. Moving or editing an event in Google changes the entry here, marked To check; deleting one archives the entry.
        </Text>
      ) : null}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </View>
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
