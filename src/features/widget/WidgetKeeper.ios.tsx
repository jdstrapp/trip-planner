// Keeps the widget up to date from anywhere in the app (change request 90): opening the app on any
// screen, or coming back to it, loads the trip again and gives iOS the new week.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { focusManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';

import { useBriefings, useTripAlerts } from '@/data/alerts';
import { useEntries, usePlaceGuides, useTimeFormat, useTrip, useTrips } from '@/data/hooks';
import { widgetMarks } from '@/domain/alertMarks';
import { todayIn } from '@/domain/dates';
import { deviceTimeZone } from '@/domain/time';
import { widgetTrip } from '@/domain/widget';
import { useTravelSettings } from '@/features/travel/settings';
import { tripContexts } from '@/features/trip/tripContexts';
import { useAuth } from '@/providers/AuthProvider';
import { syncWidget } from './sync';

const SEEN = 'trip-planner.briefing.seen';
const SEEN_KEY = ['briefing-seen'] as const;

/** React Query only knows about browser windows: on the phone, the app coming to the front counts. */
focusManager.setEventListener((setFocused) => {
  const sub = AppState.addEventListener('change', (state) => setFocused(state === 'active'));
  return () => sub.remove();
});

/** The last briefing opened on this phone; undefined until it is read. */
function useSeenBriefing(): string | null | undefined {
  return useQuery({ queryKey: SEEN_KEY, staleTime: Infinity, queryFn: () => AsyncStorage.getItem(SEEN).catch(() => null) }).data;
}

/** Opening Briefings and alerts takes the briefing mark off the widget. */
export function useMarkBriefingSeen(): (id: string) => void {
  const qc = useQueryClient();
  return useCallback(
    (id: string) => {
      qc.setQueryData(SEEN_KEY, id);
      void AsyncStorage.setItem(SEEN, id).catch(() => undefined);
    },
    [qc],
  );
}

/** The widget shows the running trip, else the next one. */
function Keeper() {
  const today = todayIn(deviceTimeZone());
  const trips = useTrips();
  const id = widgetTrip(trips.data ?? [], today)?.id ?? '';
  const trip = useTrip(id);
  const entries = useEntries(id);
  const guides = usePlaceGuides(id);
  const briefings = useBriefings(id || undefined);
  const tripAlerts = useTripAlerts(id || undefined);
  const seen = useSeenBriefing();
  const format = useTimeFormat();
  const [{ units }] = useTravelSettings();
  const { alerts, briefingUntil } = widgetMarks(briefings.data, tripAlerts.data, today, seen ?? null);
  const marksReady = seen !== undefined && briefings.fetchStatus !== 'fetching' && tripAlerts.fetchStatus !== 'fetching';

  useEffect(() => {
    if (!marksReady || !trip.data?.trip.exact_start_date || !entries.data || !guides.data) return;
    const { ctx } = tripContexts(trip.data.trip, trip.data.days, trip.data.places, guides.data);
    void syncWidget({ trip: trip.data.trip, entries: entries.data, days: trip.data.days, now: new Date(), format, units, zoneOn: ctx.zoneOn!, alerts, briefingUntil }).catch(() => undefined);
  }, [marksReady, trip.data, entries.data, guides.data, format, units, alerts, briefingUntil]);
  return null;
}

export function WidgetKeeper() {
  const { session } = useAuth();
  return session ? <Keeper /> : null;
}
