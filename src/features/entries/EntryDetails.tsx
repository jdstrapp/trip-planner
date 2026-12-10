import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { DateField } from '@/components/DateField';
import { TimeField } from '@/components/TimeField';
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  IconButton,
  MenuChip,
  Notice,
  Row,
  SectionTitle,
  ToggleChip,
  text,
} from '@/components/ui';
import { useDeleteEntry, useSaveEntry, useSetEntryArchived } from '@/data/hooks';
import { TRANSPORT_MODES, type Entry, type Place, type Trip } from '@/data/models';
import { addDays, formatDate, isIsoDate } from '@/domain/dates';
import {
  addBookingLabel,
  BOOKING_LABEL,
  STAGES,
  STAGE_LABEL,
  STANDARD_TYPES,
  type BookingStatus,
  type Stage,
} from '@/domain/entryTypes';
import { needsCheck } from '@/domain/review';
import { deviceTimeZone, zoneLabel, type TimeFormat } from '@/domain/time';
import { autoZone, offsetText, placeAt, tripZoneOptions, zoneOfPlaceAt, type ZoneContext } from '@/domain/zones';
import { ZonePicker } from '@/components/ZonePicker';
import { colors, font, space } from '@/theme/tokens';
import {
  changeBooking,
  changeType,
  draftToPayload,
  emptyBooking,
  entryToDraft,
  newDraft,
  type DraftContext,
  type DraftErrors,
  type EntryDraft,
} from './draft';
import { whenText } from './present';

type Props = {
  trip: Trip;
  places: Place[];
  ctx: DraftContext;
  /** Trip days, places and guides, to work out and offer time zones. */
  zones: ZoneContext;
  format: TimeFormat;
  /** Existing entry, or a new unsaved draft. */
  entry: Entry | null;
  initialDraft?: EntryDraft;
  allEntries: Entry[];
  onClose: () => void;
  onSaved: (id: string) => void;
  onOpen: (id: string) => void;
};

/** Shown on every archived entry: archiving never touches a real booking. */
export const ARCHIVE_PROVIDER_NOTE = 'Any real bookings are unchanged: nothing was cancelled or changed with the provider.';

