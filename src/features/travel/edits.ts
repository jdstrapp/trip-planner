// Changes the iPhone can make to an entry (change requests 49 and 50): Star, Plan a time and
// Unplan. They use the website's own rules (change set B and F in src/features/entries/panel.ts):
// starring an Idea makes it Shortlisted (Planned if it has a date), a date makes it Planned, and
// removing the date returns it to Shortlisted unless it is booked. Plain code, tested in
// tests/travelEdits.test.ts. Saving needs a connection.
import type { Entry } from '@/data/models';
import { chosen } from '@/domain/addressCheck';
import { localToUtc, utcToLocal } from '@/domain/time';
import { draftToPayload, entryToDraft, type DraftContext, type DraftResult } from '@/features/entries/draft';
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
