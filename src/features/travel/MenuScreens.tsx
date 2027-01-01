// Menu screens on the iPhone (V3.2, doc 14 §5 to §7): All bookings, Emergency card, Trip days and
// Settings. All of them work from the offline copy, so they open without a signal.
import * as Application from 'expo-application';
import * as Clipboard from 'expo-clipboard';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Linking, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Entry, Place, PlaceGuide, TripDay } from '@/data/models';
import { GUIDE_SECTIONS } from '@/features/plan/guideFields';
import { formatDate, formatDateRange } from '@/domain/dates';
import { weekdayOf } from '@/domain/hours';
import { formatTime, type TimeFormat } from '@/domain/time';
import { EWRC, emergencyFor, telLink } from './emergency';
import { googleUntil } from './offline';
import { offlineSavedAt } from './offlineSync';
import { APP_NAMES, type DirectionsApp, type TravelSettings } from './settings';
import { t } from './theme';
import { bookingList, dayOfTrip, weeksOf } from './travel';
import { Tap } from './Tap';
import { useMoney } from '@/features/money/money';

/**
 * A full-screen page with a title and Done. A form has `save` instead: Cancel on the left (onClose)
 * and Save on the right, so leaving never loses what was typed by accident (change request 97).
 */
export function MenuPage({
  visible,
  title,
  onClose,
  save,
  scrollKey,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  save?: { label: string; run: () => void; disabled?: boolean };
  /** A new value starts the page at its top again. */
  scrollKey?: string;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={[styles.page, { paddingTop: insets.top }]}>
        <View style={styles.bar}>
          {save ? (
            <Tap accessibilityRole="button" onPress={onClose} hitSlop={10} style={styles.side}>
              <Text style={[styles.doneText, { fontWeight: '400' }]}>Cancel</Text>
            </Tap>
          ) : null}
          <Text accessibilityRole="header" style={[styles.barTitle, save && { textAlign: 'center' }]} numberOfLines={1}>
            {title}
          </Text>
          {save ? (
            <Tap accessibilityRole="button" disabled={save.disabled} onPress={save.run} hitSlop={10} style={[styles.side, { alignItems: 'flex-end' }, save.disabled && { opacity: 0.5 }]}>
              <Text style={styles.doneText}>{save.label}</Text>
            </Tap>
          ) : (
            <Tap accessibilityRole="button" onPress={onClose} hitSlop={10} style={styles.done}>
              <Text style={styles.doneText}>Done</Text>
            </Tap>
          )}
        </View>
        <ScrollView
          key={scrollKey}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: 16,
            paddingBottom: insets.bottom + 30,
            gap: 12,
          }}
        >
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

/** A small heading over a part of a page, with its icon. */
export function Head({ icon, children }: { icon?: SFSymbol; children: ReactNode }) {
  const text = (
    <Text accessibilityRole="header" style={styles.head}>
      {children}
    </Text>
  );
  if (!icon) return text;
  return (
    <View style={styles.headRow}>
      <SymbolView name={icon} size={14} tintColor={t.mute} />
      {text}
    </View>
  );
}

function Call({ label, phone }: { label: string; phone: string }) {
  return (
    <Tap accessibilityRole="link" accessibilityLabel={`Call ${label}, ${phone}`} onPress={() => void Linking.openURL(telLink(phone))} style={styles.call}>
      <Text style={styles.callLabel}>{label}</Text>
      <Text style={styles.callNumber}>{phone}</Text>
    </Tap>
  );
}

