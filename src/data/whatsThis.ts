// Calls to the whats-this server function (V3.4). Types mirror its logic.ts.
import { FunctionsHttpError } from '@supabase/supabase-js';

import type { Answer } from '../../supabase/functions/whats-this/logic';
import { supabase } from './supabase/client';

export type { Answer };
export type Ask = {
  photo: string | null;
  question: string | null;
  at: { lat: number; lng: number } | null;
  standing: boolean;
  heading: number | null;
  address: string | null;
  town: string | null;
  country: string | null;
  near: { name: string; metres: number }[];
};

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('whats-this', { body });
  if (error) {
    let message = 'No answer: this needs a connection. Try again when you are online.';
    if (error instanceof FunctionsHttpError) {
      const b = (await error.context.json().catch(() => null)) as { error?: string } | null;
      message = b?.error ?? 'Claude did not answer. Try again in a minute.';
    }
    throw new Error(message);
  }
  return data as T;
}

export const askWhatsThis = (ask: Ask) => call<{ answer: Answer; left: number }>({ action: 'ask', ...ask });
export const questionsLeft = () => call<{ left: number }>({ action: 'left' }).then((r) => r.left);
/** What a journal photo shows ("Bun cha and an iced coffee"); empty when Claude cannot tell. */
export const readJournalPhoto = (photo: string, place: string | null, type: string | null) => call<{ had: string; left: number }>({ action: 'read_photo', photo, place, type });
