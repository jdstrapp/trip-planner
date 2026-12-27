// Details panel (approved design, Dec 10, 2026; layout from the change set of Dec 12, 2026, A–F, O).
// Fixed order: title with the type icon and Close; Star · Reservation · Archive; Date, Address,
// Description (always shown); the type's standard fields (shown even when blank); booking; and
// the Details section (Entry type, the AI check note with Confirm, record dates).
// Click a value to edit it right there: Enter or clicking away saves, Esc cancels. A small teal
// icon at the end of a row opens it (directions from that night's hotel, call, website, the
// booking on the provider's site). The app never books, pays, changes or cancels anything with a
// provider.
import { createContext, useContext, type ComponentRef, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { DateField } from '@/components/DateField';
import { Icon, typeIcon, type IconName } from '@/components/Icon';
import { TimeField } from '@/components/TimeField';
import { ActionMenu, AiDot, Badge, Button, Checkbox, ConfirmDialog, Field, IconButton, MenuChip, Notice, Row } from '@/components/ui';
import { timeFixed, withTimeFixed } from '@/domain/timing';
import { ZonePicker } from '@/components/ZonePicker';
import { useDeleteEntry, useEntryEvents, useMealPicks, useSaveEntry, useSetEntryArchived, useTripCalendar } from '@/data/hooks';
import { eventUrl, GCAL_NOTE_KEY, gcalNoteOf } from '@/data/gcal';
import { TRANSPORT_MODES, type Entry, type EntryPayload, type Place, type Trip } from '@/data/models';
import { stayTimeOf } from '@/domain/calendar';
import { formatDate, isIsoDate } from '@/domain/dates';
import { addBookingLabel, MEETING_AI_PATH, MEETING_KEY, RESERVATION_LABEL, STAGE_LABEL, STANDARD_TYPES, standardFields, type BookingStatus } from '@/domain/entryTypes';
import { clearAiField, fieldWords, missingOf, needsCheck, sourceGroups, withoutMissing, withoutSources } from '@/domain/review';
import { deviceTimeZone, formatTime, parseTypedTime, zoneLabel, type TimeFormat } from '@/domain/time';
import { autoZone, offsetText, placeAt, tripZoneOptions, zoneOfPlaceAt, type ZoneContext } from '@/domain/zones';
import { colors, control, dense, font, space } from '@/theme/tokens';
import {
  changeBooking,
  changeType,
  draftToPayload,
  emptyBooking,
  emptyStay,
  entryToDraft,
  newDraft,
  type DraftContext,
  type DraftErrors,
  type EntryDraft,
} from './draft';
import { AddressEditor } from './AddressEditor';
import { EntryPhotos } from './EntryPhotos';
import { JournalLines, useEntryMoments } from '@/features/journal/JournalLines';
import { directionsOrigin, directionsUrl, mapTarget, money, telUrl } from './facts';
import { findPlaces, pinForAddress, pinForPlace, type Found, type LatLng, type Suggestion } from '@/data/maps';
import { CAN_CONFIRM, chosen, confirmed, FLAG_TEXT, lookUp, noPin, type LookupOutcome } from '@/domain/addressCheck';
import { whenText } from './present';
import { checkOutOf, dateLine, nightsBetween, stageAfterDateChange, starred, toggleStar, unscheduledDraft } from './panel';
import { DAY_SHORT, groupedHours, groupText, hasHours, HOURS_AI_PATH, HOURS_KEY, parseHours, toText, visitNote, weekdayOf, weekLines, type OpeningHours } from '@/domain/hours';
import { hoursOf, hoursPlace, withGoogleHours } from './hoursFetch';
import { useMoney } from '@/features/money/money';
import { homeMoney, rateText, SOURCE_LABEL } from '@/domain/currency';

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
  /** Open these details in their own window (computer only, change H). */
  onPopOut?: () => void;
  /** A one-step change saved here, with the save that puts it back (the screen's Undo note). */
  onUndoable?: (message: string, undo: EntryPayload) => void;
};

/** Shown on every archived entry: archiving never touches a real booking. */
export const ARCHIVE_PROVIDER_NOTE = 'Any real bookings are unchanged: nothing was cancelled or changed with the provider.';

/** Text fields edited in place, one row each. */
type TextKey = 'title' | 'description' | 'address' | 'local_name' | 'local_address' | 'phone' | 'email' | 'website' | 'reserve_url' | 'notes';


