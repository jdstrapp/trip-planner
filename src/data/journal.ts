// The journal's data (V3.4): the owner's own rows under RLS. Photos are never sent here.
import { useQuery } from '@tanstack/react-query';

import { JOURNAL_KEY, type Finish, type Moment, type SendApi } from '@/domain/journal';
import { saveEntry } from './repository';
import { supabase } from './supabase/client';

const COLUMNS = 'id,trip_id,entry_id,happened_at,time_zone,had,note,rating,latitude,longitude,has_photo,ai_fields,about';
export const journalKey = (tripId: string) => ['journal', tripId] as const;

export function useJournal(tripId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: journalKey(tripId ?? ''),
    enabled: !!tripId && enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('journal_moments').select(COLUMNS).eq('trip_id', tripId!).order('happened_at', { ascending: false });
      if (error) throw error;
      return data as Moment[];
    },
  });
}

export async function deleteMoment(id: string): Promise<void> {
  const { error } = await supabase.from('journal_moments').delete().eq('id', id);
  if (error) throw error;
}

export const journalApi: SendApi = {
  async entryFor(momentId) {
    const { data, error } = await supabase.from('entries').select('id').eq(`custom_metadata->>${JOURNAL_KEY}`, momentId).limit(1);
    if (error) throw error;
    return (data as { id: string }[])[0]?.id ?? null;
  },
  createEntry: saveEntry,
  async finish(entryId: string, f: Finish) {
    // Only an entry that still has no date takes this one: a date set meanwhile stays.
    if (f.when) {
      const { error } = await supabase.from('entries').update(f.when).eq('id', entryId).is('start_at', null).is('day_id', null);
      if (error) throw error;
    }
    const { error } = await supabase.from('entries').update({ stage: 'done' }).eq('id', entryId);
    if (error) throw error;
  },
  async save(m) {
    const { error } = await supabase.from('journal_moments').upsert({ ...m }, { onConflict: 'id' });
    if (error) throw error;
  },
};