/** Menu > All bookings: every Booked entry with its confirmation number (tap to copy). */
export function BookingsView({
  visible,
  entries,
  format,
  onClose,
  onOpen,
}: {
  visible: boolean;
  entries: Entry[];
  format: TimeFormat;
  onClose: () => void;
  onOpen: (e: Entry) => void;
}) {
  const list = bookingList(entries);
  return (
    <MenuPage visible={visible} title="All bookings" onClose={onClose}>
      {list.length === 0 ? <Text style={styles.note}>No bookings yet.</Text> : null}
      {list.map(({ entry: e, date, time }, i) => {
        const heading = i === 0 || date !== list[i - 1].date ? (date ? formatDate(date, { weekday: true }) : 'No date') : null;
        const b = e.booking;
        const t2 = e.transport;
        return (
          <View key={e.id} style={{ gap: 8 }}>
            {heading ? <Head>{heading.toUpperCase()}</Head> : null}
            <Card>
              <Tap accessibilityRole="button" accessibilityHint="Show it on the map" onPress={() => onOpen(e)}>
                <Text style={styles.title}>{e.title}</Text>
                <Text style={styles.sub}>
                  {[
                    time ? formatTime(time, format) : null,
                    e.stay ? `${e.stay.nights} ${e.stay.nights === 1 ? 'night' : 'nights'}` : null,
                    t2?.provider_number,
                    t2?.seats ? `Seat ${t2.seats}` : null,
                    b?.booked_through,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </Tap>
              {b?.confirmation_number ? (
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel={`Confirmation ${b.confirmation_number}, tap to copy`}
                  onPress={() => {
                    void Clipboard.setStringAsync(b.confirmation_number!);
                    Alert.alert('Copied', b.confirmation_number!);
                  }}
                  style={styles.conf}
                >
                  <Text style={styles.confLabel}>CONFIRMATION</Text>
                  <Text style={styles.confNumber} selectable>
                    {b.confirmation_number}
                  </Text>
                </Tap>
              ) : (
                <Text style={styles.note}>No confirmation number saved.</Text>
              )}
              {e.local_name || e.local_address ? <Text style={styles.local}>{[e.local_name, e.local_address].filter(Boolean).join('\n')}</Text> : null}
              <View style={styles.row}>
                {b?.booking_phone ? <Call label="Booking line" phone={b.booking_phone} /> : null}
                {e.phone ? <Call label="Place" phone={e.phone} /> : null}
              </View>
            </Card>
          </View>
        );
      })}
    </MenuPage>
  );
}

/** Menu > Emergency: numbers, the Canadian office, Ottawa's 24/7 line and tonight's hotel. */
export function EmergencyView({ visible, country, hotel, onClose }: { visible: boolean; country: string | null; hotel: Entry | null; onClose: () => void }) {
  const info = emergencyFor(country);
  return (
    <MenuPage visible={visible} title={`Emergency${country ? ` · ${country}` : ''}`} onClose={onClose}>
      {info ? (
        <Card>
          <Head>LOCAL EMERGENCY NUMBERS</Head>
          <View style={styles.row}>
            {info.numbers.map((n) => (
              <Call key={n.number} label={n.label} phone={n.number} />
            ))}
          </View>
        </Card>
      ) : (
        <Text style={styles.note}>No emergency numbers saved for {country ?? 'this place'} yet. Ask Claude to add them before the trip.</Text>
      )}
      {info?.offices.map((o) => (
        <Card key={o.name}>
          <Head>CANADIAN OFFICE</Head>
          <Text style={styles.title}>{o.name}</Text>
          <Text style={styles.local} selectable>
            {o.address}
          </Text>
          <View style={styles.row}>
            <Call label="24/7" phone={o.phone} />
          </View>
          <Text style={styles.sub} selectable>
            {o.email}
          </Text>
        </Card>
      ))}
      <Card>
        <Head>GOVERNMENT OF CANADA, OTTAWA (24/7)</Head>
        <Text style={styles.sub}>Emergency Watch and Response Centre. Collect calls accepted.</Text>
        <View style={styles.row}>
          <Call label="Ottawa" phone={EWRC.phone} />
          {info?.ewrcLocal ? <Call label="Toll-free here" phone={info.ewrcLocal} /> : null}
        </View>
        <Text style={styles.sub} selectable>
          {EWRC.email}
        </Text>
      </Card>
      {hotel ? (
        <Card>
          <Head>TONIGHT&apos;S HOTEL</Head>
          <Text style={styles.title}>{hotel.title}</Text>
          {hotel.local_name || hotel.local_address ? (
            <Text style={styles.big} selectable>
              {[hotel.local_name, hotel.local_address].filter(Boolean).join('\n')}
            </Text>
          ) : null}
          <Text style={styles.local} selectable>
            {hotel.address_lookup?.google || hotel.address || ''}
          </Text>
          {hotel.phone ? (
            <View style={styles.row}>
              <Call label="Hotel" phone={hotel.phone} />
            </View>
          ) : null}
        </Card>
      ) : null}
      <Text style={styles.note}>Numbers and offices from travel.gc.ca, checked Dec 18, 2026.</Text>
    </MenuPage>
  );
}

/** Menu > Trip days: choose the day the map shows. */
export function TripDaysView({
  visible,
  days,
  places,
  today,
  current,
  onPick,
  onClose,
}: {
  visible: boolean;
  days: TripDay[];
  places: Place[];
  today: string;
  current: string | null;
  onPick: (d: TripDay) => void;
  onClose: () => void;
}) {
  return (
    <MenuPage visible={visible} title="Trip days" onClose={onClose}>
      {weeksOf(days).map((week, n) => (
        <View key={week[0].id} style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={styles.weekHead}>
            {`Week ${n + 1} · ${formatDateRange(week[0].date, week[week.length - 1].date)}`}
          </Text>
          <View style={styles.week}>
            {week.map((d, i) => {
              const on = d.id === current;
              const weekend = [0, 6].includes(weekdayOf(d.date));
              return (
                <Tap
                  key={d.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => onPick(d)}
                  style={[styles.dayRow, i > 0 && styles.dayLine, weekend && styles.weekend, on && styles.dayOn]}
                >
                  <Text style={styles.title}>
                    {formatDate(d.date, { weekday: true })}
                    {d.date === today ? '  · Today' : ''}
                  </Text>
                  <Text style={styles.sub}>{[dayOfTrip(days, d), places.find((p) => p.id === d.place_id)?.name].filter(Boolean).join(' · ')}</Text>
                </Tap>
              );
            })}
          </View>
        </View>
      ))}
    </MenuPage>
  );
}

export function Choice<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={styles.row}>
      {options.map((o) => (
        <Tap
          key={o.value}
          accessibilityRole="button"
          accessibilityState={{ selected: value === o.value }}
          onPress={() => onChange(o.value)}
          style={[styles.chip, value === o.value && styles.chipOn]}
        >
          <Text style={[styles.chipText, value === o.value && styles.chipTextOn]}>{o.label}</Text>
        </Tap>
      ))}
    </View>
  );
}

