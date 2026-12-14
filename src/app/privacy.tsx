// Public privacy policy (V1.2): Google needs one before the Google Calendar connection can be
// published. Open to everyone, signed in or not. Plain text, no data loaded.
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors, font, space } from '@/theme/tokens';

const UPDATED = 'December 14, 2026';

const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: 'Who uses Trip Planner',
    body: [
      'Trip Planner is a personal trip-planning app with a single owner. There are no other accounts. Visitors can only read trips the owner chooses to publish.',
    ],
  },
  {
    title: 'What it stores',
    body: [
      "The owner's trips, places, days and entries (names, dates, times, addresses, notes, bookings, payments and deadlines), the owner's sign-in email and display preferences.",
      'If the app fails, a short error report (with e-mail addresses and long numbers removed) is kept for 90 days to fix the problem.',
      'The data is kept in Supabase (database and sign-in) and the app is served from GitHub Pages.',
    ],
  },
  {
    title: 'Published trips',
    body: [
      'A trip is private until the owner publishes it. A published trip can be read by anyone with its link: its entries (except archived ones), places and place guides. Booking references, prices and payments are never shown. Unpublishing ends the link.',
    ],
  },
  {
    title: 'Google Maps',
    body: ['Addresses are looked up with Google Maps Platform to show them on a map and give directions. Only the address or place name is sent.'],
  },
  {
    title: 'Google Calendar',
    body: [
      "When the owner connects Google Calendar, Trip Planner asks only for access to calendars it creates itself (one per trip). It cannot read, change or delete the owner's other calendars or their events.",
      "It writes the trip's scheduled entries to that calendar and reads back changes the owner makes to those events. It does not read anything else from the Google account.",
      'The Google sign-in token is stored encrypted on the server and never reaches the browser. Disconnecting in the app revokes it.',
      "Trip Planner's use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.",
    ],
  },
  {
    title: 'Sharing and sale',
    body: ['Nothing is sold, used for advertising or shared with anyone, except the services named above that run the app. No AI model is trained on it.'],
  },
  {
    title: 'Removing data',
    body: ['The owner can archive, delete or export any trip in the app, and disconnect Google Calendar at any time.'],
  },
  {
    title: 'Contact',
    body: ['Questions about this policy: open an issue at github.com/jdstrapp/trip-planner.'],
  },
];

export default function Privacy() {
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.box}>
        <Text accessibilityRole="header" style={styles.h1}>
          Trip Planner privacy policy
        </Text>
        <Text style={styles.mute}>Last updated {UPDATED}</Text>
        {SECTIONS.map((s) => (
          <View key={s.title} style={styles.section}>
            <Text accessibilityRole="header" style={styles.h2}>
              {s.title}
            </Text>
            {s.body.map((p, i) => (
              <Text key={i} style={styles.p}>
                {p}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.lg, alignItems: 'center' },
  box: { maxWidth: 720, width: '100%', gap: space.sm },
  h1: { fontFamily: font.family, fontSize: 24, fontWeight: '700', color: colors.ink },
  h2: { fontFamily: font.family, fontSize: 16, fontWeight: '700', color: colors.ink, marginTop: space.md },
  p: { fontFamily: font.family, fontSize: 15, lineHeight: 22, color: colors.ink },
  mute: { fontFamily: font.family, fontSize: 13, color: colors.mute },
  section: { gap: 6 },
});
