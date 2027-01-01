// Edit page (change request 110): everything about an entry that the phone can change, on one page
// with Cancel and Save. The website's rules check it (edits.ts). Payments, cancellation deadlines and
// deleting stay on the website. Saving needs a connection.
import DateTimePicker from '@react-native-community/datetimepicker';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActionSheetIOS, Alert, StyleSheet, Text, View } from 'react-native';

import { findPlaces, newSessionToken, pinForAddress, pinForPlace, suggestPlaces, type FindKind, type LatLng } from '@/data/maps';
import type { Entry } from '@/data/models';
import { chosen, lookUp, noPin, type LookupOutcome, type LookupResult } from '@/domain/addressCheck';
import { addDays } from '@/domain/dates';
import { clearAiField } from '@/domain/review';
import { transportQuery } from '@/domain/route';
import { zoneLabel } from '@/domain/time';
import { AIRPORT_KEY, bufferMinutes } from '@/domain/when';
import { Act, Field, Pick, styles as form } from '@/features/capture/parts';
import { changeBooking, emptyBooking, entryToDraft, type DraftContext, type DraftErrors, type DraftResult, type EntryDraft, type StayDraft, type TransportDraft } from '@/features/entries/draft';
import { hoursPlace, withGoogleHours } from '@/features/entries/hoursFetch';
import { checkOutOf } from '@/features/entries/panel';
import { editPayload, withCheckOut, withDate, withDeparture, withStart } from './edits';
import { MenuPage } from './MenuScreens';
import { ActionRow, ChoiceRow, Group, Inside } from './SettingRows';
import { Tap } from './Tap';
import { t } from './theme';

const two = (n: number) => String(n).padStart(2, '0');
const toDate = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), 12);
const fromDate = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const toTime = (s: string) => new Date(2000, 0, 1, Number(s.slice(0, 2)), Number(s.slice(3, 5)));
const fromTime = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;
const hourLater = (s: string) => `${two(Math.min(23, Number(s.slice(0, 2)) + 1))}:${s.slice(3, 5)}`;

/** A date or a time in the iPhone's own small picker; "Add" while there is none. */
function WhenRow({ mode, label, icon, value, start, onChange, clear = true, error, min }: { mode: 'date' | 'time'; label: string; icon?: SFSymbol; value: string; start: string; onChange: (v: string) => void; clear?: boolean; error?: string; min?: string }) {
  const date = mode === 'date';
  return (
    <View>
      <Inside
        icon={icon}
        label={label}
        end={
          value ? (
            <View style={styles.when}>
              <DateTimePicker
                accessibilityLabel={label}
                value={date ? toDate(value) : toTime(value)}
                mode={mode}
                display="compact"
                minimumDate={date && min ? toDate(min) : undefined}
                onChange={(_e, d) => d && onChange(date ? fromDate(d) : fromTime(d))}
              />
              {clear ? (
                <Tap accessibilityRole="button" accessibilityLabel={`Remove: ${label}`} onPress={() => onChange('')} hitSlop={10} style={styles.clear}>
                  <SymbolView name="xmark.circle.fill" size={18} tintColor={t.mute} />
                </Tap>
              ) : null}
            </View>
          ) : (
            <Tap accessibilityRole="button" accessibilityLabel={`Add: ${label}`} onPress={() => onChange(start)} style={styles.add}>
              <SymbolView name="plus" size={14} tintColor={t.blue} />
              <Text style={styles.addText}>Add</Text>
            </Tap>
          )
        }
      />
      {error ? <Text style={[form.error, styles.rowError]}>{error}</Text> : null}
    </View>
  );
}

/** A place Google offers: a suggestion while typing, or a result of Find. */
type Offer = { id: string; main: string; sub: string; take: () => Promise<void> };

const WHERE: Partial<Record<TransportDraft['transport_mode'], string>> = { flight: 'Departure airport', train: 'Departure station', bus: 'Departure stop', ferry: 'Departure terminal' };
const AIRPORT = [60, 90, 120, 150, 180, 210, 240];
const hours = (min: number) => `${min / 60} ${min === 60 ? 'hour' : 'hours'} before`;