/** Menu > Settings: directions app, units, and the offline copy. */
export function SettingsView({
  visible,
  settings,
  onChange,
  onRefresh,
  onClose,
  extra,
}: {
  visible: boolean;
  settings: TravelSettings;
  onChange: (p: Partial<TravelSettings>) => void;
  onRefresh: () => void;
  onClose: () => void;
  /** Push notifications and nearby alerts (V3.3), given by the trip screen. */
  extra?: ReactNode;
}) {
  const [savedAt, setSavedAt] = useState<string | null>(null);
  useEffect(() => {
    if (visible) void offlineSavedAt().then(setSavedAt);
  }, [visible]);
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  return (
    <MenuPage visible={visible} title="Settings" onClose={onClose}>
      {extra}
      <Card>
        <Head icon="map">DIRECTIONS APP</Head>
        <Choice<DirectionsApp>
          value={settings.directionsApp}
          onChange={(v) => onChange({ directionsApp: v })}
          options={(Object.keys(APP_NAMES) as DirectionsApp[]).map((k) => ({
            value: k,
            label: APP_NAMES[k],
          }))}
        />
        <Text style={styles.note}>Walk, Transit and Car open this app. Waze has no transit or walking: it drives.</Text>
      </Card>
      <Card>
        <Head icon="ruler">DISTANCES</Head>
        <Choice
          value={settings.units}
          onChange={(v) => onChange({ units: v })}
          options={[
            { value: 'km', label: 'Kilometres' },
            { value: 'mi', label: 'Miles' },
          ]}
        />
      </Card>
      <Card>
        <Head icon="photo">GOOGLE PHOTOS</Head>
        <Choice
          value={settings.googlePhotos}
          onChange={(v) => onChange({ googlePhotos: v })}
          options={[
            { value: 'wifi', label: 'On Wi-Fi' },
            { value: 'always', label: 'Always' },
            { value: 'off', label: 'Off' },
          ]}
        />
        <Text style={styles.note}>
          Free Wikimedia photos always show when online. Google photos fill in for places Wikimedia lacks, such as restaurants; each one is billed to the Google Maps account.
        </Text>
      </Card>
      <Card>
        <Head icon="arrow.down.circle">OFFLINE COPY</Head>
        <Text style={styles.sub}>
          {savedAt
            ? `Saved on this phone ${fmt(savedAt)}. Your bookings, confirmation numbers and local addresses stay. Google's addresses, hours and pins stay until ${fmt(googleUntil(savedAt).toISOString())}, then return when the phone is online.`
            : 'Not saved yet: open a trip while online.'}
        </Text>
        <Tap
          accessibilityRole="button"
          onPress={() => {
            onRefresh();
            setTimeout(() => void offlineSavedAt().then(setSavedAt), 3000);
          }}
          style={[styles.chip, styles.chipOn, { alignSelf: 'flex-start' }]}
        >
          <Text style={[styles.chipText, styles.chipTextOn]}>Update now</Text>
        </Tap>
      </Card>
      <AboutCard />
    </MenuPage>
  );
}

/**
 * Menu > Guide (change request 51): the seven Guide sections for the place of the day shown, with a
 * choice of the trip's other places at the top. Read only; kept in the offline copy.
 */
