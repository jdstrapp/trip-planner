import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button, Notice } from '@/components/ui';
import { useSaveEntry } from '@/data/hooks';
import type { EntryPayload } from '@/data/models';
import { defaultBookingStatus } from '@/domain/entryTypes';
import { parseQuickAdd } from '@/domain/quickAdd';
import { markAiFilled } from '@/domain/review';
import { localToUtc } from '@/domain/time';
import { colors, font, space, touchTarget } from '@/theme/tokens';

export type QuickAddScope =
  | { kind: 'trip' }
  | { kind: 'place'; placeId: string }
  | { kind: 'day'; dayId: string; date: string; placeId: string | null };

/**
 * Inline add box: a name, plain text with a simple time ("Dinner at 7pm"), or a pasted
 * link (which opens the Add dialog). Guessed values are marked for review.
 */
export function QuickAdd({
  tripId,
  zone,
  scope,
  onCreated,
  onLink,
  onNeedsDetails,
}: {
  tripId: string;
  zone: string;
  scope: QuickAddScope;
  onCreated: (id: string) => void;
  onLink: (url: string) => void;
  onNeedsDetails: (title: string, type: 'Stay' | 'Getting around') => void;
}) {
  const [text, setText] = useState('');
  const save = useSaveEntry();

  async function submit() {
    const parsed = parseQuickAdd(text);
    if (!parsed) return;
    if (parsed.kind === 'link') {
      setText('');
      onLink(parsed.url);
      return;
    }
    const onDay = scope.kind === 'day';
    const timed = onDay && !!parsed.time && parsed.type !== 'Stay' && parsed.type !== 'Getting around';
    const payload: EntryPayload = {
      trip_id: tripId,
      title: parsed.title,
      description: parsed.meal ? `${parsed.meal[0].toUpperCase()}${parsed.meal.slice(1)}.` : null,
      type: parsed.type,
      stage: onDay ? 'planned' : 'idea',
      booking_status: defaultBookingStatus(parsed.type),
      place_id: scope.kind === 'place' ? scope.placeId : scope.kind === 'day' ? scope.placeId : null,
      day_id: onDay && !timed ? scope.dayId : null,
      start_at: timed ? localToUtc(scope.date, parsed.time, zone) : null,
      end_at: null,
      start_time_zone: timed ? zone : null,
      end_time_zone: null,
      address: null,
      address_lookup: null,
      local_address: null,
      local_name: null,
      phone: null,
      website: null,
      email: null,
      reserve_url: null,
      notes: null,
      source: 'Quick add',
      source_url: null,
      checked_at: null,
      pin_status: 'missing',
      latitude: null,
      longitude: null,
      // The type is a guess from the words typed: mark it for review.
      ai_fields: markAiFilled({}, ['type']),
      parent_entry_id: null,
      custom_metadata: {},
    };
    // Stays and transport need dates and places: open the Add dialog to complete them.
    if (parsed.type === 'Stay' || parsed.type === 'Getting around') {
      setText('');
      onNeedsDetails(parsed.title, parsed.type);
      return;
    }
    try {
      const id = await save.mutateAsync(payload);
      setText('');
      onCreated(id);
    } catch {
      // shown below
    }
  }

  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.box}>
        <TextInput
          accessibilityLabel="Quick add"
          value={text}
          onChangeText={setText}
          onSubmitEditing={submit}
          placeholder={
            scope.kind === 'day' ? 'Add to this day: a name, "Dinner at 7pm", or paste a link' : 'Add an idea: a name or paste a link'
          }
          placeholderTextColor={colors.mute}
          style={styles.input}
        />
        <Button label="Add" compact onPress={submit} disabled={!text.trim()} busy={save.isPending} />
      </View>
      {save.error ? <Notice tone="error">{save.error.message}</Notice> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    paddingLeft: space.md,
    paddingRight: space.xs,
    backgroundColor: colors.card,
    minHeight: touchTarget + 4,
  },
  input: { flex: 1, minHeight: touchTarget, fontFamily: font.family, fontSize: 15, color: colors.ink },
});
