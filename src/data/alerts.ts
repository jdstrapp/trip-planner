// Briefings and urgent alerts (V3.3), read from the database under the owner's own RLS, and the
// owner's calls to the `alerts` function. Shared by the iPhone app and the website.
import { FunctionsHttpError } from '@supabase/supabase-js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { BriefingBody, Source } from '@/domain/briefing';
import { supabase } from './supabase/client';

export type Briefing = {
  id: string;
  trip_id: string;
  kind: 'weekly' | 'daily';
  for_date: string;
  time_zone: string;
  title: string;
  body: BriefingBody & { note?: string | null };
  status: 'writing' | 'ready' | 'failed';
  error: string | null;
  model: string | null;
  dismissed_at: string | null;
  created_at: string;
};

export type TripAlert = {
  id: string;
  trip_id: string;
  source: string;
  category: 'weather' | 'hazard' | 'advice' | 'strike' | 'protest' | 'news';
  severity: 'information' | 'advisory' | 'warning';
  title: string;
  summary: string | null;
  summary_ai: boolean;
  original_url: string | null;
  original_language: string | null;
  sources: Source[];
  source_count: number;
  official: boolean;
  confirmed: boolean;
  starts_at: string | null;
  ends_at: string | null;
  affected_entry_ids: string[];
  affected_text: string | null;
  dismissed_at: string | null;
  created_at: string;
};

export const briefingsKey = (tripId: string) => ['briefings', tripId] as const;
export const alertsKey = (tripId: string) => ['trip_alerts', tripId] as const;

export function useBriefings(tripId: string | undefined) {
  return useQuery({
    queryKey: briefingsKey(tripId ?? ''),
    enabled: !!tripId,
    // A briefing being written is checked again shortly.
    refetchInterval: (q) => ((q.state.data as Briefing[] | undefined)?.some((b) => b.status === 'writing') ? 10_000 : false),
    queryFn: async () => {
      const { data, error } = await supabase.from('briefings').select('*').eq('trip_id', tripId!).order('for_date', { ascending: false }).order('created_at', { ascending: false }).limit(30);
      if (error) throw error;
      return data as Briefing[];
    },
  });
}

export function useTripAlerts(tripId: string | undefined) {
  return useQuery({
    queryKey: alertsKey(tripId ?? ''),
    enabled: !!tripId,
    queryFn: async () => {
      const { data, error } = await supabase.from('trip_alerts').select('*').eq('trip_id', tripId!).order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      return data as TripAlert[];
    },
  });
}

/** Dismiss or bring back a briefing or an alert; it stays in the Dismissed list. */
export function useDismiss(tripId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ table, id, dismissed }: { table: 'briefings' | 'trip_alerts'; id: string; dismissed: boolean }) => {
      const { error } = await supabase
        .from(table)
        .update({ dismissed_at: dismissed ? new Date().toISOString() : null })
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: briefingsKey(tripId) });
      void qc.invalidateQueries({ queryKey: alertsKey(tripId) });
    },
  });
}

async function callAlerts<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('alerts', { body });
  if (error) {
    let message = 'The alerts service did not answer. Try again.';
    if (error instanceof FunctionsHttpError) {
      const b = (await error.context.json().catch(() => null)) as { error?: string } | null;
      if (b?.error) message = b.error;
    }
    throw new Error(message);
  }
  return data as T;
}

/** Sends a test notification to the owner's phones. */
export const sendTestPush = () => callAlerts<{ sent: number }>({ action: 'test_push' });

/** Writes today's briefing now (daily during the trip window, else this week's). */
export function useBriefingNow(tripId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => callAlerts<{ started: boolean; kind: string; for_date: string }>({ action: 'briefing_now', trip_id: tripId }),
    onSuccess: () => setTimeout(() => void qc.invalidateQueries({ queryKey: briefingsKey(tripId) }), 1500),
  });
}

export type AlertCheck = { found: number; /** Sources that did not answer. */ missed: string[]; news: 'looking' | 'recent' | 'none'; checked_at: string };

/** Looks for alerts now (change request 102). A news search goes on for a minute or two: what it finds is fetched later. */
export function useCheckAlerts(tripId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => callAlerts<AlertCheck>({ action: 'check_alerts', trip_id: tripId }),
    onSuccess: (r) => {
      const again = () => void qc.invalidateQueries({ queryKey: alertsKey(tripId) });
      again();
      if (r.news === 'looking') for (const s of [45, 90, 150, 240]) setTimeout(again, s * 1000);
    },
  });
}

/** What a check found, in words. */
export function checkText(r: AlertCheck, time: string): string {
  const found = r.found ? `${r.found} new ${r.found === 1 ? 'alert' : 'alerts'}.` : 'Nothing new.';
  const missed = r.missed.length ? ` No answer from: ${r.missed.join(', ')}. Try again in a few minutes.` : '';
  return `Checked ${time}. ${found}${missed}${r.news === 'looking' ? ' Still looking for strikes and protests: anything found shows here in a few minutes.' : ''}`;
}

/** Briefings and alerts in one list, newest first (change request 102). */
export type Listed = { kind: 'briefing'; at: string; briefing: Briefing } | { kind: 'alert'; at: string; alert: TripAlert };
export function newsList(briefings: Briefing[], alerts: TripAlert[], dismissed: boolean): Listed[] {
  return [
    ...briefings.map((b): Listed & { off: boolean } => ({ kind: 'briefing', at: b.created_at, briefing: b, off: !!b.dismissed_at })),
    ...alerts.map((a): Listed & { off: boolean } => ({ kind: 'alert', at: a.created_at, alert: a, off: !!a.dismissed_at })),
  ]
    .filter((x) => x.off === dismissed)
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(({ off: _off, ...x }) => x as Listed);
}

/** The briefing to show at the top of Today: the newest ready one from the last day, not dismissed. */
export function currentBriefing(list: Briefing[] | undefined, today: string): Briefing | null {
  const b = (list ?? []).find((x) => x.status !== 'failed' && !x.dismissed_at);
  if (!b) return null;
  const age = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${b.for_date}T00:00:00Z`)) / 86_400_000;
  return age <= (b.kind === 'weekly' ? 6 : 0) ? b : null;
}

/** Alerts still current: not dismissed and not over for more than a day. */
export function currentAlerts(list: TripAlert[] | undefined, now = Date.now()): TripAlert[] {
  return (list ?? []).filter((a) => !a.dismissed_at && (!a.ends_at || Date.parse(a.ends_at) > now - 86_400_000));
}
