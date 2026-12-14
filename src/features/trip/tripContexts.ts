// The draft and time-zone contexts for a trip, shared by the trip screen and its pop-outs.
import type { Place, PlaceGuide, Trip, TripDay } from '@/data/models';
import { addDays } from '@/domain/dates';
import { autoZone, type ZoneContext } from '@/domain/zones';
import type { DraftContext } from '@/features/entries/draft';

export function tripContexts(t: Trip, days: TripDay[], places: Place[], guides: PlaceGuide[]): { ctx: DraftContext; zoneCtx: ZoneContext } {
  // New timed entries use their place's zone: the guide's choice, else worked out from its country or town.
  const zoneCtx: ZoneContext = { days, places, guides, homeZone: t.home_time_zone || 'UTC' };
  const ctx: DraftContext = {
    days,
    tripStart: t.exact_start_date,
    tripEnd: t.exact_end_date,
    defaultZone: t.home_time_zone,
    // Breakfasts happen the morning after check-in, in that place's time.
    stayZone: (checkIn) => autoZone(zoneCtx, addDays(checkIn, 1)),
    zoneOn: (date) => autoZone(zoneCtx, date),
  };
  return { ctx, zoneCtx };
}
