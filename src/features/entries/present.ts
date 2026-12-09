// Pure presentation helpers for entry rows (tested in tests/present.test.ts).
import type { Entry } from '@/data/models';
import { addDays, formatDate } from '@/domain/dates';
import { BOOKING_LABEL, STAGE_LABEL, type DisplayStage } from '@/domain/entryTypes';
import { formatTime, utcToLocal, zoneLabel, type TimeFormat } from '@/domain/time';

export function displayStage(e: Pick<Entry, 'stage' | 'archived_at'>): DisplayStage {
  return e.archived_at ? 'archived' : e.stage;
}

export function stageLabel(e: Pick<Entry, 'stage' | 'archived_at'>): string {
  return STAGE_LABEL[displayStage(e)];
}

/** Booking state shown on rows: tour nights show "In tour" instead of a booking state. */
export function bookingBadge(e: Pick<Entry, 'booking_status' | 'parent_entry_id'>): { label: string; tone: 'amber' | 'green' | 'neutral' } | null {
  if (e.parent_entry_id) return { label: 'In tour', tone: 'neutral' };
  if (e.booking_status === 'to_book') return { label: BOOKING_LABEL.to_book, tone: 'amber' };
  if (e.booking_status === 'booked') return { label: BOOKING_LABEL.booked, tone: 'green' };
  return null;
}

/** One-line "when" text for a row, in the entry's own time zone. */
export function whenText(e: Entry, format: TimeFormat, dayDate?: string): string {
  if (e.stay) {
    const out = addDays(e.stay.check_in_day, e.stay.nights);
    const nights = `${e.stay.nights} ${e.stay.nights === 1 ? 'night' : 'nights'}`;
    return `${formatDate(e.stay.check_in_day, { weekday: true })} – ${formatDate(out, { weekday: true })} · ${nights} · ${e.stay.place_name}`;
  }
  if (e.transport) {
    const t = e.transport;
    const route = [t.origin, t.destination].filter(Boolean).join(' → ');
    if (t.departure_at && t.departure_time_zone) {
      const l = utcToLocal(t.departure_at, t.departure_time_zone);
      return `${formatDate(l.date, { weekday: true })} ${formatTime(l.time, format)} ${zoneLabel(t.departure_time_zone)}${route ? ` · ${route}` : ''}`;
    }
    return route;
  }
  if (e.start_at && e.start_time_zone) {
    const s = utcToLocal(e.start_at, e.start_time_zone);
    let text = `${formatDate(s.date, { weekday: true })} ${formatTime(s.time, format)}`;
    if (e.end_at && e.end_time_zone) {
      const en = utcToLocal(e.end_at, e.end_time_zone);
      text += en.date === s.date ? `–${formatTime(en.time, format)}` : ` – ${formatDate(en.date)} ${formatTime(en.time, format)}`;
    }
    return `${text} ${zoneLabel(e.start_time_zone)}`;
  }
  return dayDate ? formatDate(dayDate, { weekday: true }) : '';
}

/** Sort key: dated entries by time, then undated by title. */
export function entrySortKey(e: Entry, dayDate?: string): string {
  const at =
    e.stay?.check_in_day ??
    e.transport?.departure_at ??
    e.start_at ??
    (dayDate ? `${dayDate}T99` : '~');
  return `${at}|${e.title.toLowerCase()}`;
}
