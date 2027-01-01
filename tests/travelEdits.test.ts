import { describe, expect, it } from 'vitest';

import type { Entry, TripDay } from '../src/data/models';
import type { DraftContext } from '../src/features/entries/draft';
import { entryToDraft } from '../src/features/entries/draft';
import { canPlan, editPayload, pinPayload, planPayload, starPayload, unplanPayload, withCheckOut, withDate, withDeparture, withStart } from '../src/features/travel/edits';

// Made-up test trip (not the owner's real plans): Lisbon May 1–3, 2030; home is Toronto.
const days: TripDay[] = ['2030-05-01', '2030-05-02', '2030-05-03'].map((date) => ({ id: `d-${date}`, trip_id: 't1', date, place_id: 'lis', night_covered: true }));
const ctx: DraftContext = { days, tripStart: '2030-05-01', tripEnd: '2030-05-03', defaultZone: 'America/Toronto', zoneOn: () => 'Europe/Lisbon' };

let n = 0;
function entry(p: Partial<Entry>): Entry {
  n += 1;
  return {
    id: `e${n}`,
    trip_id: 't1',
    title: `Entry ${n}`,
    description: null,
    type: 'Sites',
    stage: 'planned',
    booking_status: 'not_needed',
    place_id: null,
    day_id: null,
    created_via: 'app',
    start_at: null,
    end_at: null,
    start_time_zone: null,
    end_time_zone: null,
    address: null,
    address_lookup: null,
    local_address: null,
    local_name: null,
    phone: null,
    website: null,
    email: null,
    reserve_url: null,
    notes: null,
    source: null,
    source_url: null,
    checked_at: null,
    pin_status: 'verified',
    latitude: null,
    longitude: null,
    ai_fields: {},
    parent_entry_id: null,
    breakfast_of: null,
    custom_metadata: {},
    created_at: '',
    updated_at: '',
    archived_at: null,
    stay: null,
    transport: null,
    booking: null,
    payments: [],
    deadlines: [],
    ...p,
  };
}

const ok = (r: ReturnType<typeof starPayload>) => {
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.payload;
};

describe('star on the iPhone (change request 50)', () => {
  it('starring an Idea makes it Shortlisted; unstarring makes it an Idea', () => {
    expect(ok(starPayload(entry({ stage: 'idea' }), ctx)).stage).toBe('shortlisted');
    expect(ok(starPayload(entry({ stage: 'shortlisted' }), ctx)).stage).toBe('idea');
  });
  it('a Done entry keeps its star', () => {
    expect(ok(starPayload(entry({ stage: 'done' }), ctx)).stage).toBe('done');
  });
});

describe('a Done entry given a new date (change request 90)', () => {
  // A place saved from the journal is Done, with the time you were there.
  const visited = entry({ stage: 'done', start_at: '2030-05-01T19:00:00.000Z', start_time_zone: 'Europe/Lisbon', day_id: 'd-2030-05-01' });
  const now = new Date('2030-05-01T20:00:00.000Z'); // 21:00 in Lisbon
  const stage = (date: string, time: string | null) => ok(planPayload(visited, ctx, date, time, now)).stage;
  it('is Planned again when the new time is still to come', () => {
    expect(stage('2030-05-02', '09:00')).toBe('planned');
    expect(stage('2030-05-02', null)).toBe('planned');
    expect(stage('2030-05-01', '21:30')).toBe('planned');
  });
  it('stays Done when the time has passed, or is today without a time', () => {
    expect(stage('2030-05-01', '18:00')).toBe('done');
    expect(stage('2030-05-01', null)).toBe('done');
  });
});

describe('plan a time on the iPhone (change request 49)', () => {
  it('a day and local time make it Planned, in the place time zone', () => {
    const p = ok(planPayload(entry({ stage: 'shortlisted', type: 'Restaurants' }), ctx, '2030-05-02', '19:00'));
    expect(p.stage).toBe('planned');
    expect(p.start_time_zone).toBe('Europe/Lisbon');
    expect(p.start_at).toBe('2030-05-02T18:00:00.000Z'); // 19:00 in Lisbon (UTC+1)
  });
  it('a day without a time also makes it Planned', () => {
    const p = ok(planPayload(entry({ stage: 'idea' }), ctx, '2030-05-03', null));
    expect(p.stage).toBe('planned');
    expect(p.start_at).toBeNull();
    expect(p.day_id).toBe('d-2030-05-03');
  });
  it('unplanning removes the date and keeps the star', () => {
    const planned = ok(planPayload(entry({ stage: 'shortlisted' }), ctx, '2030-05-02', '12:00'));
    const back = ok(unplanPayload(entry({ ...planned, id: 'x', stage: 'planned' } as Partial<Entry>), ctx));
    expect(back.stage).toBe('shortlisted');
    expect(back.start_at).toBeNull();
    expect(back.day_id).toBeNull();
  });
  it('stays and journeys keep their own dates', () => {
    expect(canPlan(entry({ type: 'Stay', stay: {} as Entry['stay'] }))).toBe(false);
    expect(canPlan(entry({ type: 'Getting around', transport: {} as Entry['transport'] }))).toBe(false);
    expect(canPlan(entry({ type: 'Restaurants' }))).toBe(true);
  });
});