export function GuideView({
  visible,
  places,
  guides,
  placeKey,
  onClose,
}: {
  visible: boolean;
  places: Place[];
  guides: PlaceGuide[];
  placeKey: string | null;
  onClose: () => void;
}) {
  const money = useMoney();
  // A place visited twice (Hanoi) has one Guide: list each place once, in trip order.
  const unique = places
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .filter((p, i, all) => all.findIndex((x) => x.place_key === p.place_key) === i);
  // The place picked here; back to the day's place each time the Guide closes.
  const [picked, setPicked] = useState<string | null>(null);
  const close = () => {
    setPicked(null);
    onClose();
  };
  const key = picked ?? placeKey ?? unique[0]?.place_key ?? null;
  const place = unique.find((p) => p.place_key === key) ?? null;
  const guide = guides.find((g) => g.place_key === key) ?? null;
  const sections = GUIDE_SECTIONS.filter((s) => guide?.[s.key]);
  return (
    <MenuPage visible={visible} title={place ? `Guide · ${place.name}` : 'Guide'} onClose={close}>
      {unique.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {unique.map((p) => {
            const on = p.place_key === key;
            return (
              <Tap
                key={p.place_key}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => setPicked(p.place_key)}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{p.name}</Text>
              </Tap>
            );
          })}
        </ScrollView>
      ) : null}
      {sections.length === 0 ? <Text style={styles.note}>No Guide for {place?.name ?? 'this place'} yet. Ask Claude to fill it, or write it on the website.</Text> : null}
      {sections.map((s) => (
        <Card key={s.key}>
          <Head>{s.title.toUpperCase()}</Head>
          <Text style={styles.local} selectable>
            {money.text(guide![s.key] ?? '')}
          </Text>
          {guide!.sources?.[s.key] ? <Text style={styles.note}>Source: {guide!.sources[s.key]}</Text> : null}
        </Card>
      ))}
    </MenuPage>
  );
}

/** At the end of Settings (change requests 46 and 101): the version and build number, read from the installed app. */
function AboutCard() {
  const version = Application.nativeApplicationVersion ?? '?';
  const build = Application.nativeBuildVersion ?? '?';
  return (
    <Card>
      <Head icon="info.circle">ABOUT</Head>
      <Text style={styles.title} selectable>{`${Application.applicationName ?? 'Trip Planner'} ${version} (${build})`}</Text>
      <Text style={styles.note}>The number in brackets is the build, as TestFlight shows it.</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: t.bg },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.line,
  },
  barTitle: { flex: 1, color: t.ink, fontSize: 17, fontWeight: '800' },
  done: { minHeight: 44, justifyContent: 'center' },
  doneText: { color: t.blue, fontSize: 17, fontWeight: '600' },
  card: {
    backgroundColor: t.panel,
    borderRadius: 16,
    padding: 14,
    gap: 8,
    borderWidth: 1,
    borderColor: t.line,
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  side: { minHeight: 44, minWidth: 64, justifyContent: 'center' },
  head: { color: t.mute, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  title: { color: t.ink, fontSize: 17, fontWeight: '700' },
  sub: { color: t.sub, fontSize: 15, lineHeight: 20 },
  local: { color: t.ink, fontSize: 15, lineHeight: 21 },
  big: { color: t.ink, fontSize: 22, fontWeight: '700', lineHeight: 29 },
  note: { color: t.mute, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  call: {
    minHeight: 52,
    minWidth: 96,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: t.chip,
    justifyContent: 'center',
  },
  callLabel: { color: t.sub, fontSize: 12, fontWeight: '600' },
  callNumber: { color: t.blue, fontSize: 17, fontWeight: '800' },
  conf: { backgroundColor: t.chip, borderRadius: 12, padding: 10 },
  confLabel: {
    color: t.mute,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  confNumber: {
    color: t.ink,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 1,
  },
  weekHead: { color: t.sub, fontSize: 13, fontWeight: '600', marginTop: 4 },
  week: { backgroundColor: t.panel, borderRadius: 16, borderWidth: 1, borderColor: t.line, overflow: 'hidden' },
  dayRow: { padding: 12 },
  dayLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line },
  weekend: { backgroundColor: t.chip },
  dayOn: { borderColor: t.blue, borderTopColor: t.blue, borderWidth: 2, borderTopWidth: 2, borderRadius: 14 },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 19,
    backgroundColor: t.chip,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: t.blue },
  chipText: { color: t.ink, fontSize: 15, fontWeight: '600' },
  chipTextOn: { color: t.onBlue },
});