export function EditView({
  entry,
  ctx,
  refs,
  today,
  offline,
  saving,
  onSave,
  onClose,
}: {
  entry: Entry;
  ctx: DraftContext;
  /** Known spots of the entry's place, for the check that an address is not far away. */
  refs: LatLng[];
  /** The day a first date starts on. */
  today: string;
  offline: boolean;
  saving: boolean;
  onSave: (r: DraftResult) => void;
  onClose: () => void;
}) {
  const [loaded] = useState(() => entryToDraft(entry, ctx));
  const [d, setD] = useState(loaded);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState(newSessionToken);
  const [typed, setTyped] = useState(false);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [told, setTold] = useState<string | null>(null);

  const set = (patch: Partial<EntryDraft>) => setD((p) => ({ ...p, ...patch }));
  const setStay = (patch: Partial<StayDraft>) => setD((p) => ({ ...p, stay: { ...p.stay!, ...patch } }));
  const setLeg = (patch: Partial<TransportDraft>) => setD((p) => ({ ...p, transport: { ...p.transport!, ...patch } }));
  const st = d.stay;
  const tr = d.transport;
  const pinned = d.latitude != null && d.longitude != null && d.pin_status !== 'missing';
  const near = tr ? null : pinned ? { lat: d.latitude!, lng: d.longitude! } : (refs[0] ?? null);

  const placed = (p: EntryDraft, o: LookupOutcome): EntryDraft => ({ ...p, address_lookup: o.lookup, latitude: o.latitude, longitude: o.longitude, pin_status: o.pin_status, ai_fields: clearAiField(p.ai_fields, 'address') });
  const settle = () => {
    setOffers([]);
    setTyped(false);
    setTold(null);
    setSession(newSessionToken());
  };

  // Suggestions after a pause in typing, as on the website.
  const query = typed ? d.address.trim() : '';
  useEffect(() => {
    if (query.length < 4 || offline) return;
    let live = true;
    const id = setTimeout(() => {
      suggestPlaces(query, session, near)
        .then((list) => {
          if (!live) return;
          setTold(null);
          setOffers(
            list.map((s) => ({
              id: s.placeId,
              main: s.main,
              sub: s.secondary,
              take: async () => {
                const pin = await pinForPlace(s.placeId, session);
                setD((p) => placed({ ...p, address: s.text }, pin ? chosen({ ...pin, placeId: pin.placeId ?? s.placeId }) : noPin('not_found')));
              },
            })),
          );
        })
        .catch((e: Error) => live && setTold(e.message));
    }, 450);
    return () => {
      live = false;
      clearTimeout(id);
    };
    // near is a fresh object each render; the text and session decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, session, offline]);

  const take = async (o: Offer) => {
    setBusy(true);
    try {
      await o.take();
      settle();
    } catch (e) {
      Alert.alert('Could not look it up', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  // Find it by its name; a journey by where it leaves from ("TPE" is looked up as "TPE airport").
  const what = tr ? transportQuery(tr.origin, tr.transport_mode) : d.title.trim();
  const find = async () => {
    if (!what) return;
    setBusy(true);
    try {
      const kind: FindKind | null = tr?.transport_mode === 'flight' ? 'airport' : tr?.transport_mode === 'train' ? 'train_station' : null;
      const list = (await findPlaces(what, near, kind)).slice(0, 5);
      setTyped(false);
      setTold(list.length ? null : `Google found nothing for "${what}". Type an address instead.`);
      setOffers(
        list.map((f) => ({
          id: f.placeId,
          main: f.name,
          sub: f.address,
          take: async () => setD((p) => placed({ ...p, address: tr || !p.address.trim() ? [f.name, f.address].filter((x, i) => i === 1 || !f.address.startsWith(x)).join(', ') : p.address }, chosen(f))),
        })),
      );
    } catch (e) {
      Alert.alert('Could not look it up', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const changed = JSON.stringify(d) !== JSON.stringify(loaded);
  const close = () => {
    if (!changed) return onClose();
    Alert.alert('Discard your changes?', undefined, [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onClose },
    ]);
  };

  /** Several places match a typed address: you choose, save without a pin, or go back to the page. */
  const which = (list: LookupResult[]) =>
    new Promise<LookupResult | 'none' | null>((done) => {
      const few = list.slice(0, 4);
      const options = [...few.map((f) => f.address), 'Save without a pin', 'Cancel'];
      ActionSheetIOS.showActionSheetWithOptions({ options, cancelButtonIndex: few.length + 1, title: 'Which address is it?' }, (i) => done(i < few.length ? few[i] : i === few.length ? 'none' : null));
    });

  const save = async () => {
    const check = editPayload(loaded, d, ctx);
    if (!check.ok) {
      setErrors(check.errors);
      return Alert.alert('Check these first', Object.values(check.errors).join('\n'));
    }
    setErrors({});
    if (!changed) return onClose();
    setBusy(true);
    try {
      let next = d;
      // An address you typed is looked up now, as on the website; a place you chose already has its pin.
      if (typed && d.address.trim() !== loaded.address.trim()) {
        if (!d.address.trim()) next = { ...d, address_lookup: null, latitude: null, longitude: null, pin_status: 'missing' };
        else {
          const { outcome, choices } = await lookUp(d.address.trim(), tr ? [] : refs, (q) => findPlaces(q, near), (q) => pinForAddress(q, near));
          const pick = choices.length ? await which(choices) : 'none';
          if (!pick) return;
          next = { ...d, address_lookup: outcome.lookup, latitude: outcome.latitude, longitude: outcome.longitude, pin_status: outcome.pin_status };
          if (pick !== 'none') next = placed(d, chosen(pick));
        }
      }
      const place = hoursPlace(next.address_lookup);
      if (place && place !== loaded.address_lookup?.place_id) next = await withGoogleHours(next, place);
      onSave(editPayload(loaded, next, ctx));
    } finally {
      setBusy(false);
    }
  };

  const zones = (now: string) => [...new Set([now, ...ctx.days.map((x) => ctx.zoneOn?.(x.date)).filter((z): z is string => !!z), ctx.defaultZone])].map((z) => ({ value: z, label: zoneLabel(z) }));
  const own = d.custom_metadata[AIRPORT_KEY];
  const usual = bufferMinutes({ transport: entry.transport });
  const airport = (v: string) => {
    const meta = { ...d.custom_metadata };
    if (v === 'usual') delete meta[AIRPORT_KEY];
    else meta[AIRPORT_KEY] = Number(v);
    set({ custom_metadata: meta });
  };
  const wait = busy || saving;
  const text = (k: 'title' | 'phone' | 'website' | 'description' | 'notes', label: string, icon: SFSymbol, more: object = {}) => (
    <View>
      <Field label={label} icon={icon} value={d[k]} onChangeText={(v) => set({ [k]: v })} {...more} />
      {errors[k] ? <Text style={form.error}>{errors[k]}</Text> : null}
    </View>
  );

  return (
    <MenuPage visible title="Edit" onClose={close} save={{ label: wait ? 'Saving…' : 'Save', run: () => void save(), disabled: wait || offline }}>
      {offline ? <Text style={form.error}>No connection. Changes can be saved once you are online.</Text> : null}
      {text('title', 'Name', 'textformat')}

      {st ? (
        <>
          <Group icon="calendar" title="YOUR STAY">
            <WhenRow mode="date" icon="arrow.down.to.line" label="Check-in" value={st.check_in_day} start={today} clear={false} onChange={(v) => setStay({ check_in_day: v })} error={errors['stay.check_in_day']} />
            <WhenRow mode="date" icon="arrow.up.to.line" label="Check-out" value={checkOutOf(st) ?? ''} start={st.check_in_day} min={addDays(st.check_in_day, 1)} clear={false} onChange={(v) => v && setD((p) => withCheckOut(p, v))} error={errors['stay.nights']} />
            <WhenRow mode="time" icon="figure.walk.arrival" label="You arrive" value={st.planned_arrival_time} start={st.check_in_time || '15:00'} onChange={(v) => setStay({ planned_arrival_time: v })} error={errors['stay.planned_arrival_time']} />
            <WhenRow mode="time" icon="figure.walk.departure" label="You leave" value={st.planned_departure_time} start={st.check_out_time || '10:00'} onChange={(v) => setStay({ planned_departure_time: v })} error={errors['stay.planned_departure_time']} />
          </Group>
          <Group icon="building.2" title="THE HOTEL'S TIMES">
            <WhenRow mode="time" label="Check-in from" value={st.check_in_time} start="15:00" onChange={(v) => setStay({ check_in_time: v })} error={errors['stay.check_in_time']} />
            <WhenRow mode="time" label="Check-out by" value={st.check_out_time} start="11:00" onChange={(v) => setStay({ check_out_time: v })} error={errors['stay.check_out_time']} />
          </Group>
        </>
      ) : tr ? (
        <>
          <Field label="From" icon="arrow.up.right" value={tr.origin} onChangeText={(v) => setLeg({ origin: v })} />
          <Field label="To" icon="arrow.down.right" value={tr.destination} onChangeText={(v) => setLeg({ destination: v })} />
          <Group icon="calendar" title="DEPARTS">
            <WhenRow mode="date" label="Date" value={tr.dep_date} start={today} onChange={(v) => (v ? setD((p) => withDeparture(p, v, ctx)) : setLeg({ dep_date: '', dep_time: '' }))} error={errors['transport.dep_date']} />
            <WhenRow mode="time" label="Time" value={tr.dep_time} start="09:00" onChange={(v) => setLeg({ dep_time: v })} error={errors['transport.dep_time']} />
            <ChoiceRow label="Time zone" value={tr.dep_zone} options={zones(tr.dep_zone)} onChange={(v) => setLeg({ dep_zone: v })} />
          </Group>
          <Group icon="calendar" title="ARRIVES">
            <WhenRow mode="date" label="Date" value={tr.arr_date} start={tr.dep_date || today} onChange={(v) => setLeg({ arr_date: v, ...(v ? {} : { arr_time: '' }), ...(v && !tr.arr_time ? { arr_zone: ctx.zoneOn?.(v) ?? tr.arr_zone } : {}) })} error={errors['transport.arr_date']} />
            <WhenRow mode="time" label="Time" value={tr.arr_time} start={tr.dep_time ? hourLater(tr.dep_time) : '10:00'} onChange={(v) => setLeg({ arr_time: v })} error={errors['transport.arr_time']} />
            <ChoiceRow label="Time zone" value={tr.arr_zone} options={zones(tr.arr_zone)} onChange={(v) => setLeg({ arr_zone: v })} />
          </Group>
          <Field label={tr.transport_mode === 'flight' ? 'Airline and flight number' : 'Company and number'} icon="number" autoCapitalize="characters" value={tr.provider_number} onChangeText={(v) => setLeg({ provider_number: v })} />
          <Field label="Seats" icon="carseat.right" autoCapitalize="characters" value={tr.seats} onChangeText={(v) => setLeg({ seats: v })} />
          {tr.transport_mode === 'flight' ? (
            <Group icon="clock" title="LEAVE BY" note="Used for the Leave by time once the airport is on the map.">
              <ChoiceRow
                label="Be at the airport"
                value={typeof own === 'number' ? String(own) : 'usual'}
                options={[{ value: 'usual', label: `${hours(usual)} (usual)` }, ...[...new Set([...AIRPORT, ...(typeof own === 'number' ? [own] : [])])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: hours(m) }))]}
                onChange={airport}
              />
            </Group>
          ) : null}
        </>
      ) : entry.breakfast_of ? null : (
        <Group icon="calendar" title="DATE AND TIME" note="Local time at the place.">
          <WhenRow mode="date" label="Date" value={d.date} start={today} onChange={(v) => setD((p) => withDate(p, v))} error={errors.date ?? errors.end_date} />
          {d.date ? <WhenRow mode="time" label="Starts" value={d.start_time} start="10:00" onChange={(v) => setD((p) => withStart(p, v))} error={errors.start_time ?? errors.zone} /> : null}
          {d.date && d.start_time ? <WhenRow mode="time" label="Ends" value={d.end_time} start={hourLater(d.start_time)} onChange={(v) => set({ end_time: v, ...(v ? {} : { end_date: '' }) })} error={errors.end_time} /> : null}
        </Group>
      )}

      <View style={{ gap: 6 }}>
        <Field
          label={tr ? (WHERE[tr.transport_mode] ?? 'Pick-up address') : 'Address'}
          icon="mappin.and.ellipse"
          value={d.address}
          autoCorrect={false}
          placeholder="Type to search"
          onChangeText={(v) => {
            setTyped(true);
            if (v.trim().length < 4) setOffers([]);
            set({ address: v });
          }}
        />
        {offers.length ? (
          <View style={styles.offers}>
            {offers.map((o, i) => (
              <Tap key={`${o.id}${i}`} accessibilityRole="button" disabled={wait} onPress={() => void take(o)} style={[styles.offer, i > 0 && styles.offerLine]}>
                <SymbolView name="mappin" size={16} tintColor={t.blue} />
                <View style={{ flex: 1 }}>
                  <Text style={form.text}>{o.main}</Text>
                  {o.sub ? <Text style={form.sub}>{o.sub}</Text> : null}
                </View>
              </Tap>
            ))}
          </View>
        ) : null}
        {told ? <Text style={form.note}>{told}</Text> : null}
        <Text style={form.note}>{typed && d.address.trim() ? 'Choose a place from the list, or save and it is looked up.' : pinned ? (d.pin_status === 'approximate' ? 'On the map, approximately.' : 'On the map.') : 'Not on the map yet.'}</Text>
        {what && !offline ? <Act icon="magnifyingglass" label={`Find "${what}"`} disabled={wait} onPress={() => void find()} /> : null}
      </View>

      {d.parent_entry_id || entry.breakfast_of ? null : (
        <View style={{ gap: 10 }}>
          <Group icon="ticket" title="BOOKING">
            <View style={{ padding: 12 }}>
              <Pick
                value={d.booking_status}
                options={[
                  { value: 'not_needed', label: 'Not needed' },
                  { value: 'to_book', label: 'To book' },
                  { value: 'booked', label: 'Booked' },
                ]}
                onPick={(v) => setD((p) => changeBooking(p, v))}
              />
            </View>
          </Group>
          {d.booking_status !== 'not_needed' || d.booking?.confirmation_number ? (
            <Field
              label="Confirmation number"
              icon="checkmark.seal"
              autoCapitalize="characters"
              autoCorrect={false}
              value={d.booking?.confirmation_number ?? ''}
              onChangeText={(v) => setD((p) => ({ ...p, booking: { ...(p.booking ?? emptyBooking('')), confirmation_number: v } }))}
            />
          ) : null}
        </View>
      )}

      {text('phone', 'Phone', 'phone', { keyboardType: 'phone-pad' })}
      {text('website', 'Website', 'safari', { keyboardType: 'url', autoCapitalize: 'none', autoCorrect: false })}
      {text('description', 'Description', 'info.circle', { multiline: true })}
      {text('notes', 'Notes', 'note.text', { multiline: true })}
      {changed ? <ActionRow icon="arrow.uturn.backward" label="Undo all changes" onPress={() => (setD(loaded), setErrors({}), settle())} /> : null}
      <Text style={form.note}>Payments, cancellation deadlines and deleting are on the website.</Text>
    </MenuPage>
  );
}

const styles = StyleSheet.create({
  when: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  clear: { width: 30, minHeight: 34, alignItems: 'center', justifyContent: 'center' },
  add: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 12 },
  addText: { color: t.blue, fontSize: 17 },
  rowError: { paddingHorizontal: 14, paddingBottom: 8 },
  offers: { backgroundColor: t.panel, borderRadius: 14, borderWidth: 1, borderColor: t.line, overflow: 'hidden' },
  offer: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8 },
  offerLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line },
});
