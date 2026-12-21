// Place Guide (change L, Dec 12, 2026): seven plain-text sections that start collapsed; click a
// title to read and edit it. Web addresses in the text are clickable. Text Claude filled shows
// the amber dot with its source and date until the owner checks or edits that section.
// Guide text is planning reference, not live data. Each section saves on its own.
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { AiDot, Button, Field, Notice } from '@/components/ui';
import { ZonePicker } from '@/components/ZonePicker';
import { useSavePlaceGuide } from '@/data/hooks';
import type { Place, PlaceGuide, PlaceGuidePatch, Trip } from '@/data/models';
import { borderPlace } from '@/domain/places';
import { zoneLabel } from '@/domain/time';
import { countryZones, offsetText, placeZone } from '@/domain/zones';
import { placeCurrency, ruleOfThumb, SOURCE_LABEL } from '@/domain/currency';
import { formatDate } from '@/domain/dates';
import { useMoney } from '@/features/money/money';
import { colors, font, space } from '@/theme/tokens';
import { checkCurrency, checkedLine, checkZone, GUIDE_SECTIONS, linkParts, sectionPatch, type Section } from './guideFields';

/** readOnly (the public page): sections with text only, no editing and no review markers. */
export function GuideView({ trip, place, places, guide, pending, readOnly }: { trip: Trip; place: Place; places: Place[]; guide: PlaceGuide | undefined; pending: boolean; readOnly?: boolean }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const border = borderPlace(place, places);
  const showVisa = !border || border.id === place.id;

  if (pending) return <Text style={styles.note}>Loading guide…</Text>;

  return (
    <View style={{ gap: space.md }}>
      <ZoneLine trip={trip} place={place} guide={guide} readOnly={readOnly} />
      {readOnly && !GUIDE_SECTIONS.some((s) => guide?.[s.key]) ? <Text style={styles.note}>No guide for {place.name} yet.</Text> : null}
      <View>
        {GUIDE_SECTIONS.filter((s) => !readOnly || !!guide?.[s.key]).map((s) => (
          <GuideSection
            key={s.key}
            trip={trip}
            place={place}
            section={s}
            guide={guide}
            readOnly={readOnly}
            open={!!open[s.key]}
            onToggle={() => setOpen((o) => ({ ...o, [s.key]: !o[s.key] }))}
            elsewhere={s.key === 'visa_border_rules' && !showVisa && border ? `Visa and border rules for ${place.country} are in the ${border.name} guide, where the trip enters ${place.country}.` : null}
          />
        ))}
      </View>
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

/** The place's time zone, used for entry times here: one line, changed in place. */
function ZoneLine({ trip, place, guide, readOnly }: { trip: Trip; place: Place; guide: PlaceGuide | undefined; readOnly?: boolean }) {
  const save = useSavePlaceGuide(trip.id);
  const [editing, setEditing] = useState(false);
  const current = guide?.time_zone ?? '';
  const auto = placeZone(place);
  const shown = current || auto?.zone;
  const change = async (z: string) => {
    const r = checkZone(z);
    if ('error' in r) return;
    try {
      await save.mutateAsync({ placeKey: place.place_key, patch: { time_zone: r.value } });
      setEditing(false);
    } catch {
      // Shown below from save.error.
    }
  };
  return (
    <View style={{ gap: space.xs }}>
      <View style={styles.zoneRow}>
        <Icon name="clock" size={14} color={colors.mute} />
        <Text style={styles.zoneText}>
          Time zone: {shown ? `${zoneLabel(shown)} (${offsetText(shown, place.first_day)})` : 'not known'}
          {!current && shown && !readOnly ? ' · automatic' : ''}
        </Text>
        {readOnly ? null : <Button label={editing ? 'Close' : 'Change'} variant="link" compact onPress={() => setEditing(!editing)} />}
      </View>
      {editing ? (
        <ZonePicker
          label="Time zone"
          value={current}
          options={guideZoneOptions(place, trip, current)}
          onChange={(z) => void change(z)}
          hint="Entries at this place use this zone. Automatic works it out from the country or town."
        />
      ) : null}
      {save.error ? <Notice tone="error">{save.error.message}</Notice> : null}
    </View>
  );
}

/** Text with its web addresses as links. */
function Linked({ text }: { text: string }) {
  return (
    <Text style={styles.body} selectable>
      {linkParts(text).map((p, i) =>
        p.url ? (
          <Text key={i} accessibilityRole="link" style={styles.link} onPress={() => void Linking.openURL(p.url!)}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </Text>
  );
}

function GuideSection({
  trip,
  place,
  section,
  guide,
  readOnly,
  open,
  onToggle,
  elsewhere,
}: {
  trip: Trip;
  place: Place;
  section: Section;
  guide: PlaceGuide | undefined;
  readOnly?: boolean;
  open: boolean;
  onToggle: () => void;
  /** Visa rules shown at another place (the first in this country). */
  elsewhere: string | null;
}) {
  const save = useSavePlaceGuide(trip.id);
  const [editing, setEditing] = useState<{ text: string; code: string } | null>(null);
  const [codeError, setCodeError] = useState<string | undefined>();
  const value = guide?.[section.key] ?? '';
  const isCurrency = section.key === 'currency_exchange';
  // The local currency and a rule of thumb worked out from today's rate (V1.3).
  const money = useMoney();
  const localCurrency = isCurrency ? placeCurrency(place, guide) : null;
  const thumb = localCurrency ? ruleOfThumb(money.book, localCurrency, money.home) : null;
  const checked = readOnly ? null : checkedLine(guide?.ai_fields ?? {}, guide?.sources ?? {}, section.key);

  const submit = async () => {
    if (!editing) return;
    const patch: PlaceGuidePatch = editing.text === value ? {} : sectionPatch(guide, section.key, editing.text);
    if (isCurrency && editing.code !== (guide?.currency_code ?? '')) {
      const c = checkCurrency(editing.code);
      if ('error' in c) {
        setCodeError(c.error);
        return;
      }
      patch.currency_code = c.value;
    }
    if (!Object.keys(patch).length) {
      setEditing(null);
      return;
    }
    try {
      await save.mutateAsync({ placeKey: place.place_key, patch });
      setEditing(null);
    } catch {
      // Shown below from save.error.
    }
  };

  const markChecked = () => save.mutate({ placeKey: place.place_key, patch: sectionPatch(guide, section.key) });

  return (
    <View style={styles.section}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.head, hovered && { backgroundColor: colors.hover }]}
      >
        <Icon name={open ? 'caret' : 'chevronRight'} size={14} color={colors.mute} />
        <Text accessibilityRole="header" style={styles.title}>
          {section.title}
        </Text>
        {checked ? <AiDot /> : null}
        {!value && !elsewhere ? <Text style={styles.empty}>Empty</Text> : null}
      </Pressable>
      {!open ? null : editing ? (
        <View style={styles.inside}>
          <Field label={section.title} hint={section.hint} value={editing.text} onChangeText={(v) => setEditing({ ...editing, text: v })} multiline />
          {isCurrency ? (
            <Field
              label="Currency code"
              hint="Three letters, e.g. VND."
              value={editing.code}
              onChangeText={(v) => {
                setEditing({ ...editing, code: v });
                setCodeError(undefined);
              }}
              error={codeError}
              autoCapitalize="characters"
            />
          ) : null}
          {save.error ? <Notice tone="error">{save.error.message}</Notice> : null}
          <View style={styles.actions}>
            <Button label="Cancel" variant="secondary" compact onPress={() => setEditing(null)} />
            <Button label="Save" compact busy={save.isPending} onPress={submit} />
          </View>
        </View>
      ) : (
        <View style={styles.inside}>
          {elsewhere ? <Text style={styles.note}>{elsewhere}</Text> : null}
          {isCurrency && localCurrency ? (
            <Text style={styles.code}>
              Currency: {localCurrency}
              {guide?.currency_code ? '' : ' (from the country)'}
            </Text>
          ) : null}
          {isCurrency && thumb ? (
            <Text style={styles.note}>
              Rule of thumb: {thumb.line}. {SOURCE_LABEL[thumb.used.source]} rate, {formatDate(thumb.used.date)}.
            </Text>
          ) : null}
          {value ? <Linked text={money.text(value)} /> : !elsewhere ? <Text style={styles.note}>Nothing here yet. {section.hint}</Text> : null}
          {checked ? (
            <View style={styles.checkRow}>
              <AiDot />
              <Text style={styles.checkText}>{checked}. To check.</Text>
              <Button label="Mark checked" variant="link" compact onPress={markChecked} />
            </View>
          ) : null}
          {save.error ? <Notice tone="error">{save.error.message}</Notice> : null}
          {readOnly ? null : (
          <View style={styles.actions}>
            <Button
              label={value ? 'Edit' : 'Add'}
              variant="link"
              compact
              onPress={() => {
                setCodeError(undefined);
                setEditing({ text: value, code: guide?.currency_code ?? '' });
              }}
            />
          </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  zoneRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' },
  zoneText: { fontFamily: font.family, fontSize: 13.5, color: colors.mute },
  section: { borderBottomWidth: 1, borderBottomColor: colors.line },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 6 },
  title: { fontFamily: font.family, fontSize: 16, fontWeight: '700', color: colors.ink, flexShrink: 1 },
  empty: { fontFamily: font.family, fontSize: 12.5, color: colors.mute, marginLeft: 'auto' },
  inside: { gap: space.sm, paddingLeft: 26, paddingRight: 4, paddingBottom: space.md },
  body: { fontFamily: font.family, fontSize: 15, lineHeight: 22, color: colors.ink },
  link: { color: colors.accent, textDecorationLine: 'underline' },
  code: { fontFamily: font.family, fontSize: 13, fontWeight: '600', color: colors.mute },
  note: { fontFamily: font.family, fontSize: 14, color: colors.mute },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' },
  checkText: { fontFamily: font.family, fontSize: 12.5, color: colors.amber },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm },
});
