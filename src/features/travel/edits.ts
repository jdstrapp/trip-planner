// Changes the iPhone can make to an entry (change requests 49 and 50): Star, Plan a time and
// Unplan. They use the website's own rules (change set B and F in src/features/entries/panel.ts):
// starring an Idea makes it Shortlisted (Planned if it has a date), a date makes it Planned, and
// removing the date returns it to Shortlisted unless it is booked. Plain code, tested in
// tests/travelEdits.test.ts. Saving needs a connection.
import type { Entry } from '@/data/models';
import { chosen } from '@/domain/addressCheck';
import { addDays, daysBetween, isIsoDate } from '@/domain/dates';
import { localToUtc, utcToLocal } from '@/domain/time';
import { draftToPayload, entryToDraft, type DraftContext, type DraftResult, type EntryDraft } from '@/features/entries/draft';
import { stageAfterDateChange, toggleStar, unscheduledDraft } from '@/features/entries/panel';

/** Stays and journeys keep their own dates; Plan is for everything else. */
export const canPlan = (e: Entry) => !e.stay && !e.transport && !e.breakfast_of;

/** The star turned on or off. Done entries keep their star. */
export function starPayload(e: Entry, ctx: DraftContext): DraftResult {
  const before = entryToDraft(e, ctx);
  return draftToPayload(toggleStar(before), ctx, before);
}

/**
 * Plan for a day, at a local time or with no time. The time is in the entry's own time zone, or the
 * place's time zone on that day if it has none yet. A new time replaces the end time. A Done entry
 * planned for a time still to come is Planned again: you are going back (change request 90).
 */
export function planPayload(e: Entry, ctx: DraftContext, date: string, time: string | null, now = new Date()): DraftResult {
  const before = entryToDraft(e, ctx);
  const zone = e.start_time_zone ?? ctx.zoneOn?.(date) ?? before.zone;
  const ahead = time ? localToUtc(date, time, zone) > now.toISOString() : date > utcToLocal(now.toISOString(), zone).date;
  const stage = before.stage === 'done' && ahead ? 'planned' : before.stage;
  const after = stageAfterDateChange(before, { ...before, stage, date, start_time: time ?? '', end_date: '', end_time: '', zone });
  return draftToPayload(after, ctx, before);
}

/** On the map: the place you chose from Google's results. An address you typed before stays as it was. */
export function pinPayload(e: Entry, ctx: DraftContext, f: { address: string; lat: number; lng: number; placeId: string }): DraftResult {
  const before = entryToDraft(e, ctx);
  const o = chosen(f);
  return draftToPayload({ ...before, address: before.address || f.address, address_lookup: o.lookup, latitude: o.latitude, longitude: o.longitude, pin_status: o.pin_status }, ctx, before);
}

/** Unplan: the date and times go; the star stays on (Shortlisted), as on the website. */
export function unplanPayload(e: Entry, ctx: DraftContext): DraftResult {
  const before = entryToDraft(e, ctx);
  return draftToPayload(unscheduledDraft(before), ctx, before);
}

// The Edit page (change request 110): one draft, saved in one go with the website's rules.

/** A new date, keeping how long it lasts: a later end day moves with it. Without a date, no times. */
export function withDate(d: EntryDraft, date: string): EntryDraft {
  if (!date) return { ...d, date: '', start_time: '', end_date: '', end_time: '' };
  const end_date = isIsoDate(d.date) && isIsoDate(d.end_date) ? addDays(d.end_date, daysBetween(d.date, date)) : d.end_date;
  return { ...d, date, end_date };
}

/** A new start time; without one there is no end either. */
export const withStart = (d: EntryDraft, start_time: string): EntryDraft => ({ ...d, start_time, ...(start_time ? {} : { end_time: '', end_date: '' }) });

/**
 * A journey's new departure day: the arrival moves with it. A leg without a time yet takes the time
 * zone of the trip's place that day.
 */
export function withDeparture(d: EntryDraft, date: string, ctx: DraftContext): EntryDraft {
  const t = d.transport!;
  const arr = isIsoDate(t.dep_date) && isIsoDate(t.arr_date) ? addDays(t.arr_date, daysBetween(t.dep_date, date)) : t.arr_date;
  return { ...d, transport: { ...t, dep_date: date, arr_date: arr, dep_zone: t.dep_time ? t.dep_zone : (ctx.zoneOn?.(date) ?? t.dep_zone) } };
}

/** A hotel's new check-out day: at least one night. */
export function withCheckOut(d: EntryDraft, date: string): EntryDraft {
  const st = d.stay!;
  return { ...d, stay: { ...st, nights: String(Math.max(1, daysBetween(st.check_in_day, date))) } };
}

/** "example.com" typed on a phone is a link. */
const link = (v: string) => (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(v.trim()) ? `https://${v.trim()}` : v);

/** Saves the page. The stage follows the date as elsewhere; a Done entry moved ahead is Planned again. */
export function editPayload(before: EntryDraft, draft: EntryDraft, ctx: DraftContext, now = new Date()): DraftResult {
  let d: EntryDraft = { ...draft, website: link(draft.website) };
  const plain = !d.stay && !d.transport;
  // A first time takes the time zone of the trip's place that day, as in Date and time.
  if (plain && d.date && d.start_time && !before.start_time) d = { ...d, zone: ctx.zoneOn?.(d.date) ?? d.zone };
  d = stageAfterDateChange(before, d);
  if (plain && d.stage === 'done' && d.date && (d.date !== before.date || d.start_time !== before.start_time)) {
    const ahead = d.start_time ? localToUtc(d.date, d.start_time, d.zone) > now.toISOString() : d.date > utcToLocal(now.toISOString(), d.zone).date;
    if (ahead) d = { ...d, stage: 'planned' };
  }
  return draftToPayload(d, ctx, before);
}
