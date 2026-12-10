import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { DateField } from '@/components/DateField';
import {
  Button,
  ConfirmDialog,
  Dialog,
  Field,
  MenuChip,
  Notice,
  Row,
  Segmented,
  ToggleChip,
  text,
} from '@/components/ui';
import { useSaveTrip, useSetTripArchived } from '@/data/hooks';
import type { Trip, TripPayload } from '@/data/models';
import { isIsoDate } from '@/domain/dates';
import { deviceTimeZone, isValidTimeZone, zoneLabel } from '@/domain/time';
import { SEASONS, validateTripForm, type Season } from '@/domain/trips';
import { offsetText } from '@/domain/zones';
import { space } from '@/theme/tokens';
import { ZonePicker } from '@/components/ZonePicker';

/** This device's zone first, then the current choice; Other time zone… searches the rest. */
function homeZoneOptions(current: string) {
  const device = deviceTimeZone();
  const label = (z: string) => `${zoneLabel(z)} (${offsetText(z)})`;
  const out = [{ value: device, label: `This device · ${label(device)}` }];
  if (current && current !== device && isValidTimeZone(current)) out.push({ value: current, label: label(current) });
  return out;
}

const INTERESTS = ['Food', 'Culture', 'Fashion', 'Crafts', 'Music', 'Nature', 'Cycling', 'Nightlife'];

type Mode = 'exact' | 'month' | 'season' | 'none';

type Form = {
  name: string;
  mode: Mode;
  start: string;
  end: string;
  month: string;
  season: Season;
  year: string;
  interests: string[];
  home_time_zone: string;
  home_currency: string;
};

function toForm(t: Trip | null): Form {
  const a = t?.approximate_timing;
  return {
    name: t?.name ?? '',
    mode: t?.exact_start_date ? 'exact' : a?.mode ?? (t ? 'none' : 'exact'),
    start: t?.exact_start_date ?? '',
    end: t?.exact_end_date ?? '',
    month: a?.mode === 'month' ? a.month : '',
    season: a?.mode === 'season' ? a.season : 'Spring',
    year: a?.mode === 'season' ? String(a.year) : '',
    interests: t?.interests ?? [],
    home_time_zone: t?.home_time_zone ?? deviceTimeZone(),
    home_currency: t?.home_currency ?? 'CAD',
  };
}

