// Place Guide: on-page section navigation and owner-edited sections (02-information-architecture §4).
// Guide text is planning reference, not live data. Each section saves on its own.
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { AiDot, Button, Field, Notice } from '@/components/ui';
import { useSavePlaceGuide } from '@/data/hooks';
import type { Place, PlaceGuide, PlaceGuidePatch, Trip } from '@/data/models';
import { borderPlace } from '@/domain/places';
import { zoneLabel } from '@/domain/time';
import { countryZones, offsetText, placeZone } from '@/domain/zones';
import { ZonePicker } from '@/components/ZonePicker';
import { colors, font, space } from '@/theme/tokens';
import { GUIDE_SECTIONS, fromText, isEmpty, toText, type Section } from './guideFields';

export function GuideView({ trip, place, places, guide, pending }: { trip: Trip; place: Place; places: Place[]; guide: PlaceGuide | undefined; pending: boolean }) {
  const border = borderPlace(place, places);
  const showVisa = !border || border.id === place.id;
  const sections = GUIDE_SECTIONS.filter((s) => s.id !== 'visa' || showVisa);

  const jump = (id: string) => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.getElementById(`guide-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (pending) return <Text style={styles.note}>Loading guide…</Text>;

  return (
    <View style={{ gap: space.lg }}>
      <View style={styles.nav} accessibilityRole="tablist" accessibilityLabel="Guide sections">
        {sections.map((s) => (
          <Pressable key={s.id} accessibilityRole="link" onPress={() => jump(s.id)} style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.navItem, hovered && { backgroundColor: colors.hover }]}>
            <Text style={styles.navText}>{s.title}</Text>
          </Pressable>
        ))}
      </View>
      {!showVisa && border ? (
        <Notice tone="info">
          Visa and border rules for {place.country} are in the {border.name} guide, where the trip enters {place.country}.
        </Notice>
      ) : null}
      {sections.map((s) => (
        <GuideSection key={s.id} trip={trip} place={place} section={s} guide={guide} />
      ))}
    </View>
  );
}

/** Automatic (worked out), the country's zones, home and the current choice. Value '' means Automatic. */
function guideZoneOptions(place: Place, trip: Trip, current: string) {
  const auto = placeZone(place);
  const label = (z: string) => `${zoneLabel(z)} (${offsetText(z, place.first_day)})`;
  const out = [{ value: '', label: auto ? `Automatic · ${label(auto.zone)}` : 'Automatic · not known, pick one' }];
  for (const z of [...countryZones(place.country), trip.home_time_zone, current]) {
    if (z && !out.some((o) => o.value === z)) out.push({ value: z, label: z === trip.home_time_zone ? `Home · ${label(z)}` : label(z) });
  }
  return out;
}

function GuideSection({ trip, place, section, guide }: { trip: Trip; place: Place; section: Section; guide: PlaceGuide | undefined }) {
  const save = useSavePlaceGuide(trip.id);
  const [editing, setEditing] = useState<Record<string, string> | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const ai = guide?.ai_fields ?? {};
  const empty = section.fields.every((f) => isEmpty(guide?.[f.key]));

  const start = () => {
    setErrors({});
    setEditing(Object.fromEntries(section.fields.map((f) => [f.key, toText(f.kind, guide?.[f.key])])));
  };

  const submit = async () => {
    if (!editing) return;
    const patch: PlaceGuidePatch = {};
    const errs: Record<string, string> = {};
    const nextAi = { ...ai };
    for (const f of section.fields) {
      const before = toText(f.kind, guide?.[f.key]);
      if (editing[f.key] === before) continue;
      const r = fromText(f, editing[f.key]);
      if ('error' in r) errs[f.key] = r.error;
      else {
        (patch as Record<string, unknown>)[f.key] = r.value;
        delete nextAi[f.key]; // editing a field clears its review marker
      }
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (!Object.keys(patch).length) {
      setEditing(null);
      return;
    }
    try {
      await save.mutateAsync({ placeKey: place.place_key, patch: { ...patch, ai_fields: nextAi } });
      setEditing(null);
    } catch {
      // The error is shown below from save.error.
    }
  };

  return (
    <View nativeID={`guide-${section.id}`} style={styles.section}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={styles.title}>
          {section.title}
        </Text>
        {editing ? null : <Button label={empty ? 'Add' : 'Edit'} variant="link" compact onPress={start} />}
      </View>
      {editing ? (
        <View style={{ gap: space.md }}>
          {section.fields.map((f) =>
            f.key === 'time_zone' ? (
              <ZonePicker
                key={f.key}
                label={f.label}
                value={editing[f.key]}
                options={guideZoneOptions(place, trip, editing[f.key])}
                onChange={(z) => setEditing({ ...editing, [f.key]: z })}
                error={errors[f.key]}
                hint="Entries at this place use this zone. Automatic works it out from the country or town."
              />
            ) : (
            <Field
              key={f.key}
              label={f.label}
              hint={f.hint}
              error={errors[f.key]}
              value={editing[f.key]}
              onChangeText={(v) => setEditing({ ...editing, [f.key]: v })}
              multiline={f.kind !== 'short'}
              autoCapitalize={f.key === 'currency_code' ? 'characters' : 'sentences'}
            />
            ),
          )}
          {save.error ? <Notice tone="error">{save.error.message}</Notice> : null}
          <View style={styles.actions}>
            <Button label="Cancel" variant="secondary" compact onPress={() => setEditing(null)} />
            <Button label="Save" compact busy={save.isPending} onPress={submit} />
          </View>
        </View>
      ) : empty ? (
        <Text style={styles.note}>Nothing here yet.</Text>
      ) : (
        <View style={{ gap: space.sm }}>
          {section.fields.map((f) => {
            const v = guide?.[f.key];
            if (isEmpty(v)) return null;
            return (
              <View key={f.key} style={{ gap: 2 }}>
                {section.fields.length > 1 ? (
                  <View style={styles.labelRow}>
                    <Text style={styles.label}>{f.label}</Text>
                    {ai[f.key] ? <AiDot /> : null}
                  </View>
                ) : ai[f.key] ? (
                  <AiDot />
                ) : null}
                <Text style={styles.body} selectable>
                  {toText(f.kind, v)}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, borderBottomWidth: 1, borderBottomColor: colors.line, paddingBottom: space.sm },
  navItem: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.sm, borderRadius: 6 },
  navText: { fontFamily: font.family, fontSize: 14, color: colors.accent, fontWeight: '600' },
  section: { gap: space.sm, paddingBottom: space.md, borderBottomWidth: 1, borderBottomColor: colors.line },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: font.family, fontSize: 17, fontWeight: '700', color: colors.ink },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.mute },
  body: { fontFamily: font.family, fontSize: 15, lineHeight: 22, color: colors.ink },
  note: { fontFamily: font.family, fontSize: 14, color: colors.mute },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm },
});
