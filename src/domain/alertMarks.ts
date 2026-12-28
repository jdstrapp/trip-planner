// Which marks the widget and its notifications carry (change request 88). Plain code, tested in
// tests/widget.test.ts.
import { currentAlerts, currentBriefing, type Briefing, type TripAlert } from '@/data/alerts';
import { addDays } from './dates';

/** What the server put in a notification. Expo gives it as an object or as JSON text. */
export function pushData(data: Record<string, unknown> | null | undefined): { type?: string; trip_id?: string } {
  let d: unknown = data ?? {};
  for (const key of ['dataString', 'body']) {
    const v = (d as Record<string, unknown>)[key];
    if ((d as Record<string, unknown>).type) break;
    if (v && typeof v === 'object') d = v;
    else if (typeof v === 'string') {
      try {
        d = JSON.parse(v) ?? {};
      } catch {
        // Not JSON: a notification without our data.
      }
    }
  }
  const { type, trip_id } = d as Record<string, unknown>;
  return { type: typeof type === 'string' ? type : undefined, trip_id: typeof trip_id === 'string' ? trip_id : undefined };
}

/** Urgent alerts still current, and until which date an unopened briefing counts as new. */
export function widgetMarks(briefings: Briefing[] | undefined, alerts: TripAlert[] | undefined, today: string, seen: string | null): { alerts: number; briefingUntil: string | null; briefingId: string | null } {
  const b = currentBriefing(briefings, today);
  const ready = b?.status === 'ready' ? b : null;
  return {
    alerts: currentAlerts(alerts).filter((a) => a.severity !== 'information').length,
    briefingUntil: ready && ready.id !== seen ? (ready.kind === 'weekly' ? addDays(ready.for_date, 6) : ready.for_date) : null,
    briefingId: ready?.id ?? null,
  };
}