export function TripEditor({
  trip,
  visible,
  onClose,
  onSaved,
}: {
  trip: Trip | null;
  visible: boolean;
  onClose: () => void;
  onSaved?: (id: string, created: boolean) => void;
}) {
  const [f, setF] = useState<Form>(() => toForm(trip));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmArchive, setConfirmArchive] = useState(false);
  const save = useSaveTrip();
  const archive = useSetTripArchived();

  // Reset the form each time the editor opens (adjusting state during render, not in an effect).
  const openKey = visible ? (trip?.id ?? 'new') : null;
  const [lastOpenKey, setLastOpenKey] = useState<string | null>(null);
  if (lastOpenKey !== openKey) {
    setLastOpenKey(openKey);
    if (visible) {
      setF(toForm(trip));
      setErrors({});
    }
  }
  useEffect(() => {
    if (visible) {
      save.reset();
      archive.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, trip?.id]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));

  async function submit() {
    const e = validateTripForm(
      { ...f, home_currency: f.home_currency.trim().toUpperCase(), home_time_zone: f.home_time_zone.trim() },
      isIsoDate,
      isValidTimeZone,
    );
    setErrors(e);
    if (Object.keys(e).length) return;
    const payload: TripPayload = {
      ...(trip ? { id: trip.id } : {}),
      name: f.name.trim(),
      exact_start_date: f.mode === 'exact' ? f.start : null,
      exact_end_date: f.mode === 'exact' ? f.end : null,
      approximate_timing:
        f.mode === 'month'
          ? { mode: 'month', month: f.month }
          : f.mode === 'season'
            ? { mode: 'season', season: f.season, year: Number(f.year) }
            : null,
      interests: f.interests,
      home_time_zone: f.home_time_zone.trim(),
      home_currency: f.home_currency.trim().toUpperCase(),
      default_time_format: trip?.default_time_format ?? '24h',
    };
    try {
      const id = await save.mutateAsync(payload);
      onSaved?.(id, !trip);
      onClose();
    } catch {
      // Error shown below from save.error.
    }
  }

  const shrinking =
    trip?.exact_start_date &&
    f.mode === 'exact' &&
    (f.start > trip.exact_start_date || (trip.exact_end_date && f.end < trip.exact_end_date));

  return (
    <>
      <Dialog
        visible={visible && !confirmArchive}
        title={trip ? 'Edit trip' : 'New trip'}
        onClose={onClose}
        footer={
          <>
            {trip ? (
              <View style={{ flex: 1, alignItems: 'flex-start' }}>
                <Button
                  label={trip.archived_at ? 'Restore trip' : 'Archive trip'}
                  variant="link"
                  onPress={() =>
                    trip.archived_at
                      ? archive.mutate({ id: trip.id, archived: false }, { onSuccess: onClose })
                      : setConfirmArchive(true)
                  }
                  busy={archive.isPending}
                />
              </View>
            ) : null}
            <Button label="Cancel" variant="secondary" onPress={onClose} />
            <Button label="Save trip" onPress={submit} busy={save.isPending} />
          </>
        }
      >
        {save.error ? <Notice tone="error">{save.error.message}</Notice> : null}
        {archive.error ? <Notice tone="error">{archive.error.message}</Notice> : null}
        <Field label="Name" value={f.name} onChangeText={(v) => set('name', v)} error={errors.name} autoFocus={!trip} />

        <View style={{ gap: space.sm }}>
          <Text style={styles.label}>Timing</Text>
          <Segmented<Mode>
            label="Timing"
            value={f.mode}
            onChange={(v) => set('mode', v)}
            options={[
              { value: 'exact', label: 'Exact dates' },
              { value: 'month', label: 'Month' },
              { value: 'season', label: 'Season' },
              { value: 'none', label: 'Not yet' },
            ]}
          />
        </View>
        {f.mode === 'exact' ? (
          <Row>
            <DateField label="Start" value={f.start} onChange={(v) => set('start', v)} error={errors.start} style={styles.half} />
            <DateField label="End" value={f.end} onChange={(v) => set('end', v)} error={errors.end} style={styles.half} />
          </Row>
        ) : null}
        {f.mode === 'month' ? (
          <Field label="Month" value={f.month} onChangeText={(v) => set('month', v)} placeholder="YYYY-MM" error={errors.month} />
        ) : null}
        {f.mode === 'season' ? (
          <Row>
            <View style={{ gap: space.xs }}>
              <Text style={styles.label}>Season</Text>
              <MenuChip<Season>
                label="Season"
                value={f.season}
                onChange={(v) => set('season', v)}
                options={SEASONS.map((s) => ({ value: s, label: s }))}
              />
            </View>
            <Field label="Year" value={f.year} onChangeText={(v) => set('year', v)} inputMode="numeric" error={errors.year} style={styles.half} />
          </Row>
        ) : null}
        {shrinking ? (
          <Notice tone="warn">
            The new dates are shorter. Entries on removed days keep their details but lose their day.
          </Notice>
        ) : null}

        <View style={{ gap: space.sm }}>
          <Text style={styles.label}>Interests</Text>
          <Row>
            {INTERESTS.map((i) => (
              <ToggleChip
                key={i}
                label={i}
                on={f.interests.includes(i)}
                onPress={() =>
                  set('interests', f.interests.includes(i) ? f.interests.filter((x) => x !== i) : [...f.interests, i])
                }
              />
            ))}
          </Row>
        </View>

        <Row>
          <ZonePicker
            label="Home time zone"
            value={f.home_time_zone}
            options={homeZoneOptions(f.home_time_zone)}
            onChange={(z) => set('home_time_zone', z)}
            error={errors.home_time_zone}
            hint="Used for deadlines, and for new times when the place's zone isn't known."
            style={styles.half}
          />
          <Field
            label="Home currency"
            value={f.home_currency}
            onChangeText={(v) => set('home_currency', v)}
            error={errors.home_currency}
            autoCapitalize="characters"
            maxLength={3}
            style={styles.half}
          />
        </Row>
        <Text style={text.mute}>
          Places come from the stays you add, so they are not set here. Approximate timing can be made exact later; entries
          are kept.
        </Text>
      </Dialog>

      <ConfirmDialog
        visible={confirmArchive}
        title="Archive trip?"
        message={`Archive ${trip?.name ?? 'this trip'}? It moves out of Upcoming and Past, and you can restore it at any time. This does not cancel or change any bookings with providers.`}
        confirmLabel="Archive trip"
        busy={archive.isPending}
        onCancel={() => setConfirmArchive(false)}
        onConfirm={() =>
          trip &&
          archive.mutate(
            { id: trip.id, archived: true },
            {
              onSuccess: () => {
                setConfirmArchive(false);
                onClose();
              },
              onError: () => setConfirmArchive(false),
            },
          )
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600' },
  half: { flexGrow: 1, flexBasis: 200 },
});
