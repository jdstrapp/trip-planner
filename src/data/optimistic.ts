import type { Entry, EntryPayload } from './models';

/**
 * The entry as it will look after a save, for display until the server answers.
 * Only the times move: day, place and alerts are derived by the server and refresh after the save.
 */
export function withNewTimes(e: Entry, p: EntryPayload): Entry {
  return {
    ...e,
    start_at: p.start_at,
    end_at: p.end_at,
    start_time_zone: p.start_time_zone,
    end_time_zone: p.end_time_zone,
    transport:
      e.transport && p.transport
        ? {
            ...e.transport,
            departure_at: p.transport.departure_at,
            departure_time_zone: p.transport.departure_time_zone,
            arrival_at: p.transport.arrival_at,
            arrival_time_zone: p.transport.arrival_time_zone,
          }
        : e.transport,
    stay:
      e.stay && p.stay
        ? { ...e.stay, planned_arrival_time: p.stay.planned_arrival_time, planned_departure_time: p.stay.planned_departure_time }
        : e.stay,
  };
}