export function EntryDetails({ trip, places, ctx, zones, format, entry, initialDraft, allEntries, onClose, onSaved, onOpen, onPopOut, onUndoable }: Props) {
  const loaded = useMemo(
    () => (entry ? entryToDraft(entry, ctx) : initialDraft ?? newDraft(trip.id, trip.home_time_zone)),
    // Reload when a different entry opens or the saved entry changes on the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entry?.id, entry?.updated_at, initialDraft],
  );
  const isNew = !entry;
  const [d, setD] = useState<EntryDraft>(loaded);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [editing, setEditing] = useState<string | null>(isNew && !loaded.title ? 'title' : null);
  const [snapshot, setSnapshot] = useState<EntryDraft | null>(null);
  const [customType, setCustomType] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'delete' | null>(null);
  const [nightForm, setNightForm] = useState<{ date: string; place: string } | null>(null);
  const [zoneChosen, setZoneChosen] = useState(false);

  const save = useSaveEntry();
  const moments = useEntryMoments(trip.id, entry?.id ?? null);
  const archive = useSetEntryArchived(trip.id);
  // V1.2: the entry's event in the trip's Google calendar, while sync is on.
  const calendar = useTripCalendar(trip.id);
  const calendarOn = !!calendar.data?.enabled && !!calendar.data.calendar_id;
  const events = useEntryEvents(trip.id, calendarOn);
  const googleEvent = entry && calendarOn ? events.data?.[entry.id] : undefined;
  const remove = useDeleteEntry(trip.id);
  const saveNight = useSaveEntry();

  // Reset local edits when a different entry (or a newer saved version) loads.
  const [loadedFrom, setLoadedFrom] = useState(loaded);
  if (loadedFrom !== loaded) {
    setLoadedFrom(loaded);
    setD(loaded);
    setErrors({});
    setCustomType(null);
    setZoneChosen(false);
    if (loadedFrom.id !== loaded.id) setEditing(null);
  }
  useEffect(() => {
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded.id]);

  const archived = !!entry?.archived_at;
  const gnote = gcalNoteOf(d.custom_metadata);
  const isStay = d.type === 'Stay';
  const isTransport = d.type === 'Getting around';
  const ai = d.ai_fields;
  const missing = missingOf(d.custom_metadata);
  const sources = sourceGroups(d.custom_metadata, ai);
  const money_ = useMoney();
  const fmt = (t: string) => formatTime(t, format);

  // ---- Editing ------------------------------------------------------------------------------

  /** Where an empty date starts (so the picker opens at the trip, not today): the entry's place, else the trip's first day. */
  const startDate = () => places.find((p) => p.id === d.place_id)?.first_day ?? ctx.tripStart ?? '';
  const startEdit = (k: string, from: EntryDraft = d) => {
    setSnapshot(from);
    setEditing(k);
    setFinder(null);
    // An entry without a saved time takes the local zone of its day or place.
    if (k === 'when' && from.date && followZone) setD((p) => ({ ...p, zone: autoZone(zones, p.date || null, p.place_id) }));
    const day = startDate();
    if (!day) return;
    if (k === 'when' && !from.date) setWhen('date', day);
    if (k === 'stay' && from.stay && !from.stay.check_in_day) setStay({ check_in_day: day });
    if (k === 'transport' && from.transport && !from.transport.dep_date) setLeg({ dep_date: day });
  };
  const cancel = () => {
    if (snapshot) setD(snapshot);
    setEditing(null);
    setErrors({});
  };
  /** Saves the draft (existing entries) or keeps it (new ones, saved with "Save entry"). True once saved. */
  const commit = async (next: EntryDraft = d, key?: string): Promise<boolean> => {
    if (key && editing !== key) return false; // already cancelled or saved
    // Giving the entry a date makes it Planned; removing it, Shortlisted (change B).
    // A new entry compares with how it was before this edit (one-click changes have no edit).
    next = stageAfterDateChange(isNew ? (key && snapshot ? snapshot : next) : loaded, next);
    if (isNew) {
      setD(next);
      setEditing(null);
      return false;
    }
    if (JSON.stringify(next) === JSON.stringify(loaded)) {
      setEditing(null);
      setErrors({});
      return false;
    }
    const r = draftToPayload(next, ctx, loaded);
    if (!r.ok) {
      setErrors(r.errors);
      return false;
    }
    setErrors({});
    setEditing(null);
    try {
      await save.mutateAsync(r.payload);
      return true;
    } catch {
      // shown from save.error
      return false;
    }
  };
  /** Remove from schedule (V1.2): clears the date and times in one step, with Undo. */
  const unschedule = async () => {
    const next = unscheduledDraft(d);
    if (isNew) {
      setD(next);
      setEditing(null);
      setErrors({});
      return;
    }
    const before = draftToPayload(loaded, ctx);
    if ((await commit(next, 'when')) && before.ok) onUndoable?.(`${loaded.title || 'Entry'} moved to Not scheduled`, before.payload);
  };
  /** Change and save at once (chips, checkboxes). */
  const apply = (next: EntryDraft) => {
    setD(next);
    void commit(next);
  };

  async function submitNew() {
    const r = draftToPayload(d, ctx);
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

  const set = <K extends keyof EntryDraft>(k: K, v: EntryDraft[K]) => setD((p) => ({ ...p, [k]: v }));
  // The zone follows the date or place (the local zone there) until the owner picks one
  // (zoneChosen) or a time has been saved with it: a zone saved without a time means nothing.
  const followZone = !zoneChosen && (isNew || !loaded.start_time);
  const followLegZone = !zoneChosen && (isNew || !loaded.transport?.dep_time);
  const setWhen = (k: 'date' | 'place_id', v: string | null) =>
    setD((p) => {
      const next = { ...p, [k]: v } as EntryDraft;
      return followZone ? { ...next, zone: autoZone(zones, next.date || null, next.place_id) } : next;
    });
  const setLeg = (patch: Partial<NonNullable<EntryDraft['transport']>>) =>
    setD((p) => {
      if (!p.transport) return p;
      const t = { ...p.transport, ...patch };
      if (followLegZone) {
        if (patch.dep_date !== undefined) t.dep_zone = autoZone(zones, t.dep_date || null);
        if (patch.arr_date !== undefined) t.arr_zone = autoZone(zones, t.arr_date || null);
      }
      return { ...p, transport: t };
    });
  const setStay = (patch: Partial<NonNullable<EntryDraft['stay']>>) => setD((p) => ({ ...p, stay: { ...(p.stay ?? emptyStay()), ...patch } }));
  const setBooking = (patch: Partial<NonNullable<EntryDraft['booking']>>) =>
    setD((p) => ({ ...p, booking: { ...(p.booking ?? emptyBooking(money_.home)), ...patch } }));
  const zoneOptions = (date: string | null | undefined, current: string) => tripZoneOptions(zones, { current, device: deviceTimeZone(), date });
  const zoneSuggestion = (date: string | null | undefined, placeId?: string | null) => {
    const place = placeAt(zones, date, placeId);
    const z = zoneOfPlaceAt(zones, date, placeId);
    return place && z ? { zone: z, text: `${place.name} uses ${zoneLabel(z)} time (${offsetText(z, date)}).` } : null;
  };
  const chooseZone = (fn: () => void) => {
    setZoneChosen(true);
    fn();
  };
  const err = (k: string) => errors[k];

  // ---- Row actions --------------------------------------------------------------------------

  const entryDate = isStay ? d.stay?.check_in_day || null : isTransport ? d.transport?.dep_date || null : d.date || null;
  const startText = isStay ? null : isTransport ? d.transport?.dep_time : d.start_time;
  const startParsed = startText ? parseTypedTime(startText) : null;
  const startMin = startParsed ? Number(startParsed.slice(0, 2)) * 60 + Number(startParsed.slice(3, 5)) : null;
  const origin = directionsOrigin(allEntries, { date: entryDate, startMin, placeId: d.place_id }, { id: d.id, isStay });
  const open = (url: string) => void Linking.openURL(url);
  const destination = mapTarget({
    title: d.title,
    address: d.address || null,
    address_lookup: d.address_lookup,
    local_address: d.local_address || null,
  });
  const directionsLabel = origin ? `Directions from ${origin.title}` : 'Directions';
  const directions = () => open(directionsUrl(destination, origin ? mapTarget(origin) : null));

  // ---- Pins (Phase 5) ------------------------------------------------------------------------

  /** Where suggestions and lookups should look first: this entry, its hotel, or any hotel of the trip. */
  const pinOf = (e: { latitude: number | null; longitude: number | null } | null | undefined): LatLng | null =>
    e && e.latitude != null && e.longitude != null ? { lat: e.latitude, lng: e.longitude } : null;
  const near = pinOf(d) ?? pinOf(origin) ?? pinOf(allEntries.find((e) => e.stay && e.latitude != null)) ?? null;
  /** For "more than 50 km away": a hotel in this entry's place, else the previous night's, else any hotel. */
  const hotelHere = allEntries.find((e) => e.stay && e.id !== d.id && !e.archived_at && e.place_id === d.place_id && e.latitude != null);
  const ref = pinOf(hotelHere) ?? (origin && origin.id !== d.id ? pinOf(origin) : null) ?? pinOf(allEntries.find((e) => e.stay && e.id !== d.id && e.latitude != null)) ?? null;
  const [finding, setFinding] = useState(false);
  /** Several places matched the original address: the owner chooses (or keeps it off the map). */
  const [choices, setChoices] = useState<Found[] | null>(null);
  /** Text to search for when the owner asked to find the entry on the map. */
  const [finder, setFinder] = useState<string | null>(null);
  /** The draft with a lookup's outcome: Google's address, the flag and the pin. */
  const withOutcome = (base: EntryDraft, o: LookupOutcome): EntryDraft => ({ ...base, address_lookup: o.lookup, latitude: o.latitude, longitude: o.longitude, pin_status: o.pin_status });
  /** The owner picked or confirmed the place: the address no longer needs checking (owner, Dec 15, 2026). */
  const addressChecked = (next: EntryDraft): EntryDraft => ({ ...next, ai_fields: clearAiField(next.ai_fields, 'address') });
  /** A chosen suggestion: the owner picked the place, so it is right; its text is the original. */
  const pickAddress = async (s: Suggestion, token: string) => {
    setChoices(null);
    setFinding(true);
    // Finding the place for an existing address keeps the original; otherwise the suggestion is it.
    const base = { ...d, address: finder != null && loaded.address.trim() ? loaded.address : s.text };
    try {
      const pin = await pinForPlace(s.placeId, token);
      const next = pin ? addressChecked(withOutcome(base, chosen(pin))) : withOutcome(base, noPin('not_found'));
      await commit(await withGoogleHours(next, hoursPlace(next.address_lookup)), 'address');
    } catch {
      await commit(withOutcome(base, noPin('failed')), 'address');
    } finally {
      setFinding(false);
    }
  };
  /** Looks up an original address: Google's address, the Check flag and the pin (change G). */
  const runLookup = async (base: EntryDraft, key?: string) => {
    setChoices(null);
    setFinding(true);
    try {
      const { outcome, choices: several } = await lookUp(
        base.address.trim(),
        ref,
        (q) => findPlaces(q, near),
        (q) => pinForAddress(q, near),
      );
      if (several.length) setChoices(several as Found[]);
      await commit(await withGoogleHours(withOutcome(base, outcome), hoursPlace(outcome.lookup)), key);
    } finally {
      setFinding(false);
    }
  };
  /** Enter or clicking away: a changed original is looked up straight away. */
  const commitAddress = async () => {
    const typed = d.address.trim();
    setChoices(null);
    if (typed === loaded.address.trim()) return commit(d, 'address');
    if (!typed) return commit({ ...d, address_lookup: null, latitude: null, longitude: null, pin_status: 'missing' }, 'address');
    await runLookup(d, 'address');
  };
  /** The owner chose one of several matching places: Google's address is that place's. */
  const chooseFound = async (f: Found) => {
    setChoices(null);
    const next = addressChecked(withOutcome(d, chosen(f)));
    await commit(await withGoogleHours(next, hoursPlace(next.address_lookup)));
  };
  /** "Looks right": the owner vouches for Google's address; the flag clears and the pin is exact. */
  const looksRight = async () => {
    if (!d.address_lookup) return;
    const next = addressChecked({ ...d, address_lookup: confirmed(d.address_lookup), pin_status: d.latitude != null ? ('verified' as const) : d.pin_status });
    apply(await withGoogleHours(next, hoursPlace(next.address_lookup)));
  };
  const findPin = () => {
    setChoices(null);
    startEdit('address');
    setFinder(findText());
  };
  /** What to ask Google for: the name and the address, without the name twice. */
  const findText = () => {
    const addr = (d.address || d.local_address).trim();
    const name = d.title.trim();
    return !addr ? name : !name || addr.toLowerCase().includes(name.toLowerCase()) ? addr : `${name}, ${addr}`;
  };
  /**
   * "Which one is it?": Google's matching places, kept on screen until the owner picks one or
   * says none fits. Nothing is saved until then (item 15, owner Dec 15, 2026).
   */
  const showChoices = async () => {
    setFinding(true);
    try {
      setChoices(await findPlaces(findText(), near));
    } catch {
      setChoices([]);
    } finally {
      setFinding(false);
    }
  };
  // Item 15 (owner, Dec 15, 2026): an entry whose address matched several places, or that has
  // no Google place ID, opens with Google's matches already listed ("Which one is it?"), so the
  // owner only picks one: no retyping. Once per opening; nothing is saved until a pick.
  const autoFound = useRef<string | null>(null);
  useEffect(() => {
    if (isNew || !entry || archived || autoFound.current === entry.id) return;
    const lk = d.address_lookup;
    if (!d.address.trim() || (lk && lk.flag !== 'several' && lk.place_id)) return;
    const id = entry.id;
    const t = setTimeout(() => {
      autoFound.current = id;
      void showChoices();
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id]);
  const lookup = d.address_lookup;
  const flag = lookup?.flag ?? null;
  // One address line once checked (owner, Dec 13, 2026): Google's checked address shows; the
  // address as typed opens with a click on the line (its editor). Both stay stored (change G).
  const checked = !finding && !!lookup && !flag && !!lookup.google;
  // The dot beside the address is the way to fix it (owner, Dec 15, 2026): red when Google is in
  // doubt, amber when Claude filled it in; clicking it lists Google's matches to pick from.
  const addressMark =
    isNew || finding || !d.address.trim() || !(flag || ai.address || !lookup)
      ? undefined
      : {
          color: flag ? colors.red : colors.amber,
          label: flag
            ? `Check: ${FLAG_TEXT[flag]}. Click to see Google's matches`
            : !lookup
              ? 'Not looked up with Google yet. Click to see its matches'
              : "Filled in by Claude. Click to pick it from Google's matches, which also confirms it",
          onPress: () => void (flag === 'failed' ? runLookup(d) : showChoices()),
        };

  // ---- Opening hours (change N) ---------------------------------------------------------------

  const hours = hoursOf(d.custom_metadata);
  const keepsHours = hasHours(d.type);
  const [hoursText, setHoursText] = useState('');
  const [showWeek, setShowWeek] = useState(false);
  const meals = useMealPicks();
  const setHours = (base: EntryDraft, h: OpeningHours | null): EntryDraft => {
    const meta = { ...base.custom_metadata };
    if (h) meta[HOURS_KEY] = h;
    else delete meta[HOURS_KEY];
    return { ...base, custom_metadata: meta };
  };
  const editHours = () => {
    setHoursText(hours?.periods ? toText(hours.periods) : '');
    startEdit('hours');
  };
  /** Typed hours are the owner's: Google never replaces them. Cleared text removes the hours. */
  const saveHours = () => {
    if (!hoursText.trim()) return void commit(setHours(d, null), 'hours');
    const r = parseHours(hoursText);
    if (!r.ok) return setErrors({ hours: r.error });
    void commit(setHours(d, { periods: r.periods, source: 'owner', at: new Date().toISOString() }), 'hours');
  };
  /** Replaces the owner's hours with Google's current ones (only if Google has some). */
  const takeGoogleHours = async () => {
    const next = await withGoogleHours(setHours(d, null), hoursPlace(d.address_lookup));
    if (hoursOf(next.custom_metadata)) apply(next);
  };
  const visitDay = entryDate && !isStay ? weekdayOf(entryDate) : null;
  const hoursSource = (h: OpeningHours) => (h.source === 'owner' ? 'Edited by you' : h.source === 'claude' ? 'From Claude' : `Google, ${formatDate(h.at.slice(0, 10))}`);
  const endParsed = d.end_time ? parseTypedTime(d.end_time) : null;
  /** A quiet note when a timed visit falls outside the hours (never an alert). */
  const hoursNote = !isStay && !isTransport && d.date && startParsed && !d.end_date ? visitNote(hours, d.date, startParsed, endParsed, fmt) : null;

  const children = entry ? allEntries.filter((e) => e.parent_entry_id === entry.id) : [];
  const parent = d.parent_entry_id ? allEntries.find((e) => e.id === d.parent_entry_id) : undefined;
  const breakfastStay = entry?.breakfast_of ? allEntries.find((e) => e.id === entry.breakfast_of) : undefined;

  /**
   * A text row that turns into an input when clicked. Empty values are hidden, except the
   * standard ones (`always`), which read "Add …" until filled (change O).
   */
  const textRow = (
    k: TextKey,
    icon: IconName,
    opts: {
      label: string;
      placeholder?: string;
      multiline?: boolean;
      input?: TextInputProps;
      action?: ReactNode;
      display?: ReactNode;
      always?: boolean;
      mark?: { color: string; label: string; onPress: () => void };
    },
  ) => {
    const v = d[k];
    const empty = !v.trim();
    if (empty && !opts.always && editing !== k && !errors[k]) return null;
    return (
      <FactRow
        icon={icon}
        label={opts.label}
        ai={!!ai[k]}
        editing={editing === k}
        onPress={() => startEdit(k)}
        mark={opts.mark}
        action={empty ? undefined : opts.action}
        editor={
          k === 'address' ? (
            <AddressEditor
              label={opts.label}
              value={v}
              onChangeText={(x) => set('address', x)}
              onPick={(s, token) => void pickAddress(s, token)}
              onCommit={() => void commitAddress()}
              onCancel={cancel}
              near={near}
              error={err('address')}
              inputStyle={styles.inline}
              searchFor={finder ?? undefined}
            />
          ) : (
          <InlineInput
            label={opts.label}
            value={v}
            onChangeText={(x) => set(k, x)}
            onCommit={() => void commit(d, k)}
            onCancel={cancel}
            multiline={opts.multiline}
            error={err(k)}
            placeholder={opts.placeholder ?? opts.label}
            {...opts.input}
          />
          )
        }
      >
        {empty ? <AddText label={opts.label} /> : (opts.display ?? <Text style={styles.value}>{v}</Text>)}
      </FactRow>
    );
  };

  // ---- Summary text -------------------------------------------------------------------------

  const st = d.stay;
  const checkOut = st ? checkOutOf(st) : null;
  const stTimes = st
    ? { check_in_time: st.check_in_time || null, check_out_time: st.check_out_time || null, planned_arrival_time: st.planned_arrival_time || null, planned_departure_time: st.planned_departure_time || null }
    : null;
  const arrive = stTimes ? stayTimeOf(stTimes, 'arrive') : null;
  const leave = stTimes ? stayTimeOf(stTimes, 'leave') : null;
  const hm = (m: number) => fmt(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  const line = dateLine(d, fmt);
  const dateKey = isStay ? 'stay' : isTransport ? 'transport' : 'when';

  // Standard fields of the type, shown even when blank (change O).
  const fields = standardFields(d.type);
  const meeting = typeof d.custom_metadata[MEETING_KEY] === 'string' ? (d.custom_metadata[MEETING_KEY] as string) : '';
  const [meetingText, setMeetingText] = useState('');
  const editMeeting = () => {
    setMeetingText(meeting);
    startEdit('meeting');
  };
  const saveMeeting = () => {
    const meta = { ...d.custom_metadata };
    if (meetingText.trim()) meta[MEETING_KEY] = meetingText.trim();
    else delete meta[MEETING_KEY];
    void commit({ ...d, custom_metadata: meta }, 'meeting');
  };

  const typeOptions = [
    ...STANDARD_TYPES.map((t) => ({ value: t as string, label: t })),
    ...(!(STANDARD_TYPES as readonly string[]).includes(d.type) ? [{ value: d.type, label: d.type }] : []),
  ];

  // Booking fields show for To book and Booked; for Not booked only if they hold something.
  const editPayment = (i: number, patch: Partial<EntryDraft['payments'][number]>) => set('payments', d.payments.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const editDeadline = (i: number, patch: Partial<EntryDraft['deadlines'][number]>) => set('deadlines', d.deadlines.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const b = d.booking;
  const bookingEmpty = !b || (!b.confirmation_number && !b.booked_through && !b.booked_on && !b.total && !b.book_by && !b.booking_phone && !b.terms);
  const editingBooking = !!editing && (editing === 'booking' || editing.startsWith('payment:') || editing.startsWith('deadline:'));
  const showBooking = !d.parent_entry_id && (d.booking_status !== 'not_needed' || !bookingEmpty || d.payments.length > 0 || d.deadlines.length > 0 || editingBooking);
  const startBooking = () => {
    startEdit('booking', d);
    set('booking', emptyBooking(money_.home));
  };

  // "+ Add detail": only fields that are not already showing.
  const addPayment = () => {
    startEdit(`payment:${d.payments.length}`, d);
    set('payments', [...d.payments, { label: '', amount: '', currency: b?.currency || money_.home, due_date: '', paid: false, paid_at: null, home_amount: '' }]);
  };
  const addDeadline = () => {
    startEdit(`deadline:${d.deadlines.length}`, d);
    set('deadlines', [...d.deadlines, { date: '', time: '23:59', description: 'Free cancellation until', penalty_text: '' }]);
  };
  // Payments and cancellation deadlines are offered up front only for hotels, flights and
  // multi-day tours; for anything else they wait in Add detail (owner, Dec 13, 2026).
  const moneyTerms =
    isStay ||
    (d.type === 'Getting around' && d.transport?.transport_mode === 'flight') ||
    (d.type === 'Tours and tickets' && (children.length > 0 || !!d.end_date));
  const addItems: { label: string; onPress: () => void }[] = [];
  const addText = (k: TextKey, label: string) => {
    if (!d[k].trim()) addItems.push({ label, onPress: () => startEdit(k) });
  };
  if (!fields.includes('phone')) addText('phone', 'Phone');
  if (!fields.includes('website')) addText('website', 'Website');
  addText('local_name', 'Local name (for drivers)');
  addText('local_address', 'Local address');
  addText('email', 'Email');
  addText('reserve_url', 'Booking page');
  addText('notes', 'Notes');
  if (keepsHours && !hours && !fields.includes('hours')) addItems.push({ label: 'Opening hours', onPress: editHours });
  if (!showBooking && !d.parent_entry_id) addItems.push({ label: 'Booking details', onPress: startBooking });
  if (!moneyTerms && !d.parent_entry_id) {
    addItems.push({ label: 'Payment', onPress: addPayment });
    addItems.push({ label: 'Cancellation deadline', onPress: addDeadline });
  }
  if (!d.source.trim() && !d.source_url.trim()) addItems.push({ label: 'Source', onPress: () => startEdit('source') });

  const record = entry
    ? [
        `Added${entry.created_via === 'claude' ? ' by Claude' : ''} ${formatDate(entry.created_at.slice(0, 10))}`,
        entry.updated_at.slice(0, 10) !== entry.created_at.slice(0, 10) ? `changed ${formatDate(entry.updated_at.slice(0, 10))}` : '',
        entry.checked_at ? `checked ${formatDate(entry.checked_at.slice(0, 10))}` : '',
        d.source,
      ]
        .filter(Boolean)
        .join(' · ')
    : d.source;

  return (
    <ErrorsContext.Provider value={Object.values(errors)[0]}>
    <View style={styles.panel}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* 1. Title with the type icon (a picture only; hover shows the type), and Close */}
        <View style={styles.head}>
          <View style={styles.typeIcon} accessibilityLabel={`Type: ${d.type}`} {...({ title: d.type } as object)}>
            <Icon name={typeIcon(d.type, d.transport?.transport_mode)} size={18} color={colors.mute} />
          </View>
          <View style={{ flex: 1 }}>
            {editing === 'title' ? (
              <InlineInput
                label="Name"
                value={d.title}
                onChangeText={(v) => set('title', v)}
                onCommit={() => void commit(d, 'title')}
                onCancel={isNew ? () => setEditing(null) : cancel}
                error={err('title')}
                placeholder="Name"
                big
              />
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel={`Name: ${d.title || 'not set'}. Click to edit`} onPress={() => startEdit('title')} style={hoverRow}>
                <Text accessibilityRole="header" style={[styles.title, !d.title && { color: colors.mute }]}>
                  {d.title || 'Name'}
                </Text>
                {ai.title ? <AiDot /> : null}
              </Pressable>
            )}
            {err('title') && editing !== 'title' ? <Text style={styles.saveError}>{err('title')}</Text> : null}
          </View>
          {onPopOut && entry ? <IconButton label="Open the details in their own window" icon="open" onPress={onPopOut} /> : null}
          <IconButton label="Close details" icon="close" onPress={onClose} />
        </View>

        {/* Photos of the place (change request 57) */}
        {entry ? <EntryPhotos entry={entry} /> : null}

        {/* 2. Star · Reservation · Archive */}
        <View style={styles.controls}>
          <StarButton on={starred(d)} locked={d.stage === 'done'} onPress={() => apply(toggleStar(d))} />
          {d.parent_entry_id ? (
            <Badge label={parent ? `In tour: ${parent.title}` : 'In tour'} icon="ticket" />
          ) : (
            <ReservationSwitch value={d.booking_status} onChange={(v) => apply(changeBooking(d, v))} />
          )}
          <View style={{ flex: 1 }} />
          {googleEvent ? (
            <IconButton label="Open in Google Calendar" icon="calendar" onPress={() => void Linking.openURL(eventUrl(googleEvent, calendar.data!.calendar_id!))} />
          ) : null}
          {!isNew ? (
            <IconButton
              label={archived ? 'Restore' : 'Archive'}
              icon={archived ? 'restore' : 'archive'}
              disabled={archive.isPending}
              // Owner decision (Dec 9, 2026): archive at once; the panel then says bookings are unchanged.
              onPress={() => archive.mutate({ id: entry!.id, archived: !archived })}
            />
          ) : null}
        </View>

        {archive.error ? <Notice tone="error">{archive.error.message}</Notice> : null}
        {archived ? (
          <Notice tone="info" icon="archive">
            Archived {formatDate(entry!.archived_at!.slice(0, 10), { year: true })}. {ARCHIVE_PROVIDER_NOTE}
            {children.length ? ` Its ${children.length} included ${children.length === 1 ? 'night was' : 'nights were'} archived too.` : ''} Restore it to plan with it
            again.
          </Notice>
        ) : null}
        {entry?.stay && !isStay ? <Notice tone="warn">This type has no stay dates: the check-in and nights were removed.</Notice> : null}
        {entry?.transport && !isTransport ? <Notice tone="warn">This type has no departure and arrival: those details were removed.</Notice> : null}
        {breakfastStay ? (
          <Pressable accessibilityRole="link" onPress={() => onOpen(breakfastStay.id)} style={hoverRow}>
            <Icon name="coffee" size={14} color={colors.mute} />
            <Text style={styles.mute}>
              Breakfast included at <Text style={styles.link}>{breakfastStay.title}</Text>
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.facts}>
          {/* 3. Date: start → end, times optional, no time zone shown */}
          {editing === 'stay' && st ? (
            <Editor title="Stay" onDone={() => void commit(d, 'stay')} onCancel={cancel} error={firstError(errors, 'stay.')}>
              <Row>
                <DateField label="Check-in day" value={st.check_in_day} onChange={(v) => setStay({ check_in_day: v })} error={err('stay.check_in_day')} style={styles.grow} />
                <TimeField label="Arrival" value={st.planned_arrival_time} onChange={(v) => setStay({ planned_arrival_time: v })} format={format} error={err('stay.planned_arrival_time')} style={styles.narrowTime} />
              </Row>
              <Row>
                <DateField
                  label="Check-out day"
                  value={checkOut ?? ''}
                  onChange={(v) => setStay({ nights: String(nightsBetween(st.check_in_day, v) ?? '') })}
                  error={err('stay.nights')}
                  hint={checkOut ? `${st.nights} ${st.nights === '1' ? 'night' : 'nights'}` : 'After the check-in day.'}
                  style={styles.grow}
                />
                <TimeField label="Departure" value={st.planned_departure_time} onChange={(v) => setStay({ planned_departure_time: v })} format={format} error={err('stay.planned_departure_time')} style={styles.narrowTime} />
              </Row>
              <Row>
                <Field label="Town or area" value={st.place_name} onChangeText={(v) => setStay({ place_name: v })} error={err('stay.place_name')} hint="Stays in the same town next to each other form one place." style={styles.grow} />
                <Field label="Country" value={st.country} onChangeText={(v) => setStay({ country: v })} style={styles.grow} />
              </Row>
              <Field label="Accommodation name (if different)" value={st.accommodation_name} onChangeText={(v) => setStay({ accommodation_name: v })} />
            </Editor>
          ) : editing === 'transport' && d.transport ? (
            <Editor title="Getting around" onDone={() => void commit(d, 'transport')} onCancel={cancel} error={firstError(errors, 'transport.')}>
              <MenuChip label="Transport" value={d.transport.transport_mode} options={TRANSPORT_MODES} onChange={(v) => setLeg({ transport_mode: v })} />
              <Row>
                <Field label="From" value={d.transport.origin} onChangeText={(v) => setLeg({ origin: v })} style={styles.grow} />
                <Field label="To" value={d.transport.destination} onChangeText={(v) => setLeg({ destination: v })} style={styles.grow} />
              </Row>
              <Row>
                <DateField label="Departure date" value={d.transport.dep_date} onChange={(v) => setLeg({ dep_date: v })} error={err('transport.dep_date')} style={styles.grow} />
                <TimeField label="Departs" value={d.transport.dep_time} onChange={(v) => setLeg({ dep_time: v })} format={format} error={err('transport.dep_time')} style={styles.grow} />
              </Row>
              <ZonePicker label="Departure time zone" value={d.transport.dep_zone} options={zoneOptions(d.transport.dep_date, d.transport.dep_zone)} date={d.transport.dep_date} onChange={(z) => chooseZone(() => setLeg({ dep_zone: z }))} error={err('transport.dep_zone')} />
              <Row>
                <DateField label="Arrival date" value={d.transport.arr_date} onChange={(v) => setLeg({ arr_date: v })} error={err('transport.arr_date')} style={styles.grow} />
                <TimeField label="Arrives" value={d.transport.arr_time} onChange={(v) => setLeg({ arr_time: v })} format={format} error={err('transport.arr_time')} style={styles.grow} />
              </Row>
              <ZonePicker
                label="Arrival time zone"
                value={d.transport.arr_zone}
                options={zoneOptions(d.transport.arr_date || d.transport.dep_date, d.transport.arr_zone)}
                date={d.transport.arr_date || d.transport.dep_date}
                onChange={(z) => chooseZone(() => setLeg({ arr_zone: z }))}
                error={err('transport.arr_zone')}
              />
              <Row>
                <Field label="Carrier and number" value={d.transport.provider_number} onChangeText={(v) => setLeg({ provider_number: v })} placeholder="TAP 1234" style={styles.grow} />
                <Field label="Seats" value={d.transport.seats} onChangeText={(v) => setLeg({ seats: v })} style={styles.grow} />
              </Row>
              <Field label="Route reference" value={d.transport.route_reference} onChangeText={(v) => setLeg({ route_reference: v })} />
            </Editor>
          ) : editing === 'when' ? (
            <Editor
              title="Date"
              onDone={() => void commit(d, 'when')}
              onCancel={cancel}
              error={errors.date || errors.start_time || errors.end_time || errors.zone || errors.end_date}
              extra={loaded.date ? <Button label="Remove from schedule" variant="secondary" icon="close" compact onPress={() => void unschedule()} /> : undefined}
            >
              <Row>
                <DateField label="Date" today value={d.date} onChange={(v) => setWhen('date', v)} error={err('date')} hint={d.start_time ? undefined : 'Without a time, the entry goes on this trip day.'} style={styles.grow} />
                <TimeField label="Start" quick={meals} value={d.start_time} onChange={(v) => set('start_time', v)} format={format} error={err('start_time')} style={styles.narrowTime} />
                <TimeField label="End" value={d.end_time} onChange={(v) => set('end_time', v)} format={format} error={err('end_time')} style={styles.narrowTime} />
              </Row>
              {d.start_time || d.end_time || errors.zone ? (
                <>
                  <ZonePicker
                    label="Time zone"
                    value={d.zone}
                    options={zoneOptions(d.date, d.zone)}
                    date={d.date}
                    onChange={(z) => chooseZone(() => set('zone', z))}
                    suggestion={zoneSuggestion(d.date, d.place_id)}
                    error={err('zone')}
                  />
                  <DateField label="End date (if later)" value={d.end_date} onChange={(v) => set('end_date', v)} error={err('end_date')} />
                </>
              ) : null}
              {!d.date && places.length ? (
                <MenuChip
                  label="Place"
                  icon="pin"
                  value={d.place_id ?? ''}
                  options={[{ value: '', label: 'Whole trip' }, ...places.map((p) => ({ value: p.id, label: `${p.name} (${formatDate(p.first_day)} – ${formatDate(p.last_day)})` }))]}
                  onChange={(v) => setWhen('place_id', v || null)}
                />
              ) : null}
            </Editor>
          ) : (
            <FactRow icon="calendar" label="Date" ai={!!(ai.date || ai.start_time || ai['stay.check_in_day'] || ai['transport.dep_date'])} onPress={() => startEdit(dateKey)}>
              {line ? (
                <View style={{ gap: 1 }}>
                  <Text style={styles.when}>{line}</Text>
                  {st ? (
                    <Text style={styles.mute}>
                      {[
                        st.nights ? `${st.nights} ${st.nights === '1' ? 'night' : 'nights'}` : '',
                        st.place_name || 'town not set',
                        st.planned_arrival_time ? '' : 'arrival time not set',
                        checkOut && !st.planned_departure_time ? 'departure time not set' : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  ) : null}
                </View>
              ) : (
                <AddText label="date" />
              )}
            </FactRow>
          )}
          {isStay && st && editing !== 'stay' && (arrive?.note || leave?.note) ? (
            <Text style={[styles.mute, styles.indent]}>
              {[arrive?.note ? `Arriving ${hm(arrive.min)}, ${arrive.note}.` : '', leave?.note ? `Leaving ${hm(leave.min)}, ${leave.note}.` : ''].filter(Boolean).join(' ')}
            </Text>
          ) : null}
          {hoursNote && editing !== 'when' ? (
            <View style={[styles.googleLine, styles.indent]}>
              <Icon name="clock" size={12} color={colors.mute} />
              <Text style={[styles.mute, { flex: 1 }]}>{hoursNote}</Text>
            </View>
          ) : null}
          {/* Fixed or planned time (item 20): bookings and journeys start fixed, the rest planned. */}
          {entry && (entry.start_at || entry.transport?.departure_at) && editing !== 'when' && editing !== 'leg' ? (
            <View style={[styles.indent, { flexDirection: 'row' }]}>
              {(() => {
                const fixed = timeFixed({ ...entry, custom_metadata: d.custom_metadata });
                return (
                  <Pressable
                    accessibilityRole="switch"
                    accessibilityState={{ checked: fixed }}
                    accessibilityLabel={fixed ? 'Fixed time: tap to make it flexible' : 'Flexible time: tap to make it fixed'}
                    onPress={() => apply({ ...d, custom_metadata: withTimeFixed(d.custom_metadata, !fixed), ai_fields: clearAiField(d.ai_fields, 'custom_metadata.time_fixed') })}
                    style={({ hovered }: PressState) => [styles.timeToggle, hovered && { backgroundColor: colors.hover }]}
                  >
                    <View style={[styles.switchTrack, fixed && styles.switchTrackOn]}>
                      <View style={[styles.switchKnob, fixed && styles.switchKnobOn]} />
                    </View>
                    {fixed ? <Icon name="lock" size={11} color={colors.ink} strokeWidth={2.4} /> : null}
                    <Text style={[styles.timeToggleText, fixed && { fontWeight: '700', color: colors.ink }]}>{fixed ? 'Fixed time' : 'Flexible'}</Text>
                    {ai['custom_metadata.time_fixed'] ? <AiDot /> : null}
                  </Pressable>
                );
              })()}
            </View>
          ) : null}
          {/* What the booking still needs (doc 13 §10): quiet, each item cleared by the owner. */}
          {missing.length && editing !== 'when' ? (
            <View style={[styles.missingLine, styles.indent]} accessibilityLabel={`Missing: ${missing.join(', ')}`}>
              <Text style={styles.mute}>Missing:</Text>
              {missing.map((m) => (
                <View key={m} style={styles.missingItem}>
                  <Text style={styles.mute}>{m}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Clear "${m}" from Missing`}
                    {...({ title: 'Not needed, or found: clear it' } as object)}
                    onPress={() => apply({ ...d, custom_metadata: withoutMissing(d.custom_metadata, m) })}
                    style={({ hovered }: PressState) => [styles.missingX, hovered && { backgroundColor: colors.hover }]}
                  >
                    <Icon name="close" size={11} color={colors.mute} />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}

          {/* 4. Address */}
          {textRow('address', 'pin', {
            label: 'Address',
            always: true,
            display: checked ? (
              <View style={{ gap: 2 }}>
                <View style={styles.googleLine} accessibilityLabel={`Checked with Google: ${lookup!.google}`}>
                  <Icon name="check" size={12} color={colors.green} />
                  <Text style={[styles.value, { flex: 1 }]}>{lookup!.google}</Text>
                </View>
              </View>
            ) : (
              <View style={{ gap: 2 }}>
                <Text style={styles.value}>{d.address}</Text>
                <GoogleLine lookup={lookup} finding={finding} />
              </View>
            ),
            action: <IconButton label={directionsLabel} icon="directions" tone="accent" onPress={directions} />,
            // The dot beside the address opens Google's matches (owner, Dec 15, 2026); no buttons below.
            mark: editing === 'address' ? undefined : addressMark,
          })}
          {choices && editing !== 'address' ? (
            <View accessibilityRole="list" accessibilityLabel="Which place is it?" style={styles.choices}>
              <Text style={styles.mute}>
                {choices.length ? 'Which one is it? Pick it for an exact pin.' : 'Google found no place for this address. Search by name instead.'}
              </Text>
              {choices.map((f) => (
                <Pressable
                  key={f.placeId}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${f.name}, ${f.address}`}
                  onPress={() => void chooseFound(f)}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.choice, hovered && styles.choiceOn]}
                >
                  <Icon name="pin" size={14} color={colors.mute} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.value} numberOfLines={1}>
                      {f.name || f.address}
                    </Text>
                    {f.name ? (
                      <Text style={styles.mute} numberOfLines={1}>
                        {f.address}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              ))}
              <View style={styles.lookupActions}>
                {flag && CAN_CONFIRM.includes(flag) ? <Button label="Google's address is right" icon="check" variant="link" compact onPress={() => void looksRight()} /> : null}
                <Button label="Search by name" icon="search" variant="link" compact onPress={findPin} />
                <Button label={choices.length ? 'None of these' : 'Close'} variant="link" compact onPress={() => setChoices(null)} />
              </View>
            </View>
          ) : null}

          {/* 5. Description */}
          {textRow('description', 'note', { label: 'Description', always: true, multiline: true, display: <Text style={styles.description}>{money_.text(d.description)}</Text> })}

          {/* 6. Fields of the entry type (change O) */}
          {fields.includes('route') && d.transport && editing !== 'transport' ? (
            <>
              <FactRow icon={typeIcon(d.type, d.transport.transport_mode)} label="Route" ai={!!(ai['transport.origin'] || ai['transport.destination'])} onPress={() => startEdit('transport')}>
                <Text style={styles.value}>
                  {TRANSPORT_MODES.find((m) => m.value === d.transport!.transport_mode)?.label}
                  {' · '}
                  {d.transport.origin || d.transport.destination ? `${d.transport.origin || '?'} → ${d.transport.destination || '?'}` : <Text style={styles.mute}>Add from and to</Text>}
                </Text>
              </FactRow>
              <FactRow icon="ticket" label="Carrier and number" ai={!!ai['transport.provider_number']} onPress={() => startEdit('transport')}>
                {d.transport.provider_number ? (
                  <Text style={styles.value}>
                    {d.transport.provider_number}
                    {d.transport.seats ? <Text style={styles.mute}> · seats {d.transport.seats}</Text> : null}
                  </Text>
                ) : (
                  <AddText label="carrier and number" />
                )}
              </FactRow>
            </>
          ) : null}
          {fields.includes('stay_policy') && st ? (
            editing === 'policy' ? (
              <Editor title="Hotel check-in and check-out" onDone={() => void commit(d, 'policy')} onCancel={cancel} error={err('stay.check_in_time') || err('stay.check_out_time')}>
                <Row>
                  <TimeField label="Check-in from" value={st.check_in_time} onChange={(v) => setStay({ check_in_time: v })} format={format} error={err('stay.check_in_time')} style={styles.grow} />
                  <TimeField label="Check-out by" value={st.check_out_time} onChange={(v) => setStay({ check_out_time: v })} format={format} error={err('stay.check_out_time')} style={styles.grow} />
                </Row>
              </Editor>
            ) : (
              <FactRow icon="clock" label="Check-in and check-out" ai={!!(ai['stay.check_in_time'] || ai['stay.check_out_time'])} onPress={() => startEdit('policy')}>
                {st.check_in_time || st.check_out_time ? (
                  <Text style={styles.value}>
                    {st.check_in_time ? `Check-in from ${fmt(st.check_in_time)}` : <Text style={styles.mute}>Check-in not known</Text>}
                    {' · '}
                    {st.check_out_time ? `check-out by ${fmt(st.check_out_time)}` : <Text style={styles.mute}>check-out not known</Text>}
                  </Text>
                ) : (
                  <AddText label="check-in from and check-out by" />
                )}
              </FactRow>
            )
          ) : null}
          {keepsHours && (hours || editing === 'hours' || fields.includes('hours')) ? (
            editing === 'hours' ? (
              <Editor title="Opening hours" onDone={saveHours} onCancel={cancel} error={err('hours')}>
                <Field
                  label="Hours, one line per day or days"
                  value={hoursText}
                  onChangeText={setHoursText}
                  multiline
                  hint='For example "Mon-Fri: 9:00-17:00", "Sat 10-14" and "Sun: closed". Days not listed are closed. Clear it to remove the hours.'
                />
              </Editor>
            ) : (
              <FactRow
                icon="clock"
                label="Opening hours"
                ai={!!ai[HOURS_AI_PATH]}
                onPress={editHours}
                action={hours?.periods ? <IconButton label={showWeek ? 'Hide the week' : 'Show the whole week'} icon="calendar" onPress={() => setShowWeek(!showWeek)} /> : undefined}
              >
                {!hours ? (
                  <AddText label="opening hours" />
                ) : !hours.periods ? (
                  <Text style={styles.mute}>No opening hours known · {hoursSource(hours)}</Text>
                ) : (
                  <View style={{ gap: 2 }}>
                    {/* One grouped line; the scheduled day's hours in bold (owner, Dec 13, 2026). */}
                    <Text style={styles.value}>
                      {groupedHours(hours.periods, fmt).map((g, i) => (
                        <Text key={i}>
                          {i ? <Text style={styles.mute}> · </Text> : null}
                          <Text style={visitDay !== null && g.days.includes(visitDay) ? styles.strong : undefined}>{groupText(g)}</Text>
                        </Text>
                      ))}
                    </Text>
                    {showWeek
                      ? weekLines(hours.periods, fmt).map(([day, t]) => (
                          <Text key={day} style={[styles.value, visitDay !== null && DAY_SHORT[visitDay] === day ? styles.strong : null]}>
                            <Text style={styles.mute}>{day} </Text>
                            {t}
                          </Text>
                        ))
                      : null}
                    <Text style={styles.mute}>{hoursSource(hours)}</Text>
                  </View>
                )}
              </FactRow>
            )
          ) : null}
          {hours?.google_differs && editing !== 'hours' ? (
            <View style={styles.lookupActions}>
              <Text style={[styles.mute, { color: colors.amber }]}>Google now shows different hours.</Text>
              <Button label="Use Google's hours" variant="link" compact onPress={() => void takeGoogleHours()} />
              <Button label="Keep mine" variant="link" compact onPress={() => apply(setHours(d, { ...hours, google_differs: false }))} />
            </View>
          ) : null}
          {fields.includes('meeting_point') || meeting || editing === 'meeting' ? (
            <FactRow
              icon="flag"
              label="Meeting point"
              ai={!!ai[MEETING_AI_PATH]}
              editing={editing === 'meeting'}
              onPress={editMeeting}
              editor={
                <InlineInput label="Meeting point" value={meetingText} onChangeText={setMeetingText} onCommit={saveMeeting} onCancel={cancel} placeholder="Where the tour starts" />
              }
            >
              {meeting ? <Text style={styles.value}>{meeting}</Text> : <AddText label="meeting point" />}
            </FactRow>
          ) : null}
          {textRow('phone', 'phone', { label: 'Phone', always: fields.includes('phone'), input: { inputMode: 'tel' }, action: <IconButton label="Call" icon="phone" tone="accent" onPress={() => open(telUrl(d.phone))} /> })}
          {textRow('website', 'globe', {
            label: 'Website',
            always: fields.includes('website'),
            input: { inputMode: 'url', autoCapitalize: 'none' },
            display: <Text style={[styles.value, styles.link]}>{shortUrl(d.website)}</Text>,
            action: <IconButton label="Open website" icon="open" tone="accent" onPress={() => open(d.website.trim())} />,
          })}
          {fields.includes('breakfast') && st ? (
            <View style={styles.indent}>
              <Checkbox
                label="Breakfast included"
                checked={st.breakfast_included}
                hint={st.breakfast_included ? '· on the calendar each morning' : undefined}
                onChange={(v) => apply({ ...d, stay: { ...st, breakfast_included: v } })}
              />
            </View>
          ) : null}
          {textRow('local_name', 'translate', { label: 'Local name', display: <Text style={styles.value}>{d.local_name} <Text style={styles.mute}>· for drivers</Text></Text> })}
          {textRow('local_address', 'translate', {
            label: 'Local address',
            action: !d.address.trim() ? <IconButton label={directionsLabel} icon="directions" tone="accent" onPress={directions} /> : undefined,
          })}
          {textRow('email', 'mail', { label: 'Email', input: { inputMode: 'email', autoCapitalize: 'none' }, action: <IconButton label="Write an email" icon="open" tone="accent" onPress={() => open(`mailto:${d.email.trim()}`)} /> })}
          {textRow('reserve_url', 'link', {
            label: 'Booking page',
            input: { inputMode: 'url', autoCapitalize: 'none' },
            display: <Text style={[styles.value, styles.link]}>{shortUrl(d.reserve_url)}</Text>,
            action: <IconButton label="Open the booking page on the provider's site" icon="open" tone="accent" onPress={() => open(d.reserve_url.trim())} />,
          })}
          {textRow('notes', 'note', { label: 'Notes', multiline: true, display: <Text style={styles.value}>{money_.text(d.notes)}</Text> })}
          <ActionMenu label="Add detail" items={addItems} />
        </View>

        {/* What the iPhone's journal has for this entry (V3.4), read only. */}
        {moments.length ? (
          <Section title="Journal">
            <JournalLines list={moments} format={format} />
          </Section>
        ) : null}

        {/* Booking, payments and cancellation deadlines: for To book and Booked, or when they hold something */}
        {showBooking ? (
          <Section title="Booking">
            {editing === 'booking' ? (
              <Editor onDone={() => void commit(d, 'booking')} onCancel={cancel} error={firstError(errors, 'booking.') || err('reserve_url')}>
                <Row>
                  <Field label="Confirmation number" value={b?.confirmation_number ?? ''} onChangeText={(v) => setBooking({ confirmation_number: v })} style={styles.grow} />
                  <Field label="Booked through" value={b?.booked_through ?? ''} onChangeText={(v) => setBooking({ booked_through: v })} style={styles.grow} />
                </Row>
                <Row>
                  <Field label="Total" value={b?.total ?? ''} onChangeText={(v) => setBooking({ total: v })} inputMode="decimal" error={err('booking.total')} style={styles.grow} />
                  <Field label="Currency" value={b?.currency ?? ''} onChangeText={(v) => setBooking({ currency: v })} autoCapitalize="characters" maxLength={3} error={err('booking.currency')} style={styles.narrow} />
                  <Field label="Price basis" value={b?.unit ?? ''} onChangeText={(v) => setBooking({ unit: v })} placeholder="per night" style={styles.grow} />
                </Row>
                <Row>
                  <DateField label="Booked on" today value={b?.booked_on ?? ''} onChange={(v) => setBooking({ booked_on: v })} error={err('booking.booked_on')} style={styles.grow} />
                  <DateField label="Book by" value={b?.book_by ?? ''} onChange={(v) => setBooking({ book_by: v })} error={err('booking.book_by')} style={styles.grow} />
                </Row>
                <Field label="Booking phone" value={b?.booking_phone ?? ''} onChangeText={(v) => setBooking({ booking_phone: v })} inputMode="tel" />
                <Field label="Booking page (link)" value={d.reserve_url} onChangeText={(v) => set('reserve_url', v)} autoCapitalize="none" inputMode="url" error={err('reserve_url')} hint="Booking happens on the provider's site; this app never books or pays." />
                <Field label="Terms" value={b?.terms ?? ''} onChangeText={(v) => setBooking({ terms: v })} multiline />
                {b ? <Button label="Remove booking details" variant="link" compact onPress={() => set('booking', null)} /> : null}
              </Editor>
            ) : b ? (
              <>
                {b.confirmation_number ? (
                  <FactRow label="Confirmation" onPress={() => startEdit('booking')}>
                    <Text style={[styles.value, styles.mono]}>{b.confirmation_number}</Text>
                  </FactRow>
                ) : null}
                {b.booked_through || b.booked_on ? (
                  <FactRow
                    label="Booked"
                    onPress={() => startEdit('booking')}
                    action={d.reserve_url.trim() ? <IconButton label={`Open your booking${b.booked_through ? ` on ${b.booked_through}` : ''}`} icon="open" tone="accent" onPress={() => open(d.reserve_url.trim())} /> : undefined}
                  >
                    <Text style={styles.value}>{[b.booked_through, b.booked_on && isIsoDate(b.booked_on) ? formatDate(b.booked_on) : ''].filter(Boolean).join(' · ')}</Text>
                  </FactRow>
                ) : null}
                {b.total ? (
                  <FactRow label="Price" onPress={() => startEdit('booking')}>
                    <Text style={styles.value}>
                      {money(b.total, b.currency)}
                      {money_.bracket(b.total, b.currency) ? <Text style={styles.mute}>{money_.bracket(b.total, b.currency)}</Text> : null}
                      {b.unit ? <Text style={styles.mute}> · {b.unit}</Text> : null}
                    </Text>
                  </FactRow>
                ) : null}
                {b.book_by ? (
                  <FactRow label="Book by" onPress={() => startEdit('booking')}>
                    <Text style={[styles.value, d.booking_status === 'to_book' && styles.amberStrong]}>{isIsoDate(b.book_by) ? formatDate(b.book_by, { weekday: true }) : b.book_by}</Text>
                  </FactRow>
                ) : null}
                {b.booking_phone ? (
                  <FactRow label="Phone" onPress={() => startEdit('booking')} action={<IconButton label="Call about the booking" icon="phone" tone="accent" onPress={() => open(telUrl(b.booking_phone))} />}>
                    <Text style={styles.value}>{b.booking_phone}</Text>
                  </FactRow>
                ) : null}
                {b.terms ? (
                  <FactRow label="Terms" onPress={() => startEdit('booking')}>
                    <Text style={styles.value}>{b.terms}</Text>
                  </FactRow>
                ) : null}
                {bookingEmpty ? (
                  <FactRow label="Details" onPress={() => startEdit('booking')}>
                    <Text style={styles.mute}>None yet. Click to add.</Text>
                  </FactRow>
                ) : null}
              </>
            ) : null}

            {d.payments.map((p, i) =>
              editing === `payment:${i}` ? (
                <Editor key={`p${i}`} title="Payment" onDone={() => void commit(d, `payment:${i}`)} onCancel={cancel} error={firstError(errors, `payments.${i}.`)}>
                  <Row>
                    <Field label="What" value={p.label} onChangeText={(v) => editPayment(i, { label: v })} placeholder="Balance" style={styles.grow} />
                    <Field label="Amount" value={p.amount} onChangeText={(v) => editPayment(i, { amount: v })} inputMode="decimal" error={err(`payments.${i}.amount`)} style={styles.narrow} />
                    <Field label="Currency" value={p.currency} onChangeText={(v) => editPayment(i, { currency: v })} autoCapitalize="characters" maxLength={3} error={err(`payments.${i}.currency`)} style={styles.narrow} />
                  </Row>
                  <Row>
                    <DateField label="Due" value={p.due_date} onChange={(v) => editPayment(i, { due_date: v })} error={err(`payments.${i}.due_date`)} style={styles.grow} />
                    <Checkbox label="Paid" checked={p.paid} onChange={() => editPayment(i, { paid: !p.paid, paid_at: p.paid ? null : p.paid_at })} />
                  </Row>
                  {p.paid && p.currency.trim().toUpperCase() !== money_.home ? (
                    <Row>
                      <Field
                        label={`Charged in ${money_.home} (optional)`}
                        value={p.home_amount}
                        onChangeText={(v) => editPayment(i, { home_amount: v })}
                        inputMode="decimal"
                        placeholder="From your card statement"
                        error={err(`payments.${i}.home_amount`)}
                        style={styles.grow}
                      />
                    </Row>
                  ) : null}
                  <Button label="Remove this payment" variant="link" compact onPress={() => set('payments', d.payments.filter((_, j) => j !== i))} />
                </Editor>
              ) : (
                <FactRow key={`p${i}`} label="Pay" ai={!!ai.payments} onPress={() => startEdit(`payment:${i}`)}>
                  <Text style={styles.value}>
                    <Text style={[styles.pill, p.paid ? styles.pillDone : styles.pillDue]}>
                      {p.paid ? '✓ ' : ''}
                      {money(p.amount, p.currency) || 'Amount not set'}
                      {p.due_date && isIsoDate(p.due_date) ? ` ${p.paid ? 'paid' : 'due'} ${formatDate(p.due_date)}` : p.paid ? ' paid' : ''}
                    </Text>
                    <Text style={styles.mute}>{paymentHome(p, money_)}</Text>
                    {p.label ? <Text style={styles.mute}> {p.label}</Text> : null}
                  </Text>
                </FactRow>
              ),
            )}

            {d.deadlines.map((x, i) =>
              editing === `deadline:${i}` ? (
                <Editor key={`d${i}`} title="Cancellation deadline" onDone={() => void commit(d, `deadline:${i}`)} onCancel={cancel} error={firstError(errors, `deadlines.${i}.`)}>
                  <Row>
                    <DateField label="Date" value={x.date} onChange={(v) => editDeadline(i, { date: v })} error={err(`deadlines.${i}.date`)} style={styles.grow} />
                    <TimeField label="Time" value={x.time} onChange={(v) => editDeadline(i, { time: v })} format={format} error={err(`deadlines.${i}.time`)} style={styles.grow} />
                  </Row>
                  <Field label="What happens" value={x.description} onChangeText={(v) => editDeadline(i, { description: v })} placeholder="Free cancellation until" />
                  <Field label="Penalty after" value={x.penalty_text} onChangeText={(v) => editDeadline(i, { penalty_text: v })} />
                  <Button label="Remove this deadline" variant="link" compact onPress={() => set('deadlines', d.deadlines.filter((_, j) => j !== i))} />
                </Editor>
              ) : (
                <FactRow key={`d${i}`} label="Cancel" ai={!!ai.deadlines} onPress={() => startEdit(`deadline:${i}`)}>
                  <Text style={styles.value}>
                    {x.description || 'Free cancellation until'} {isIsoDate(x.date) ? formatDate(x.date, { weekday: true }) : x.date}
                    {x.time ? `, ${fmt(x.time)}` : ''}
                    {x.penalty_text ? <Text style={styles.mute}> · then {x.penalty_text}</Text> : null}
                  </Text>
                </FactRow>
              ),
            )}

            <View style={styles.chips}>
              {!b && editing !== 'booking' ? (
                <Button label={addBookingLabel(d.type)} icon="add" variant="link" compact onPress={startBooking} />
              ) : null}
              {moneyTerms ? (
                <>
                  <Button label="Payment" icon="add" variant="link" compact onPress={addPayment} />
                  <Button label="Cancellation deadline" icon="add" variant="link" compact onPress={addDeadline} />
                </>
              ) : null}
            </View>
          </Section>
        ) : null}

        {/* Tour nights */}
        {!isNew && d.type === 'Tours and tickets' && !d.parent_entry_id ? (
          <Section title="Tour nights">
            {children.length ? (
              children.map((c) => <Button key={c.id} label={`${c.title} · ${whenText(c, format)}`} variant="link" compact onPress={() => onOpen(c.id)} />)
            ) : (
              <Text style={styles.mute}>Overnight stays included in this tour appear here, with no booking of their own.</Text>
            )}
            {nightForm ? (
              <Editor
                title="Included night"
                doneLabel="Add night"
                busy={saveNight.isPending}
                onCancel={() => setNightForm(null)}
                error={saveNight.error?.message}
                onDone={async () => {
                  if (!isIsoDate(nightForm.date) || !nightForm.place.trim()) return;
                  const r = draftToPayload(
                    newDraft(trip.id, trip.home_time_zone, {
                      title: `${d.title}: night of ${formatDate(nightForm.date)}`,
                      type: 'Stay',
                      stage: 'planned',
                      booking_status: 'not_needed',
                      parent_entry_id: entry!.id,
                      stay: { ...emptyStay(), place_name: nightForm.place, check_in_day: nightForm.date },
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
              >
                <Row>
                  <DateField label="Night of" value={nightForm.date} onChange={(v) => setNightForm({ ...nightForm, date: v })} style={styles.grow} />
                  <Field label="Town or area" value={nightForm.place} onChangeText={(v) => setNightForm({ ...nightForm, place: v })} style={styles.grow} />
                </Row>
              </Editor>
            ) : (
              <Button label="Included night" icon="add" variant="link" compact onPress={() => setNightForm({ date: '', place: '' })} />
            )}
          </Section>
        ) : null}

        {/* 7. Details: Entry type, the AI check note, record dates */}
        <Section title="Details">
          <View style={styles.fact}>
            <Text style={[styles.rowLabel, { width: 92 }]}>Entry type</Text>
            <View style={{ flex: 1, justifyContent: 'center' }}>
              <MenuChip
                label="Entry type"
                value={d.type}
                options={typeOptions}
                aiFilled={!!ai.type}
                plain
                onChange={(v) => apply(changeType(d, v, trip.home_time_zone))}
                extra={{ label: 'Custom type…', onPress: () => setCustomType('') }}
              />
            </View>
          </View>
          {customType !== null ? (
            <Row>
              <Field label="Custom type" value={customType} onChangeText={setCustomType} autoFocus style={{ flex: 1 }} bare placeholder="Custom type" />
              <Button
                label="Use"
                compact
                variant="secondary"
                onPress={() => {
                  if (customType.trim()) apply(changeType(d, customType.trim(), trip.home_time_zone));
                  setCustomType(null);
                }}
              />
            </Row>
          ) : null}
          {d.stage === 'done' ? (
            <View style={styles.fact}>
              <Text style={[styles.rowLabel, { width: 92 }]}>Stage</Text>
              <Text style={[styles.value, { paddingTop: dense ? 6 : 12 }]}>{STAGE_LABEL.done}</Text>
            </View>
          ) : null}
          {needsCheck(ai) || gnote ? (
            <View style={styles.aiNote}>
              <Text style={[styles.value, { flex: 1 }]}>
                <Text style={{ color: colors.amber }}>● </Text>
                {gnote
                  ? `Google Calendar, ${formatDate(gnote.at.slice(0, 10))}: ${gnote.text}${needsCheck(ai) ? ' Values with an amber dot came from there or from Claude.' : ''} Check, then confirm.`
                  : 'Values with an amber dot were filled in by Claude. Check them, then confirm.'}
                {sources.map((g) => (
                  <Text key={g.source} style={styles.mute}>
                    {'\n'}
                    {g.paths.map(fieldWords).join(', ')}: {g.source}
                  </Text>
                ))}
              </Text>
              <Button
                label="Confirm"
                icon="check"
                variant="secondary"
                compact
                onPress={() => {
                  const meta = withoutSources(d.custom_metadata);
                  delete meta[GCAL_NOTE_KEY];
                  apply({ ...d, ai_fields: {}, custom_metadata: meta, checked_at: new Date().toISOString() });
                }}
                accessibilityHint="Clears all the amber dots of this entry"
              />
            </View>
          ) : null}
          {editing === 'source' ? (
            <Editor title="Source" onDone={() => void commit(d, 'source')} onCancel={cancel} error={err('source_url')}>
              <Field label="Source" value={d.source} onChangeText={(v) => set('source', v)} placeholder="Where this came from" />
              <Field label="Source link" value={d.source_url} onChangeText={(v) => set('source_url', v)} autoCapitalize="none" inputMode="url" error={err('source_url')} />
            </Editor>
          ) : record || d.source_url ? (
            <View style={styles.sourceRow}>
              <Pressable accessibilityRole="button" accessibilityLabel="Record and source. Click to edit the source" onPress={() => startEdit('source')} style={hoverRow}>
                <Text style={styles.mute}>{record}</Text>
              </Pressable>
              {d.source_url ? (
                <Pressable accessibilityRole="link" onPress={() => open(d.source_url.trim())} style={hoverRow}>
                  <Icon name="open" size={13} color={colors.accent} />
                  <Text style={[styles.mute, styles.link]}>{shortUrl(d.source_url)}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {ratesUsed(d, money_) ? <Text style={[styles.mute, styles.ratesLine]}>{ratesUsed(d, money_)}</Text> : null}
        </Section>

        {archived ? <Button label="Delete permanently" variant="link" compact onPress={() => setConfirm('delete')} /> : null}
        {!isNew && save.error ? <Notice tone="error">{save.error.message}</Notice> : null}
        {!isNew && save.isPending ? <Text style={styles.mute}>Saving…</Text> : null}
      </ScrollView>

      {/* New entries: one Save. Existing entries save as each value is edited. */}
      {isNew ? (
        <View style={styles.saveBar}>
          <View style={{ flex: 1 }}>
            {Object.keys(errors).length ? <Text style={styles.saveError}>{Object.values(errors)[0]}</Text> : null}
            {save.error ? <Text style={styles.saveError}>{save.error.message}</Text> : null}
          </View>
          <Button label="Cancel" variant="secondary" compact onPress={onClose} />
          <Button label="Save entry" compact onPress={submitNew} busy={save.isPending} />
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
    </ErrorsContext.Provider>
  );
}

// ---- Parts ------------------------------------------------------------------------------------

type PressState = { pressed: boolean; hovered?: boolean };
const hoverRow = ({ hovered, pressed }: PressState) => [styles.titleRow, hovered && { backgroundColor: colors.hover }, pressed && { backgroundColor: colors.sel }];

/** One fact: icon (or a short label), the value, and an optional action icon at the end. */
/**
 * Google's address under the original (change G): grey with a tick when it looks right; amber,
 * with the reason, when it needs checking. Not editable: the original is what the owner edits.
 */
/**
 * A payment's home-currency amount: what the card charged when known, else converted (paid: at
 * the payment date's rate, due: today's). " (CA$312, charged)" or " (CA$356)".
 */
function paymentHome(p: { amount: string; currency: string; paid: boolean; paid_at: string | null; home_amount: string }, m: ReturnType<typeof useMoney>): string {
  const cur = p.currency.trim().toUpperCase();
  if (!cur || cur === m.home) return '';
  if (p.paid && p.home_amount.trim() && Number.isFinite(Number(p.home_amount))) return ` (${homeMoney(Number(p.home_amount), m.home)}, charged)`;
  return m.bracket(p.amount, cur, p.paid ? p.paid_at?.slice(0, 10) : null);
}

/**
 * The rates behind the home-currency amounts, for the bottom of the panel (owner, Dec 14, 2026:
 * not beside the prices). "Rates used: 1 EUR = CA$1.55 (Bank of Canada, Dec 11, 2026)".
 * Prices and due payments use today's rate; a paid payment its paid date's, unless the card's
 * charge was entered.
 */
function ratesUsed(d: { booking: { total: string; currency: string } | null; payments: { amount: string; currency: string; paid: boolean; paid_at: string | null; home_amount: string }[] }, m: ReturnType<typeof useMoney>): string {
  const asks: { currency: string; date: string | null }[] = [];
  if (d.booking?.total.trim() && d.booking.currency) asks.push({ currency: d.booking.currency.toUpperCase(), date: null });
  for (const p of d.payments) {
    if (!p.amount.trim() || !p.currency.trim() || (p.paid && p.home_amount.trim())) continue;
    asks.push({ currency: p.currency.trim().toUpperCase(), date: p.paid ? p.paid_at?.slice(0, 10) ?? null : null });
  }
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const a of asks) {
    const r = rateText(m.book, a.currency, m.home, a.date);
    if (!r) continue;
    const line = `${r.text} (${SOURCE_LABEL[r.used.source]}, ${formatDate(r.used.date)})`;
    if (!seen.has(line)) {
      seen.add(line);
      parts.push(line);
    }
  }
  return parts.length ? `Rates used: ${parts.join('; ')}` : '';
}

function GoogleLine({ lookup, finding }: { lookup: Entry['address_lookup']; finding: boolean }) {
  if (finding) return <Text style={styles.mute}>Looking it up with Google…</Text>;
  if (!lookup) return <Text style={styles.mute}>Not looked up with Google yet</Text>;
  if (!lookup.flag)
    return (
      <View style={styles.googleLine}>
        <Icon name="check" size={12} color={colors.green} />
        <Text style={[styles.mute, { flex: 1 }]}>Google: {lookup.google}</Text>
      </View>
    );
  return (
    <View style={styles.googleLine} accessibilityLabel={`Check: ${FLAG_TEXT[lookup.flag]}`}>
      <Icon name="alert" size={12} color={colors.amber} />
      <Text style={[styles.mute, { flex: 1, color: colors.amber }]}>
        {lookup.google ? `Google: ${lookup.google} · ` : ''}Check: {FLAG_TEXT[lookup.flag]}
      </Text>
    </View>
  );
}

/** An empty standard field: "Add date", "Add phone" (change F, O). */
function AddText({ label }: { label: string }) {
  return <Text style={styles.addText}>Add {label.charAt(0).toLowerCase() + label.slice(1)}</Text>;
}

/**
 * The star (change B): off for Idea, on for Shortlisted, Planned and Done. Done is set in the
 * travel app, so the star cannot be clicked then.
 */
function StarButton({ on, locked, onPress }: { on: boolean; locked: boolean; onPress: () => void }) {
  const label = locked ? 'Done' : on ? 'Starred. Click to make it an idea again' : 'Not starred. Click to shortlist';
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled: locked }}
      accessibilityLabel={label}
      disabled={locked}
      onPress={onPress}
      {...({ title: label } as object)}
      style={({ hovered, pressed }: PressState) => [styles.star, hovered && !locked && { backgroundColor: colors.sel }, pressed && !locked && { backgroundColor: colors.press }]}
    >
      <Icon name="star" size={20} color={on ? STAR : colors.mute} fill={on ? STAR : 'none'} />
    </Pressable>
  );
}

const RESERVATION_ORDER: BookingStatus[] = ['not_needed', 'to_book', 'booked'];
const RESERVATION_ICON: Record<BookingStatus, IconName> = { not_needed: 'dot', to_book: 'alert', booked: 'check' };
const RESERVATION_TINT: Record<BookingStatus, string> = { not_needed: colors.mute, to_book: colors.amber, booked: colors.accent };

/**
 * Reservation (change C): a small segmented control with three icons, Not booked / To book /
 * Booked (each named on hover). Only the current status is written, small, underneath.
 */
function ReservationSwitch({ value, onChange }: { value: BookingStatus; onChange: (v: BookingStatus) => void }) {
  return (
    <View style={styles.reservation}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Reservation" style={styles.segments}>
        {RESERVATION_ORDER.map((s, j) => {
          const on = s === value;
          return (
            <Pressable
              key={s}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={RESERVATION_LABEL[s]}
              onPress={() => !on && onChange(s)}
              {...({ title: RESERVATION_LABEL[s] } as object)}
              style={({ hovered }: PressState) => [
                styles.segment,
                j > 0 && styles.segmentLine,
                hovered && !on && { backgroundColor: colors.hover },
                on && { backgroundColor: RESERVATION_TINT[s] },
              ]}
            >
              <Icon name={RESERVATION_ICON[s]} size={13} color={on ? '#ffffff' : colors.mute} strokeWidth={2.2} />
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.reservationLabel, { color: RESERVATION_TINT[value] }]}>{RESERVATION_LABEL[value]}</Text>
    </View>
  );
}

function FactRow({
  icon,
  label,
  children,
  onPress,
  action,
  ai,
  editing,
  editor,
  mark,
}: {
  icon?: IconName;
  label?: string;
  children: ReactNode;
  onPress: () => void;
  action?: ReactNode;
  ai?: boolean;
  editing?: boolean;
  editor?: ReactNode;
  /** A dot that does something when clicked (the address: open Google's matches). Replaces the AI dot. */
  mark?: { color: string; label: string; onPress: () => void };
}) {
  const lead = icon ? (
    <View style={styles.lead}>
      <Icon name={icon} size={16} color={colors.mute} />
    </View>
  ) : (
    <Text style={styles.rowLabel}>{label}</Text>
  );
  if (editing) {
    return (
      <View style={[styles.fact, styles.factEditing]}>
        {lead}
        {editor}
      </View>
    );
  }
  return (
    <View style={styles.fact}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label ?? ''}. Click to edit`}
        onPress={onPress}
        style={({ hovered, pressed }: PressState) => [styles.factMain, hovered && { backgroundColor: colors.hover }, pressed && { backgroundColor: colors.sel }]}
      >
        {lead}
        <View style={styles.factValue}>{children}</View>
        {ai && !mark ? <View style={styles.aiSlot}><AiDot /></View> : null}
      </Pressable>
      {mark ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={mark.label}
          {...({ title: mark.label } as object)}
          onPress={mark.onPress}
          style={({ hovered }: PressState) => [styles.markBtn, hovered && { backgroundColor: colors.hover }]}
        >
          <View style={[styles.markDot, { backgroundColor: mark.color }]} />
        </Pressable>
      ) : null}
      {action}
    </View>
  );
}

/** In-place text input: Enter (or clicking away) saves, Esc cancels; Shift+Enter starts a new line in notes. */
function InlineInput({
  label,
  value,
  onChangeText,
  onCommit,
  onCancel,
  multiline,
  error,
  placeholder,
  big,
  ...input
}: TextInputProps & { label: string; value: string; onChangeText: (v: string) => void; onCommit: () => void; onCancel: () => void; error?: string; big?: boolean }) {
  // Enter or Esc ends the edit; the blur that follows must not save a second time.
  const ended = useRef(false);
  const end = (fn: () => void) => {
    if (ended.current) return;
    ended.current = true;
    fn();
  };
  return (
    <View style={styles.inlineWrap}>
      <TextInput
        autoFocus
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
        multiline={multiline}
        onFocus={() => {
          ended.current = false;
        }}
        onSubmitEditing={multiline ? undefined : () => end(onCommit)}
        onBlur={() => end(onCommit)}
        onKeyPress={(e) => {
          const ev = e.nativeEvent as { key: string; shiftKey?: boolean };
          if (ev.key === 'Escape') {
            // Handled here: cancel this edit only, keep the panel open.
            (e as unknown as { preventDefault?: () => void }).preventDefault?.();
            end(onCancel);
          }
          else if (multiline && ev.key === 'Enter' && !ev.shiftKey) {
            (e as unknown as { preventDefault?: () => void }).preventDefault?.();
            end(onCommit);
          }
        }}
        style={[styles.inline, big && styles.inlineBig, multiline && styles.inlineMulti, !!error && { borderColor: colors.red }]}
        {...input}
      />
      {error ? <Text style={styles.saveError}>{error}</Text> : <Text style={styles.tip}>Enter saves · Esc cancels{multiline ? ' · Shift+Enter for a new line' : ''}</Text>}
    </View>
  );
}

/** The first error of the whole draft, shown by an editor when its own fields have none. */
const ErrorsContext = createContext<string | undefined>(undefined);

/**
 * A group of fields edited together. Like a single field: Enter in a text box or clicking
 * anywhere outside the group saves; Esc cancels. Done and Cancel do the same.
 * Clicks inside pop-ups (time, zone and menu pickers) do not count as clicking away.
 */
function Editor({
  title,
  children,
  onDone,
  onCancel,
  error,
  doneLabel = 'Done',
  busy,
  extra,
}: {
  title?: string;
  children: ReactNode;
  onDone: () => void;
  onCancel: () => void;
  error?: string;
  doneLabel?: string;
  busy?: boolean;
  /** A further action at the start of the footer (e.g. Remove from schedule). */
  extra?: ReactNode;
}) {
  const anyError = useContext(ErrorsContext);
  const shown = error || anyError;
  const box = useRef<ComponentRef<typeof View>>(null);
  const handlers = useRef({ onDone, onCancel });
  useEffect(() => {
    handlers.current = { onDone, onCancel };
  });
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = box.current as unknown as HTMLElement | null;
    if (!node) return;
    const inPopup = (el: Element) => !!el.closest('[aria-modal="true"]');
    const down = (ev: PointerEvent) => {
      const el = ev.target as Element | null;
      if (!el || node.contains(el) || inPopup(el)) return;
      handlers.current.onDone();
    };
    const key = (ev: KeyboardEvent) => {
      const el = ev.target as Element | null;
      if (!el || !node.contains(el)) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        handlers.current.onCancel();
      } else if (ev.key === 'Enter' && !ev.shiftKey && el.tagName === 'INPUT') {
        ev.preventDefault();
        // Let the field tidy its text (e.g. "3pm" to "15:00") before saving.
        (el as HTMLElement).blur();
        setTimeout(() => handlers.current.onDone(), 0);
      }
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key, true);
    };
  }, []);
  return (
    <View ref={box} style={styles.editor}>
      {title ? <Text style={styles.editorTitle}>{title}</Text> : null}
      {children}
      {shown ? <Text style={styles.saveError}>{shown}</Text> : null}
      <View style={styles.editorFoot}>
        {extra ? <View style={styles.editorExtra}>{extra}</View> : null}
        <Button label="Cancel" variant="secondary" compact onPress={onCancel} />
        <Button label={doneLabel} variant="secondary" icon="check" compact onPress={onDone} busy={busy} />
      </View>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const firstError = (errors: DraftErrors, prefix: string) => Object.entries(errors).find(([k]) => k.startsWith(prefix))?.[1];
const shortUrl = (u: string) => u.trim().replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

const ROW = dense ? 30 : control;
/** The star when on (teal, as in the mockup; owner, Dec 13, 2026). */
const STAR = colors.accent;

const styles = StyleSheet.create({
  ratesLine: { marginTop: 6 },
  panel: { flex: 1, backgroundColor: colors.card },
  body: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: space.xl, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  typeIcon: { height: 28, justifyContent: 'center', paddingLeft: 2 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 0 },
  star: { width: 32, height: 32, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  reservation: { alignItems: 'center', gap: 2 },
  segments: { flexDirection: 'row', borderWidth: 1, borderColor: colors.line, borderRadius: 6, overflow: 'hidden' },
  segment: { width: 28, height: 22, alignItems: 'center', justifyContent: 'center' },
  segmentLine: { borderLeftWidth: 1, borderLeftColor: colors.line },
  reservationLabel: { fontFamily: font.family, fontSize: 11, lineHeight: 13 },
  addText: { fontFamily: font.family, fontSize: 14, lineHeight: 19, color: colors.mute },
  indent: { paddingLeft: 28 },
  missingLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2 },
  // The small Fixed time / Flexible switch under the date (item 20).
  timeToggle: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: control, paddingHorizontal: 6, marginLeft: -6, borderRadius: 6 },
  timeToggleText: { fontFamily: font.family, fontSize: 12.5, color: colors.mute },
  switchTrack: { width: 24, height: 14, borderRadius: 7, backgroundColor: colors.line, padding: 2, justifyContent: 'center' },
  switchTrackOn: { backgroundColor: colors.accent },
  switchKnob: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#ffffff' },
  switchKnobOn: { alignSelf: 'flex-end' },
  missingItem: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  missingX: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  markBtn: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  markDot: { width: 10, height: 10, borderRadius: 5 },
  aiNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.sm,
    marginVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.amberLine,
    backgroundColor: colors.amberBg,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 6, paddingHorizontal: 4, paddingVertical: 2, alignSelf: 'flex-start' },
  title: { fontFamily: font.family, fontSize: 18, lineHeight: 24, fontWeight: '700', color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  description: { fontFamily: font.family, fontSize: 14.5, lineHeight: 21, color: colors.ink },
  when: { fontFamily: font.family, fontSize: 14.5, fontWeight: '700', color: colors.ink },
  amberStrong: { color: colors.amber, fontWeight: '600' },
  mute: { fontFamily: font.family, fontSize: 12.5, color: colors.mute },
  strong: { fontWeight: '700' },
  choices: { borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: space.sm, gap: 2 },
  googleLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  lookupActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingLeft: 28 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.xs, paddingVertical: 4, borderRadius: 6 },
  choiceOn: { backgroundColor: colors.accentTint },
  link: { color: colors.accent },
  facts: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 4, marginTop: 2 },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: 2, minHeight: ROW },
  factEditing: { gap: 8, paddingHorizontal: 4 },
  factMain: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 8, minHeight: ROW, paddingHorizontal: 4, borderRadius: 6 },
  lead: { width: 16, height: ROW, justifyContent: 'center' },
  rowLabel: { width: 84, paddingTop: dense ? 7 : 13, fontFamily: font.family, fontSize: 12, color: colors.mute },
  factValue: { flex: 1, minWidth: 0, paddingVertical: dense ? 6 : 12 },
  aiSlot: { height: ROW, justifyContent: 'center' },
  value: { fontFamily: font.family, fontSize: 14, lineHeight: 19, color: colors.ink },
  mono: { fontFamily: font.mono, fontSize: 13.5, letterSpacing: 0.3 },
  pill: { paddingHorizontal: 6, borderRadius: 4 },
  pillDue: { backgroundColor: colors.amberBg, color: colors.amber },
  pillDone: { backgroundColor: colors.greenBg, color: colors.green },
  inlineWrap: { flex: 1, gap: 2, paddingVertical: 2 },
  inline: {
    minHeight: dense ? 28 : control,
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: 6,
    paddingHorizontal: 6,
    fontFamily: font.family,
    fontSize: 14,
    color: colors.ink,
    backgroundColor: colors.card,
  },
  inlineBig: { fontSize: 17, fontWeight: '700' },
  inlineMulti: { minHeight: 56, paddingVertical: 4, textAlignVertical: 'top' },
  tip: { fontFamily: font.family, fontSize: 11, color: colors.mute },
  editor: { gap: space.sm, padding: space.sm, borderRadius: 8, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.card, marginVertical: 2 },
  editorTitle: { fontFamily: font.family, fontSize: 11, fontWeight: '700', color: colors.mute, textTransform: 'uppercase', letterSpacing: 0.5 },
  editorFoot: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 6 },
  editorExtra: { marginRight: 'auto' },
  section: { marginTop: 6 },
  sectionTitle: { fontFamily: font.family, fontSize: 11, fontWeight: '700', color: colors.mute, textTransform: 'uppercase', letterSpacing: 0.5, marginHorizontal: 4, marginBottom: 2 },
  sourceRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  grow: { flexGrow: 1, flexBasis: 140 },
  narrow: { flexBasis: 80, flexGrow: 0 },
  narrowTime: { flexBasis: 110, flexGrow: 1 },
  saveBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.card,
  },
  saveError: { fontFamily: font.family, fontSize: 12, color: colors.red },
});
