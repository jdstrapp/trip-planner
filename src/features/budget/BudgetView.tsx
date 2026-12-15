// The Budget window (V1.3, change set I): a tight spreadsheet by place and group. Spent and
// Planned can be typed into for entries with at most one payment; Save applies the changes
// through each entry's usual save. Each place's estimates open in a small window.
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Button, Checkbox, Dialog, Field, Notice } from '@/components/ui';
import { useProfile, useSavePlaceGuide, useSaveEntry, useUpdateProfile } from '@/data/hooks';
import type { Entry, Place, PlaceGuide, TripDay } from '@/data/models';
import { draftToPayload, entryToDraft, type DraftContext } from '@/features/entries/draft';
import { useMoney } from '@/features/money/money';
import { colors, font, space } from '@/theme/tokens';

import { buildBudget, placeEstimated, type BudgetPlace, type BudgetRow, type Sums, withPlanned, withSpent } from './budget';

const WARNING_KEY = 'budget_warning_off';

type Edit = { spent?: string; planned?: string };

/** Whole units in the sheet: "1,104"; nothing for zero in an entry's row. */
const cell = (n: number, blankZero = false) => (blankZero && !n ? '' : Math.round(n).toLocaleString('en-US'));
const parse = (s: string): number | null | 'bad' => {
  const t = s.replace(/[,\s$]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : 'bad';
};

export function BudgetView({
  tripId,
  places,
  days,
  entries,
  guides,
  ctx,
  onOpenEntry,
}: {
  tripId: string;
  places: Place[];
  days: TripDay[];
  entries: Entry[];
  guides: PlaceGuide[];
  ctx: DraftContext;
  onOpenEntry: (id: string) => void;
}) {
  const money = useMoney();
  const profile = useProfile().data;
  const updateProfile = useUpdateProfile();
  const save = useSaveEntry();
  const budget = useMemo(() => buildBudget(places, days, entries, guides, money.book, money.home), [places, days, entries, guides, money]);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [warn, setWarn] = useState<{ off: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [estimatesOf, setEstimatesOf] = useState<BudgetPlace | null>(null);

  const toggle = (key: string) => setClosed((c) => ({ ...c, [key]: !c[key] }));
  const changed = Object.keys(edits).length > 0;
  const bad = Object.values(edits).some((e) => (e.spent !== undefined && parse(e.spent) === 'bad') || (e.planned !== undefined && parse(e.planned) === 'bad'));

  async function apply() {
    setSaving(true);
    setError(null);
    const failed: string[] = [];
    for (const [id, edit] of Object.entries(edits)) {
      const e = entries.find((x) => x.id === id);
      if (!e) continue;
      const original = entryToDraft(e, ctx);
      let d = original;
      if (edit.spent !== undefined) d = withSpent(d, parse(edit.spent) as number | null, money.home);
      if (edit.planned !== undefined) {
        const next = withPlanned(d, parse(edit.planned) as number | null, money.book, money.home);
        if (!next) {
          failed.push(`${e.title} (no exchange rate yet)`);
          continue;
        }
        d = next;
      }
      const out = draftToPayload(d, ctx, original);
      if (!out.ok) {
        failed.push(`${e.title} (${Object.values(out.errors)[0]})`);
        continue;
      }
      try {
        await save.mutateAsync(out.payload);
      } catch {
        failed.push(e.title);
      }
    }
    setSaving(false);
    if (failed.length) setError(`Not saved: ${failed.join(', ')}. The others were saved.`);
    setEdits({});
  }

  function onSave() {
    if (profile?.ui_preferences?.[WARNING_KEY]) void apply();
    else setWarn({ off: false });
  }

  const guideOf = (p: BudgetPlace) => guides.find((g) => g.place_key === p.place?.place_key);

  return (
    <View style={styles.wrap}>
      <View style={[styles.row, styles.head]}>
        <Text style={[styles.name, styles.headText]}>Entry</Text>
        <Text style={[styles.num, styles.headText]}>Spent</Text>
        <Text style={[styles.num, styles.headText]}>Planned</Text>
        <Text style={[styles.num, styles.headText]}>Estimated</Text>
        <Text style={[styles.num, styles.headText]}>Total {money.home}</Text>
      </View>
      <SumRow label="Whole trip" sums={budget} level={0} />
      {budget.missingRates ? <Notice tone="warn">{`${budget.missingRates} amount${budget.missingRates > 1 ? 's have' : ' has'} no exchange rate yet and ${budget.missingRates > 1 ? 'are' : 'is'} left out. Rates load in a moment; reopen the Budget if this stays.`}</Notice> : null}

      {budget.places.map((p) => {
        const pKey = p.place?.id ?? 'none';
        const pClosed = closed[pKey];
        return (
          <View key={pKey}>
            <SumRow
              label={p.place ? `${p.place.name}${p.place.night_count ? ` · ${p.place.night_count} night${p.place.night_count > 1 ? 's' : ''}` : ''}` : 'No place'}
              sums={p}
              level={1}
              open={!pClosed}
              onToggle={() => toggle(pKey)}
            />
            {pClosed
              ? null
              : (
                  <>
                    {p.groups
                      .filter((g) => g.rows.length)
                      .map((g) => {
                        const gKey = `${pKey}:${g.key}`;
                        return (
                          <View key={gKey}>
                            <SumRow label={g.label} sums={g} level={2} open={!closed[gKey]} onToggle={() => toggle(gKey)} />
                            {closed[gKey]
                              ? null
                              : g.rows.map((r) => (
                                  <EntryRow
                                    key={r.entry.id}
                                    row={r}
                                    edit={edits[r.entry.id]}
                                    onEdit={(k, v) => setEdits((all) => ({ ...all, [r.entry.id]: { ...all[r.entry.id], [k]: v } }))}
                                    onOpen={() => onOpenEntry(r.entry.id)}
                                  />
                                ))}
                          </View>
                        );
                      })}
                    {p.estimate ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Estimated other rooms and meals at ${p.place?.name}. Click to change the estimates`}
                        onPress={() => setEstimatesOf(p)}
                        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.row, styles.entryRow, hovered && { backgroundColor: colors.hover }]}
                      >
                        <View style={[styles.name, styles.nameCell, { paddingLeft: 36 }]}>
                          <Text style={[styles.text, styles.estimate]} numberOfLines={1}>
                            {p.estimate.room_rate == null && p.estimate.meal_rate == null ? 'Estimated other rooms and meals: not set yet' : 'Estimated other rooms and meals'}
                          </Text>
                        </View>
                        <Text style={styles.num} />
                        <Text style={styles.num} />
                        <Text style={[styles.num, styles.text, styles.estimate]}>{cell(placeEstimated(p), true)}</Text>
                        <Text style={[styles.num, styles.text, styles.estimate]}>{cell(placeEstimated(p), true)}</Text>
                      </Pressable>
                    ) : null}
                  </>
                )}
          </View>
        );
      })}

      {error ? <Notice tone="error">{error}</Notice> : null}
      {changed ? (
        <View style={styles.saveBar}>
          <Text style={[styles.text, { flex: 1 }]}>{bad ? 'Enter amounts such as 120 or 120.50.' : 'Amounts in ' + money.home + '. Save to change the entries.'}</Text>
          <Button label="Discard" variant="secondary" compact onPress={() => setEdits({})} />
          <Button label="Save" compact busy={saving} disabled={bad} onPress={onSave} />
        </View>
      ) : null}

      <Dialog
        visible={!!warn}
        title="Change these entries?"
        onClose={() => setWarn(null)}
        width={440}
        footer={
          <>
            <Button label="Cancel" variant="secondary" compact onPress={() => setWarn(null)} />
            <Button
              label="Save"
              compact
              onPress={() => {
                if (warn?.off && profile) updateProfile.mutate({ id: profile.id, patch: { ui_preferences: { ...profile.ui_preferences, [WARNING_KEY]: true } } });
                setWarn(null);
                void apply();
              }}
            />
          </>
        }
      >
        <Text style={styles.text}>
          This changes the entry in every view: a Spent amount marks its payment paid (or adds one), a Planned amount changes the booking total. A foreign total is worked out at today&apos;s rate.
        </Text>
        <Checkbox label="Don't show again" checked={!!warn?.off} onChange={(v) => setWarn({ off: v })} />
      </Dialog>

      {estimatesOf?.place && estimatesOf.estimate ? (
        <EstimatesDialog tripId={tripId} place={estimatesOf.place} guide={guideOf(estimatesOf)} currency={estimatesOf.estimate.currency ?? money.home} tourNights={estimatesOf.estimate.tourNights} onClose={() => setEstimatesOf(null)} />
      ) : null}
    </View>
  );
}

function SumRow({ label, sums, level, open, onToggle }: { label: string; sums: Sums; level: 0 | 1 | 2; open?: boolean; onToggle?: () => void }) {
  const inner = (
    <>
      <View style={[styles.name, styles.nameCell, { paddingLeft: level === 2 ? 18 : 0 }]}>
        {onToggle ? (
          <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
            <Icon name="chevronRight" size={12} color={colors.mute} />
          </View>
        ) : null}
        <Text style={[styles.text, level < 2 && styles.strong]} numberOfLines={1}>
          {label}
        </Text>
      </View>
      {(['spent', 'planned', 'estimated', 'total'] as const).map((k) => (
        <Text key={k} style={[styles.num, styles.text, (level < 2 || k === 'total') && styles.strong]}>
          {cell(sums[k])}
        </Text>
      ))}
    </>
  );
  const style = [styles.row, level === 0 ? styles.tripRow : level === 1 ? styles.placeRow : styles.groupRow];
  return onToggle ? (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}. ${open ? 'Collapse' : 'Expand'}`} onPress={onToggle} style={style}>
      {inner}
    </Pressable>
  ) : (
    <View style={style}>{inner}</View>
  );
}

function EntryRow({ row, edit, onEdit, onOpen }: { row: BudgetRow; edit: Edit | undefined; onEdit: (k: keyof Edit, v: string) => void; onOpen: () => void }) {
  const input = (k: keyof Edit, value: number) =>
    row.editable ? (
      <TextInput
        accessibilityLabel={`${k === 'spent' ? 'Spent' : 'Planned'} for ${row.entry.title}`}
        value={edit?.[k] ?? cell(value, true)}
        onChangeText={(v) => onEdit(k, v)}
        inputMode="decimal"
        style={[styles.num, styles.text, styles.input, edit?.[k] !== undefined && styles.inputChanged]}
      />
    ) : (
      <Pressable accessibilityRole="button" accessibilityLabel={`${row.entry.title} has several payments. Open it to change them`} onPress={onOpen} style={styles.num}>
        <Text style={[styles.text, { textAlign: 'right' }]}>{cell(value, true)}</Text>
      </Pressable>
    );
  return (
    <View style={[styles.row, styles.entryRow]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${row.entry.title}`} onPress={onOpen} style={[styles.name, styles.nameCell, { paddingLeft: 36 }]}>
        <Text style={[styles.text, styles.link]} numberOfLines={1}>
          {row.entry.title}
        </Text>
        {row.missingRate ? <Text style={[styles.text, { color: colors.amber }]}> · no rate yet</Text> : null}
      </Pressable>
      {input('spent', row.spent)}
      {input('planned', row.planned)}
      <Text style={styles.num} />
      <Text style={[styles.num, styles.text]}>{cell(row.total, true)}</Text>
    </View>
  );
}

function EstimatesDialog({ tripId, place, guide, currency, tourNights, onClose }: { tripId: string; place: Place; guide: PlaceGuide | undefined; currency: string; tourNights: number; onClose: () => void }) {
  const money = useMoney();
  const save = useSavePlaceGuide(tripId);
  const [f, setF] = useState({
    room_rate: guide?.room_rate != null ? String(guide.room_rate) : '',
    meal_rate: guide?.meal_rate != null ? String(guide.meal_rate) : '',
    rooms: String(guide?.rooms ?? 1),
    tables: String(guide?.tables ?? 1),
  });
  const [err, setErr] = useState<string | null>(null);
  const claudeSources = [...new Set([guide?.sources?.room_rate, guide?.sources?.meal_rate].filter((x): x is string => !!x))];
  const home = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? money.bracket(Number(v), currency) : '');

  async function submit() {
    const rate = (v: string) => (v.trim() ? Number(v) : null);
    const count = (v: string) => Number(v);
    const r = rate(f.room_rate);
    const m = rate(f.meal_rate);
    if ((r != null && !(r >= 0)) || (m != null && !(m >= 0))) return setErr('Enter rates such as 120 or 120.50.');
    if (![f.rooms, f.tables].every((v) => Number.isInteger(count(v)) && count(v) >= 0 && count(v) <= 20)) return setErr('Rooms and tables: a whole number from 0 to 20.');
    // Claude's estimates need no checking (owner, Dec 14, 2026); a rate the owner changes is
    // theirs, so its source goes.
    const ai_fields = { ...(guide?.ai_fields ?? {}) };
    const sources = { ...(guide?.sources ?? {}) };
    delete ai_fields.room_rate;
    delete ai_fields.meal_rate;
    if (r !== (guide?.room_rate ?? null)) delete sources.room_rate;
    if (m !== (guide?.meal_rate ?? null)) delete sources.meal_rate;
    try {
      await save.mutateAsync({ placeKey: place.place_key, patch: { room_rate: r, meal_rate: m, rooms: count(f.rooms), tables: count(f.tables), ai_fields, sources } });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Not saved. Try again.');
    }
  }

  return (
    <Dialog
      visible
      title={`Estimates for ${place.name}`}
      onClose={onClose}
      width={440}
      footer={
        <>
          <Button label="Cancel" variant="secondary" compact onPress={onClose} />
          <Button label="Save" compact busy={save.isPending} onPress={submit} />
        </>
      }
    >
      <Text style={styles.text}>
        In {currency}, the local currency. Used for the nights not yet covered by bookings: rooms × nights (not those a tour covers) × room rate, plus tables × lunch and dinner × nights × meal rate.
      </Text>
      <Field label={`Room per night (${currency})${home(f.room_rate)}`} value={f.room_rate} onChangeText={(v) => setF({ ...f, room_rate: v })} inputMode="decimal" />
      <Field label={`One meal for one table (${currency})${home(f.meal_rate)}`} value={f.meal_rate} onChangeText={(v) => setF({ ...f, meal_rate: v })} inputMode="decimal" />
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <Field label="Rooms" value={f.rooms} onChangeText={(v) => setF({ ...f, rooms: v })} inputMode="numeric" style={{ flex: 1 }} />
        <Field label="Tables" value={f.tables} onChangeText={(v) => setF({ ...f, tables: v })} inputMode="numeric" style={{ flex: 1 }} />
      </View>
      {claudeSources.length ? <Text style={[styles.text, { color: colors.mute }]}>Suggested by Claude (source: {claudeSources.join(', ')}).</Text> : null}
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Text style={[styles.text, { color: colors.mute }]}>
        {place.night_count} night{place.night_count === 1 ? '' : 's'} here
        {tourNights ? `; ${tourNights} with a tour, so no room cost for ${tourNights === 1 ? 'it' : 'them'}` : ''}.
      </Text>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 0 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 28, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingHorizontal: space.sm },
  head: { borderBottomColor: colors.lineStrong, borderBottomWidth: 1 },
  headText: { fontFamily: font.family, fontSize: 12, fontWeight: '600', color: colors.mute },
  tripRow: { backgroundColor: colors.sel, minHeight: 32 },
  placeRow: { backgroundColor: colors.accentTint, minHeight: 30 },
  groupRow: { backgroundColor: colors.hover },
  entryRow: {},
  name: { flex: 1, minWidth: 140 },
  nameCell: { flexDirection: 'row', alignItems: 'center', gap: 6, overflow: 'hidden' },
  num: { width: 92, textAlign: 'right', paddingHorizontal: 6 },
  text: { fontFamily: font.family, fontSize: 13, color: colors.ink },
  strong: { fontWeight: '700' },
  link: { color: colors.ink },
  input: { borderWidth: 1, borderColor: 'transparent', borderRadius: 4, paddingVertical: 2, fontVariant: ['tabular-nums'] },
  inputChanged: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  /** The estimate row: an estimate, not a booking, so it reads differently. */
  estimate: { fontStyle: 'italic', color: colors.accent },
  saveBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, borderTopWidth: 1, borderTopColor: colors.lineStrong, marginTop: space.sm },
});