describe('putting an entry on the map (change request 86)', () => {
  it('takes the chosen place, and keeps an address typed before', () => {
    const f = { address: '290 Bremner Blvd, Toronto', lat: 43.64, lng: -79.38, placeId: 'ChIJx' };
    expect(ok(pinPayload(entry({ pin_status: 'missing', stage: 'idea' }), ctx, f))).toMatchObject({ address: f.address, latitude: 43.64, longitude: -79.38, pin_status: 'verified', stage: 'idea', address_lookup: { google: f.address, place_id: 'ChIJx', flag: null } });
    expect(ok(pinPayload(entry({ pin_status: 'missing', address: 'by the station' }), ctx, f))).toMatchObject({ address: 'by the station', pin_status: 'verified' });
  });
});

describe('the Edit page (change request 110)', () => {
  const stayOf = (p: Partial<NonNullable<Entry['stay']>> = {}) => ({ check_in_day: '2030-05-01', check_in_time: '15:00', nights: 2, check_out_time: '11:00', accommodation_name: null, place_name: 'Lisbon', country: null, breakfast_included: false, ...p });
  const edit = (e: Entry, change: (d: ReturnType<typeof entryToDraft>) => ReturnType<typeof entryToDraft>, now?: Date) => {
    const before = entryToDraft(e, ctx);
    return ok(editPayload(before, change(before), ctx, now));
  };

  it("saves your own leaving time beside the hotel's rule, in the place's time", () => {
    const e = entry({ type: 'Stay', stay: stayOf() });
    const p = edit(e, (d) => ({ ...d, stay: { ...d.stay!, planned_departure_time: '06:00' } }));
    // Lisbon is UTC+1 in May.
    expect([p.end_at, p.end_time_zone, p.stay!.check_out_time]).toEqual(['2030-05-03T05:00:00.000Z', 'Europe/Lisbon', '11:00']);
  });

  it('sets the nights from the check-out day, one at least', () => {
    const d = entryToDraft(entry({ type: 'Stay', stay: stayOf() }), ctx);
    expect(withCheckOut(d, '2030-05-04').stay!.nights).toBe('3');
    expect(withCheckOut(d, '2030-05-01').stay!.nights).toBe('1');
  });

  it('does not move a cancellation deadline when the hotel gets a time zone', () => {
    const deadline = { deadline_at: '2030-04-30T03:59:00.000Z', deadline_time_zone: 'America/Toronto', description: null, penalty_text: null };
    const e = entry({ type: 'Stay', stay: stayOf(), start_at: '2030-05-01T14:00:00Z', start_time_zone: 'Europe/Lisbon', deadlines: [deadline] as Entry['deadlines'] });
    expect(edit(e, (d) => ({ ...d, notes: 'Late arrival' })).deadlines).toEqual([deadline]);
  });

  it("moves a journey's arrival with its departure day, and keeps the time zones", () => {
    const e = entry({
      type: 'Getting around',
      transport: { transport_mode: 'flight', origin: 'LIS', destination: 'YYZ', departure_at: '2030-05-02T22:00:00Z', departure_time_zone: 'Europe/Lisbon', arrival_at: '2030-05-03T06:00:00Z', arrival_time_zone: 'America/Toronto', provider_number: null, seats: null, route_reference: null },
    });
    const p = edit(e, (d) => withDeparture(d, '2030-05-03', ctx));
    expect([p.transport!.departure_at, p.transport!.arrival_at]).toEqual(['2030-05-03T22:00:00.000Z', '2030-05-04T06:00:00.000Z']);
  });

  it("gives a first time the place's time zone, and a date makes it Planned", () => {
    const p = edit(entry({ stage: 'idea' }), (d) => withStart(withDate(d, '2030-05-02'), '10:00'));
    expect([p.start_at, p.start_time_zone, p.stage]).toEqual(['2030-05-02T09:00:00.000Z', 'Europe/Lisbon', 'planned']);
  });

  it('clears the times with the date, and completes a typed link', () => {
    const e = entry({ start_at: '2030-05-02T09:00:00Z', start_time_zone: 'Europe/Lisbon', end_at: '2030-05-02T10:00:00Z', end_time_zone: 'Europe/Lisbon' });
    const p = edit(e, (d) => ({ ...withDate(d, ''), website: 'example.com/menu' }));
    expect([p.start_at, p.end_at, p.day_id, p.stage, p.website]).toEqual([null, null, null, 'shortlisted', 'https://example.com/menu']);
  });

  it('plans a Done entry again only when it moves ahead', () => {
    const e = entry({ stage: 'done', day_id: 'd-2030-05-01' });
    const now = new Date('2030-05-02T12:00:00Z');
    expect(edit(e, (d) => ({ ...d, notes: 'x' }), now).stage).toBe('done');
    expect(edit(e, (d) => withDate(d, '2030-05-03'), now).stage).toBe('planned');
  });
});
