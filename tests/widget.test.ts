import { describe, expect, it } from 'vitest';

import type { Entry } from '../src/data/models';
import { widgetTimeline, widgetTrip } from '../src/domain/widget';

const VN = 'Asia/Ho_Chi_Minh';
const trip = { id: 't1', name: 'Vietnam', exact_start_date: '2027-02-15', exact_end_date: '2027-02-20', archived_at: null };
const entry = (id: string, over: Partial<Entry> = {}): Entry =>
  ({ id, title: id, type: 'Sites', stage: 'planned', archived_at: null, stay: null, transport: null, breakfast_of: null, address: null, latitude: null, longitude: null, pin_status: 'missing', start_at: null, start_time_zone: null, ...over }) as Entry;
const stay = (id: string, day: string, nights: number, out: string | null, lat = 21.03) =>
  entry(id, { latitude: lat, longitude: 105.85, pin_status: 'verified', start_time_zone: VN, stay: { accommodation_name: id, check_in_day: day, nights, check_out_time: out } as Entry['stay'] });
const flight = entry('Flight', { transport: { origin: 'Toronto', destination: 'Hanoi', departure_at: '2027-02-15T15:00:00+00:00', departure_time_zone: 'America/Toronto' } as Entry['transport'] });
const museum = entry('Museum', { start_at: '2027-02-17T02:00:00Z', start_time_zone: VN, latitude: 21.04, longitude: 105.85, pin_status: 'verified' }); // 09:00
const dinner = entry('Dinner', { start_at: '2027-02-17T12:00:00Z', start_time_zone: VN }); // 19:00
const entries = [flight, museum, dinner, stay('Old Quarter', '2027-02-16', 2, '11:00:00'), stay('Sapa Lodge', '2027-02-18', 2, null, 22.33), entry('Idea', { stage: 'idea', start_at: '2027-02-17T03:00:00Z', start_time_zone: VN })];
const zoneOn = (d: string) => (d <= '2027-02-15' ? 'America/Toronto' : VN);
const at = (now: string) => widgetTimeline({ trip, entries, now: new Date(now), format: '24h', units: 'km', zoneOn });
/** What the widget shows at an instant of a timeline made earlier. */
const shown = (list: ReturnType<typeof at>, t: string) => list.filter((e) => e.at <= new Date(t).toISOString()).pop()!.props;

describe('the Home Screen widget', () => {
  it('counts down before the trip, then shows the first plan', () => {
    const list = at('2027-02-05T17:00:00Z');
    expect(list[0].props).toMatchObject({ when: 'IN 10 DAYS', name: 'Vietnam', detail: 'First: Flight', hotel: '', goUrl: '' });
    expect(shown(list, '2027-02-14T17:00:00Z')).toMatchObject({ when: 'TOMORROW 10:00', name: 'Flight', detail: 'Toronto to Hanoi' });
  });

  it('moves on by itself 15 minutes after a plan starts', () => {
    const list = at('2027-02-16T22:00:00Z'); // 05:00 on the 17th
    expect(shown(list, '2027-02-17T01:00:00Z')).toMatchObject({ when: 'TODAY 09:00', name: 'Museum', detail: '1.1 km from your hotel', url: 'tripplanner:///trip/t1?entry=Museum', goUrl: 'tripplanner:///trip/t1?entry=Museum&go=1', hotelLabel: 'TONIGHT', hotel: 'Old Quarter' });
    expect(shown(list, '2027-02-17T02:14:00Z').name).toBe('Museum');
    expect(shown(list, '2027-02-17T02:16:00Z')).toMatchObject({ when: 'TODAY 19:00', name: 'Dinner', goUrl: '' });
    expect(shown(list, '2027-02-17T12:30:00Z')).toMatchObject({ name: 'Nothing more with a time' });
  });

  it('shows the hotel to leave until check-out, then the next one', () => {
    const list = at('2027-02-17T18:00:00Z'); // 01:00 on the 18th
    expect(list[0].props).toMatchObject({ hotelLabel: 'CHECK OUT BY 11:00', hotel: 'Old Quarter' });
    expect(shown(list, '2027-02-18T04:01:00Z')).toMatchObject({ hotelLabel: 'TONIGHT', hotel: 'Sapa Lodge' });
    // No check-out time saved: none is made up.
    expect(shown(list, '2027-02-20T02:00:00Z')).toMatchObject({ hotelLabel: 'CHECK OUT TODAY', hotel: 'Sapa Lodge' });
    expect(shown(list, '2027-02-20T18:00:00Z').name).toBe('Trip finished');
  });

  it('keeps the timeline in order and without repeats', () => {
    const list = at('2027-02-05T17:00:00Z');
    expect(list.map((e) => e.at)).toEqual([...list.map((e) => e.at)].sort());
    list.slice(1).forEach((e, i) => expect(e.props).not.toEqual(list[i].props));
    expect(list.length).toBeLessThanOrEqual(90);
  });

  it('follows the running trip, else the next one', () => {
    const later = { ...trip, id: 't2', exact_start_date: '2027-06-01', exact_end_date: '2027-06-10' };
    expect(widgetTrip([later, trip], '2027-02-17')?.id).toBe('t1');
    expect(widgetTrip([later, trip], '2027-03-01')?.id).toBe('t2');
    expect(widgetTrip([{ ...later, archived_at: 'x' }, trip], '2027-03-01')).toBeNull();
  });
});