export function EntryDetails({ trip, places, ctx, zones, format, entry, initialDraft, allEntries, onClose, onSaved, onOpen }: Props) {
  const loaded = useMemo(
    () => (entry ? entryToDraft(entry, ctx) : initialDraft ?? newDraft(trip.id, trip.home_time_zone)),
    // Reload when a different entry opens or the saved entry changes on the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entry?.id, entry?.updated_at, initialDraft],
  );
  const [d, setD] = useState<EntryDraft>(loaded);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [showAll, setShowAll] = useState(!entry);
  const [customType, setCustomType] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'delete' | null>(null);
  const [nightForm, setNightForm] = useState<{ date: string; place: string } | null>(null);
  const [zoneChosen, setZoneChosen] = useState(false);

  const save = useSaveEntry();
  const archive = useSetEntryArchived(trip.id);
  const remove = useDeleteEntry(trip.id);
  const saveNight = useSaveEntry();

  // Reset local edits when a different entry (or a newer saved version) loads.
  const [loadedFrom, setLoadedFrom] = useState(loaded);
  if (loadedFrom !== loaded) {
    setLoadedFrom(loaded);
    setD(loaded);
    setErrors({});
    setShowAll(!entry);
    setCustomType(null);
    setZoneChosen(false);
  }
  useEffect(() => {
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  const dirty = JSON.stringify(d) !== JSON.stringify(loaded);
  const archived = !!entry?.archived_at;
  const isNew = !entry;
  const isStay = d.type === 'Stay';
  const isTransport = d.type === 'Getting around';
  const ai = d.ai_fields;
  const set = <K extends keyof EntryDraft>(k: K, v: EntryDraft[K]) => setD((p) => ({ ...p, [k]: v }));
  // A new entry's zone follows its date or place until the owner picks one (zoneChosen).
  const setWhen = (k: 'date' | 'place_id', v: string | null) =>
    setD((p) => {
      const next = { ...p, [k]: v } as EntryDraft;
      return isNew && !zoneChosen ? { ...next, zone: autoZone(zones, next.date || null, next.place_id) } : next;
    });
  const setLeg = (patch: Partial<NonNullable<EntryDraft['transport']>>) =>
    setD((p) => {
      if (!p.transport) return p;
      const t = { ...p.transport, ...patch };
      if (isNew && !zoneChosen) {
        if (patch.dep_date !== undefined) t.dep_zone = autoZone(zones, t.dep_date || null);
        if (patch.arr_date !== undefined) t.arr_zone = autoZone(zones, t.arr_date || null);
      }
      return { ...p, transport: t };
    });
  const zoneOptions = (date: string | null | undefined, current: string) => tripZoneOptions(zones, { current, device: deviceTimeZone(), date });
  /** "Ho Chi Minh City uses Ho Chi Minh time (UTC+7)" when the entry's place has a different zone. */
  const zoneSuggestion = (date: string | null | undefined, placeId?: string | null) => {
    const place = placeAt(zones, date, placeId);
    const z = zoneOfPlaceAt(zones, date, placeId);
    return place && z ? { zone: z, text: `${place.name} uses ${zoneLabel(z)} time (${offsetText(z, date)}).` } : null;
  };
  const chooseZone = (apply: () => void) => {
    setZoneChosen(true);
    apply();
  };
  const err = (k: string) => errors[k];
  const visible = (v: string | null | undefined, key?: string) => showAll || !!(v && v.trim()) || (key ? !!errors[key] : false);

  const children = entry ? allEntries.filter((e) => e.parent_entry_id === entry.id) : [];
  const parent = d.parent_entry_id ? allEntries.find((e) => e.id === d.parent_entry_id) : undefined;

  async function submit() {
    const r = draftToPayload(d, ctx, isNew ? undefined : loaded);
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    setErrors({});
    try {
      const id = await save.mutateAsync(r.payload);
      onSaved(id);
    } catch {
      // shown from save.error
    }
  }

  function markChecked() {
    // Owner review: clears every remaining marker on this entry.
    setD((p) => ({ ...p, ai_fields: {}, checked_at: new Date().toISOString() }));
  }

  const typeOptions = [
    ...STANDARD_TYPES.map((t) => ({ value: t as string, label: t })),
    ...(!(STANDARD_TYPES as readonly string[]).includes(d.type) ? [{ value: d.type, label: d.type }] : []),
  ];

  return (
    <View style={styles.panel}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* 1. Title and close/archive actions */}
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Field
              label="Name"
              value={d.title}
              onChangeText={(v) => set('title', v)}
              error={err('title')}
              aiFilled={!!ai.title}
              autoFocus={isNew && !d.title}
            />
          </View>
          {!isNew ? (
            <Button
              label={archived ? 'Restore' : 'Archive'}
              variant="secondary"
              compact
              busy={archive.isPending}
              // Owner decision (Dec 9, 2026): archive at once; the panel then says bookings are unchanged.
              onPress={() => archive.mutate({ id: entry!.id, archived: !archived })}
            />
          ) : null}
          <IconButton label="Close details" glyph="×" onPress={onClose} />
        </View>

        {archive.error ? <Notice tone="error">{archive.error.message}</Notice> : null}
        {archived ? (
          <Notice tone="info">
            Archived {formatDate(entry!.archived_at!.slice(0, 10), { year: true })}. {ARCHIVE_PROVIDER_NOTE}
            {children.length ? ` Its ${children.length} included ${children.length === 1 ? 'night was' : 'nights were'} archived too.` : ''} Restore it to plan with
            it again.
          </Notice>
        ) : null}

        {/* 2. Type, Stage, Booking and To check chips */}
        <Row>
          <MenuChip
            label="Type"
            value={d.type}
            options={typeOptions}
            aiFilled={!!ai.type}
            onChange={(v) => setD((p) => changeType(p, v, trip.home_time_zone))}
            extra={{ label: 'Custom type…', onPress: () => setCustomType('') }}
          />
          <MenuChip<Stage>
            label="Stage"
            value={d.stage}
            options={STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))}
            onChange={(v) => set('stage', v)}
          />
          {d.parent_entry_id ? (
            <Badge label={parent ? `In tour: ${parent.title}` : 'In tour'} />
          ) : (
            <MenuChip<BookingStatus>
              label="Booking"
              value={d.booking_status}
              tone={d.booking_status === 'to_book' ? 'amber' : 'neutral'}
              options={(['not_needed', 'to_book', 'booked'] as const).map((b) => ({ value: b, label: BOOKING_LABEL[b] }))}
              onChange={(v) => setD((p) => changeBooking(p, v))}
            />
          )}
          {needsCheck(ai) ? (
            <Button label="To check ✓" variant="secondary" compact onPress={markChecked} accessibilityHint="Marks all guessed values as checked" />
          ) : null}
        </Row>
        {customType !== null ? (
          <Row>
            <Field label="Custom type" value={customType} onChangeText={setCustomType} autoFocus style={{ flex: 1 }} />
            <Button
              label="Use"
              compact
              onPress={() => {
                if (customType.trim()) setD((p) => changeType(p, customType.trim(), trip.home_time_zone));
                setCustomType(null);
              }}
            />
          </Row>
        ) : null}
        {needsCheck(ai) ? (
          <Text style={text.mute}>
            <Text style={{ color: "#e8a33d" }}>● </Text>Values with an amber dot were guessed. Edit them, or choose To check once you have checked them.
          </Text>
        ) : null}
        {entry?.stay && !isStay ? (
          <Notice tone="warn">Saving with this type removes the stay dates (check-in and nights).</Notice>
        ) : null}
        {entry?.transport && !isTransport ? (
          <Notice tone="warn">Saving with this type removes the departure and arrival details.</Notice>
        ) : null}

        {/* 3. Description */}
        {visible(d.description) ? (
          <Field label="Description" value={d.description} onChangeText={(v) => set('description', v)} multiline aiFilled={!!ai.description} />
        ) : null}

        {/* 5. Planning facts */}
        {isStay && d.stay ? (
          <Section title="Stay">
            <Row>
              <Field
                label="Town or area"
                value={d.stay.place_name}
                onChangeText={(v) => set('stay', { ...d.stay!, place_name: v })}
                error={err('stay.place_name')}
                hint="Stays in the same town next to each other form one place."
                style={styles.grow}
              />
              <Field label="Country" value={d.stay.country} onChangeText={(v) => set('stay', { ...d.stay!, country: v })} style={styles.grow} />
            </Row>
            <Row>
              <DateField
                label="Check-in day"
                value={d.stay.check_in_day}
                onChange={(v) => set('stay', { ...d.stay!, check_in_day: v })}
                error={err('stay.check_in_day')}
                style={styles.grow}
              />
              <Field
                label="Nights"
                value={d.stay.nights}
                onChangeText={(v) => set('stay', { ...d.stay!, nights: v })}
                inputMode="numeric"
                error={err('stay.nights')}
                style={styles.narrow}
              />
            </Row>
            {isIsoDate(d.stay.check_in_day) && Number(d.stay.nights) > 0 ? (
              <Text style={text.mute}>Check-out {formatDate(addDays(d.stay.check_in_day, Number(d.stay.nights)), { weekday: true, year: true })}</Text>
            ) : null}
            <Row>
              <TimeField label="Check-in time" value={d.stay.check_in_time} onChange={(v) => set('stay', { ...d.stay!, check_in_time: v })} format={format} error={err('stay.check_in_time')} style={styles.grow} />
              <TimeField label="Check-out time" value={d.stay.check_out_time} onChange={(v) => set('stay', { ...d.stay!, check_out_time: v })} format={format} error={err('stay.check_out_time')} style={styles.grow} />
            </Row>
            {visible(d.stay.accommodation_name) ? (
              <Field
                label="Accommodation name (if different)"
                value={d.stay.accommodation_name}
                onChangeText={(v) => set('stay', { ...d.stay!, accommodation_name: v })}
              />
            ) : null}
          </Section>
        ) : null}

        {isTransport && d.transport ? (
          <Section title="Getting around">
            <Row>
              <MenuChip
                label="Transport"
                value={d.transport.transport_mode}
                options={TRANSPORT_MODES}
                onChange={(v) => set('transport', { ...d.transport!, transport_mode: v })}
              />
            </Row>
            <Row>
              <Field label="From" value={d.transport.origin} onChangeText={(v) => set('transport', { ...d.transport!, origin: v })} style={styles.grow} />
              <Field label="To" value={d.transport.destination} onChangeText={(v) => set('transport', { ...d.transport!, destination: v })} style={styles.grow} />
            </Row>
            <Row>
              <DateField label="Departure date" value={d.transport.dep_date} onChange={(v) => setLeg({ dep_date: v })} error={err('transport.dep_date')} style={styles.grow} />
              <TimeField label="Departs" value={d.transport.dep_time} onChange={(v) => setLeg({ dep_time: v })} format={format} error={err('transport.dep_time')} style={styles.grow} />
              <ZonePicker
                label="Departure time zone"
                value={d.transport.dep_zone}
                options={zoneOptions(d.transport.dep_date, d.transport.dep_zone)}
                date={d.transport.dep_date}
                onChange={(z) => chooseZone(() => setLeg({ dep_zone: z }))}
                error={err('transport.dep_zone')}
                style={styles.grow}
              />
            </Row>
            <Row>
              <DateField label="Arrival date" value={d.transport.arr_date} onChange={(v) => setLeg({ arr_date: v })} error={err('transport.arr_date')} style={styles.grow} />
              <TimeField label="Arrives" value={d.transport.arr_time} onChange={(v) => setLeg({ arr_time: v })} format={format} error={err('transport.arr_time')} style={styles.grow} />
              <ZonePicker
                label="Arrival time zone"
                value={d.transport.arr_zone}
                options={zoneOptions(d.transport.arr_date || d.transport.dep_date, d.transport.arr_zone)}
                date={d.transport.arr_date || d.transport.dep_date}
                onChange={(z) => chooseZone(() => setLeg({ arr_zone: z }))}
                error={err('transport.arr_zone')}
                style={styles.grow}
              />
            </Row>
            <Row>
              {visible(d.transport.provider_number) ? (
                <Field label="Flight or train number" value={d.transport.provider_number} onChangeText={(v) => set('transport', { ...d.transport!, provider_number: v })} style={styles.grow} />
              ) : null}
              {visible(d.transport.seats) ? (
                <Field label="Seats" value={d.transport.seats} onChangeText={(v) => set('transport', { ...d.transport!, seats: v })} style={styles.grow} />
              ) : null}
              {visible(d.transport.route_reference) ? (
                <Field label="Route reference" value={d.transport.route_reference} onChangeText={(v) => set('transport', { ...d.transport!, route_reference: v })} style={styles.grow} />
              ) : null}
            </Row>
          </Section>
        ) : null}

        {!isStay && !isTransport ? (
          <Section title="When">
            <Row>
              <DateField
                label="Date"
                value={d.date}
                onChange={(v) => setWhen('date', v)}
                error={err('date')}
                hint={d.start_time ? undefined : 'Without a time, the entry goes on this trip day.'}
                style={styles.grow}
              />
              <TimeField label="Start" value={d.start_time} onChange={(v) => set('start_time', v)} format={format} error={err('start_time')} style={styles.grow} />
              <TimeField label="End" value={d.end_time} onChange={(v) => set('end_time', v)} format={format} error={err('end_time')} style={styles.grow} />
            </Row>
            {d.start_time || d.end_time || errors.zone ? (
              <Row>
                <ZonePicker
                  label="Time zone"
                  value={d.zone}
                  options={zoneOptions(d.date, d.zone)}
                  date={d.date}
                  onChange={(z) => chooseZone(() => set('zone', z))}
                  suggestion={zoneSuggestion(d.date, d.place_id)}
                  error={err('zone')}
                  hint={`Times are shown in ${zoneLabel(d.zone || trip.home_time_zone)} time.`}
                  style={styles.grow}
                />
                {visible(d.end_date, 'end_date') ? (
                  <DateField label="End date (if later)" value={d.end_date} onChange={(v) => set('end_date', v)} error={err('end_date')} style={styles.grow} />
                ) : null}
              </Row>
            ) : null}
            {!d.date && places.length ? (
              <View style={{ gap: space.xs }}>
                <Text style={styles.label}>Place</Text>
                <MenuChip
                  label="Place"
                  value={d.place_id ?? ''}
                  options={[{ value: '', label: 'Whole trip' }, ...places.map((p) => ({ value: p.id, label: `${p.name} (${formatDate(p.first_day)} – ${formatDate(p.last_day)})` }))]}
                  onChange={(v) => setWhen('place_id', v || null)}
                />
              </View>
            ) : null}
          </Section>
        ) : null}

        {/* 6. Optional values (only occupied ones unless Add details is on) */}
        <Section title="Contact and location">
          {visible(d.address) ? <Field label="Address" value={d.address} onChangeText={(v) => set('address', v)} aiFilled={!!ai.address} /> : null}
          {visible(d.local_name) || visible(d.local_address) ? (
            <Row>
              {visible(d.local_name) ? <Field label="Local name" value={d.local_name} onChangeText={(v) => set('local_name', v)} style={styles.grow} /> : null}
              {visible(d.local_address) ? <Field label="Local address" value={d.local_address} onChangeText={(v) => set('local_address', v)} style={styles.grow} /> : null}
            </Row>
          ) : null}
          <Row>
            {visible(d.phone) ? <Field label="Phone" value={d.phone} onChangeText={(v) => set('phone', v)} inputMode="tel" style={styles.grow} /> : null}
            {visible(d.email, 'email') ? <Field label="Email" value={d.email} onChangeText={(v) => set('email', v)} inputMode="email" autoCapitalize="none" error={err('email')} style={styles.grow} /> : null}
          </Row>
          {visible(d.website, 'website') ? <Field label="Website" value={d.website} onChangeText={(v) => set('website', v)} autoCapitalize="none" inputMode="url" error={err('website')} aiFilled={!!ai.website} /> : null}
          {visible(d.reserve_url, 'reserve_url') ? (
            <Field label="Reservation or booking page" value={d.reserve_url} onChangeText={(v) => set('reserve_url', v)} autoCapitalize="none" inputMode="url" error={err('reserve_url')} hint="Booking happens on the provider's site; this app never books or pays." />
          ) : null}
          {!showAll ? <Button label="Add details" variant="link" compact onPress={() => setShowAll(true)} /> : null}
        </Section>

        {/* 7. Booking and payment details */}
        {!d.parent_entry_id ? (
          <Section title="Booking">
            {d.booking ? (
              <>
                <Row>
                  <Field label="Confirmation number" value={d.booking.confirmation_number} onChangeText={(v) => set('booking', { ...d.booking!, confirmation_number: v })} style={styles.grow} />
                  <Field label="Booked through" value={d.booking.booked_through} onChangeText={(v) => set('booking', { ...d.booking!, booked_through: v })} style={styles.grow} />
                </Row>
                <Row>
                  <Field label="Total" value={d.booking.total} onChangeText={(v) => set('booking', { ...d.booking!, total: v })} inputMode="decimal" error={err('booking.total')} style={styles.grow} />
                  <Field label="Currency" value={d.booking.currency} onChangeText={(v) => set('booking', { ...d.booking!, currency: v })} autoCapitalize="characters" maxLength={3} error={err('booking.currency')} style={styles.narrow} />
                  <Field label="Price basis" value={d.booking.unit} onChangeText={(v) => set('booking', { ...d.booking!, unit: v })} placeholder="per night" style={styles.grow} />
                </Row>
                <Row>
                  <DateField label="Booked on" value={d.booking.booked_on} onChange={(v) => set('booking', { ...d.booking!, booked_on: v })} error={err('booking.booked_on')} style={styles.grow} />
                  <DateField label="Book by" value={d.booking.book_by} onChange={(v) => set('booking', { ...d.booking!, book_by: v })} error={err('booking.book_by')} style={styles.grow} />
                </Row>
                <Field label="Booking phone" value={d.booking.booking_phone} onChangeText={(v) => set('booking', { ...d.booking!, booking_phone: v })} inputMode="tel" />
                <Field label="Terms" value={d.booking.terms} onChangeText={(v) => set('booking', { ...d.booking!, terms: v })} multiline />
                <Button label="Remove booking details" variant="link" compact onPress={() => set('booking', null)} />
              </>
            ) : (
              <Button label={addBookingLabel(d.type)} variant="secondary" compact onPress={() => set('booking', emptyBooking(trip.home_currency))} />
            )}

            {d.payments.map((p, i) => (
              <View key={`p${i}`} style={styles.subCard}>
                <Row>
                  <Field label="Payment" value={p.label} onChangeText={(v) => set('payments', d.payments.map((x, j) => (j === i ? { ...x, label: v } : x)))} placeholder="Deposit" style={styles.grow} />
                  <Field label="Amount" value={p.amount} onChangeText={(v) => set('payments', d.payments.map((x, j) => (j === i ? { ...x, amount: v } : x)))} inputMode="decimal" error={err(`payments.${i}.amount`)} style={styles.narrow} />
                  <Field label="Currency" value={p.currency} onChangeText={(v) => set('payments', d.payments.map((x, j) => (j === i ? { ...x, currency: v } : x)))} autoCapitalize="characters" maxLength={3} error={err(`payments.${i}.currency`)} style={styles.narrow} />
                </Row>
                <Row>
                  <DateField label="Due" value={p.due_date} onChange={(v) => set('payments', d.payments.map((x, j) => (j === i ? { ...x, due_date: v } : x)))} error={err(`payments.${i}.due_date`)} style={styles.grow} />
                  <ToggleChip label={p.paid ? 'Paid' : 'Not paid'} on={p.paid} onPress={() => set('payments', d.payments.map((x, j) => (j === i ? { ...x, paid: !x.paid, paid_at: x.paid ? null : x.paid_at } : x)))} />
                  <Button label="Remove" variant="link" compact onPress={() => set('payments', d.payments.filter((_, j) => j !== i))} />
                </Row>
              </View>
            ))}
            <Button
              label="Add payment"
              variant="link"
              compact
              onPress={() => set('payments', [...d.payments, { label: '', amount: '', currency: d.booking?.currency || trip.home_currency, due_date: '', paid: false, paid_at: null }])}
            />

            {d.deadlines.map((x, i) => (
              <View key={`d${i}`} style={styles.subCard}>
                <Row>
                  <DateField label="Cancellation deadline" value={x.date} onChange={(v) => set('deadlines', d.deadlines.map((y, j) => (j === i ? { ...y, date: v } : y)))} error={err(`deadlines.${i}.date`)} style={styles.grow} />
                  <TimeField label="Time" value={x.time} onChange={(v) => set('deadlines', d.deadlines.map((y, j) => (j === i ? { ...y, time: v } : y)))} format={format} error={err(`deadlines.${i}.time`)} style={styles.grow} />
                </Row>
                <Field label="What happens" value={x.description} onChangeText={(v) => set('deadlines', d.deadlines.map((y, j) => (j === i ? { ...y, description: v } : y)))} placeholder="Free cancellation until" />
                <Row>
                  <Field label="Penalty after" value={x.penalty_text} onChangeText={(v) => set('deadlines', d.deadlines.map((y, j) => (j === i ? { ...y, penalty_text: v } : y)))} style={styles.grow} />
                  <Button label="Remove" variant="link" compact onPress={() => set('deadlines', d.deadlines.filter((_, j) => j !== i))} />
                </Row>
              </View>
            ))}
            <Button
              label="Add cancellation deadline"
              variant="link"
              compact
              onPress={() => set('deadlines', [...d.deadlines, { date: '', time: '23:59', description: 'Free cancellation until', penalty_text: '' }])}
            />
          </Section>
        ) : null}

        {/* 8. Tour nights */}
        {!isNew && d.type === 'Tours and tickets' && !d.parent_entry_id ? (
          <Section title="Tour nights">
            {children.length ? (
              children.map((c) => (
                <Button key={c.id} label={`${c.title} · ${whenText(c, format)}`} variant="link" compact onPress={() => onOpen(c.id)} />
              ))
            ) : (
              <Text style={text.mute}>Overnight stays included in this tour appear here, with no booking of their own.</Text>
            )}
            {nightForm ? (
              <View style={styles.subCard}>
                <Row>
                  <DateField label="Night of" value={nightForm.date} onChange={(v) => setNightForm({ ...nightForm, date: v })} style={styles.grow} />
                  <Field label="Town or area" value={nightForm.place} onChangeText={(v) => setNightForm({ ...nightForm, place: v })} style={styles.grow} />
                </Row>
                {saveNight.error ? <Notice tone="error">{saveNight.error.message}</Notice> : null}
                <Row>
                  <Button
                    label="Add night"
                    compact
                    busy={saveNight.isPending}
                    disabled={!isIsoDate(nightForm.date) || !nightForm.place.trim()}
                    onPress={async () => {
                      const r = draftToPayload(
                        newDraft(trip.id, trip.home_time_zone, {
                          title: `${d.title}: night of ${formatDate(nightForm.date)}`,
                          type: 'Stay',
                          stage: 'planned',
                          booking_status: 'not_needed',
                          parent_entry_id: entry!.id,
                          stay: { place_name: nightForm.place, country: '', check_in_day: nightForm.date, check_in_time: '', nights: '1', check_out_time: '', accommodation_name: '' },
                        }),
                        ctx,
                      );
                      if (r.ok) {
                        try {
                          await saveNight.mutateAsync(r.payload);
                          setNightForm(null);
                        } catch {
                          // shown above
                        }
                      }
                    }}
                  />
                  <Button label="Cancel" variant="link" compact onPress={() => setNightForm(null)} />
                </Row>
              </View>
            ) : (
              <Button label="Add included night" variant="link" compact onPress={() => setNightForm({ date: '', place: '' })} />
            )}
          </Section>
        ) : null}

        {/* Notes and source */}
        <Section title="Notes and source">
          <Field label="Private notes" value={d.notes} onChangeText={(v) => set('notes', v)} multiline />
          {visible(d.source) ? <Field label="Source" value={d.source} onChangeText={(v) => set('source', v)} /> : null}
          {visible(d.source_url, 'source_url') ? (
            <Field label="Source link" value={d.source_url} onChangeText={(v) => set('source_url', v)} autoCapitalize="none" inputMode="url" error={err('source_url')} />
          ) : null}
        </Section>

        {/* 10. Metadata */}
        {entry ? (
          <Text style={text.mute}>
            Added {formatDate(entry.created_at.slice(0, 10), { year: true })}
            {entry.created_via === 'claude' ? ' from Claude' : ''} · Updated {formatDate(entry.updated_at.slice(0, 10), { year: true })}
            {entry.checked_at ? ` · Checked ${formatDate(entry.checked_at.slice(0, 10), { year: true })}` : ''}
          </Text>
        ) : null}

        {archived ? (
          <Button label="Delete permanently" variant="link" compact onPress={() => setConfirm('delete')} />
        ) : null}
      </ScrollView>

      {/* Save bar */}
      {dirty || isNew || Object.keys(errors).length || save.error ? (
        <View style={styles.saveBar}>
          <View style={{ flex: 1 }}>
            {Object.keys(errors).length ? <Text style={styles.saveError}>Fix the highlighted fields to save.</Text> : null}
            {save.error ? <Text style={styles.saveError}>{save.error.message}</Text> : null}
          </View>
          <Button label={isNew ? 'Cancel' : 'Discard'} variant="secondary" compact onPress={() => (isNew ? onClose() : setD(loaded))} />
          <Button label={isNew ? 'Save entry' : 'Save changes'} compact onPress={submit} busy={save.isPending} />
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirm === 'delete'}
        title="Delete permanently?"
        message={`Delete ${entry?.title ?? 'this entry'} and all its details for good? This cannot be undone, and it does not cancel anything with the provider.`}
        confirmLabel="Delete"
        danger
        busy={remove.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() =>
          remove.mutate(entry!.id, {
            onSuccess: () => {
              setConfirm(null);
              onClose();
            },
            onError: () => setConfirm(null),
          })
        }
      />
      {remove.error ? <Notice tone="error">{remove.error.message}</Notice> : null}
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <SectionTitle>{title}</SectionTitle>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, backgroundColor: colors.card },
  body: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  section: { gap: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.line },
  grow: { flexGrow: 1, flexBasis: 160 },
  narrow: { flexBasis: 90, flexGrow: 0 },
  label: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.ink },
  subCard: { gap: space.sm, padding: space.md, borderRadius: 8, backgroundColor: '#fafaf9', borderWidth: 1, borderColor: colors.line },
  saveBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.card,
  },
  saveError: { fontFamily: font.family, fontSize: 13, color: colors.red },
});
