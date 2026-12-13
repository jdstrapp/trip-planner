// Calls to the capture server function (supabase/functions/capture): a pasted link in, suggested
// entry fields out. The Claude key stays on the server. Types mirror the function's logic.ts.
import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase/client';

export type CaptureField = 'title' | 'type' | 'description' | 'address' | 'local_name' | 'phone' | 'email' | 'website' | 'reserve_url' | 'opening_hours';
export type Captured = { fields: Partial<Record<CaptureField, string>>; by: 'claude' | 'page'; note?: string };

export async function captureLink(url: string): Promise<Captured> {
  const { data, error } = await supabase.functions.invoke('capture', { body: { url } });
  if (error) {
    let message = 'The page could not be read. Try again, or add it without reading the page.';
    if (error instanceof FunctionsHttpError) {
      const b = (await error.context.json().catch(() => null)) as { error?: string } | null;
      if (b?.error) message = b.error;
    }
    throw new Error(message);
  }
  return data as Captured;
}
