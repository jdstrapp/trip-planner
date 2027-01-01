import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/data/supabase/client', () => ({ supabase: {} }));

import type { Entry } from '../src/data/models';
import type { Briefing, TripAlert } from '../src/data/alerts';
import { pushData, widgetMarks } from '../src/domain/alertMarks';
import { legsWanted, markTimeline, widgetTimeline, widgetTrip } from '../src/domain/widget';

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
    expect(shown(list, '2027-02-17T12:30:00Z')).toMatchObject({ name: 'Nothing more planned' });
  });

  it('measures from the closer hotel on a travel day (change request 111)', () => {
    const view = entry('View', { start_at: '2027-02-18T08:00:00Z', start_time_zone: VN, latitude: 22.34, longitude: 105.85, pin_status: 'verified' }); // 15:00 on the 18th, near Sapa Lodge
    const list = widgetTimeline({ trip, entries: [...entries, view], now: new Date('2027-02-18T01:00:00Z'), format: '24h', units: 'km', zoneOn });
    expect(list[0].props).toMatchObject({ name: 'View', detail: '1.1 km from your hotel' });
  });

  it('shows your own leaving time before the check-out rule (change request 110)', () => {
    const early = { ...stay('Old Quarter', '2027-02-16', 2, '11:00:00'), end_at: '2027-02-17T23:00:00Z', end_time_zone: VN }; // 06:00
    const list = widgetTimeline({ trip, entries: [early], now: new Date('2027-02-17T18:00:00Z'), format: '24h', units: 'km', zoneOn });
    expect(list[0].props.hotelLabel).toBe('LEAVE 06:00');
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

describe('leave by, marks and the next event (change request 88)', () => {
  const dawn = new Date('2027-02-16T22:00:00Z'); // 05:00 on the 17th
  const cafe = entry('Cafe', { start_at: '2027-02-17T04:00:00Z', start_time_zone: VN, latitude: 21.05, longitude: 105.85, pin_status: 'verified' }); // 11:00
  const make = (over: Partial<Parameters<typeof widgetTimeline>[0]> = {}) => widgetTimeline({ trip, entries: [...entries, cafe], now: dawn, format: '24h', units: 'km', zoneOn, ...over });

  it('asks for the way from the hotel, then from the plan before', () => {
    const w = legsWanted([...entries, cafe], dawn);
    expect(w.map((x) => [x.id, x.from.lat, x.to.lat])).toEqual([['Museum', 21.03, 21.04], ['Cafe', 21.04, 21.05]]); // Dinner has no place
    // After a journey, or two days ahead, nothing is asked.
    expect(legsWanted([flight, { ...cafe, start_at: '2027-02-15T20:00:00Z', start_time_zone: 'America/Toronto' }], new Date('2027-02-15T12:00:00Z'))).toEqual([]);
    expect(legsWanted([...entries, cafe], new Date('2027-02-10T00:00:00Z'))).toEqual([]);
  });

  it('works out leave by from the travel time and 5 minutes in hand', () => {
    const list = make({ legs: { Museum: { mode: 'walk', minutes: 17.2 } } });
    expect(shown(list, '2027-02-17T01:00:00Z').leave).toBe('Leave by 08:37 · 18 min walk');
    expect(shown(list, '2027-02-17T03:00:00Z')).toMatchObject({ name: 'Cafe', leave: '' });
  });

  it("goes on to tomorrow's first event, and to a day without a time", () => {
    const days = [{ id: 'd19', date: '2027-02-19' }, { id: 'd17', date: '2027-02-17' }] as never;
    const market = entry('Market', { day_id: 'd19' });
    const walk = entry('Walk', { day_id: 'd17' });
    const list = make({ entries: [...entries, market, walk], days });
    expect(shown(list, '2027-02-17T03:00:00Z').name).toBe('Dinner');
    expect(shown(list, '2027-02-17T12:30:00Z')).toMatchObject({ when: 'TODAY', name: 'Walk' });
    expect(shown(list, '2027-02-17T17:30:00Z')).toMatchObject({ when: 'TOMORROW', name: 'Market' });
    const early = entry('Bus', { start_at: '2027-02-18T00:00:00Z', start_time_zone: VN });
    expect(shown(make({ entries: [...entries, early, walk], days }), '2027-02-17T12:30:00Z')).toMatchObject({ when: 'TOMORROW 07:00', name: 'Bus' });
  });

  it('gives times with am/pm (change request 91)', () => {
    const list = make({ format: '12h', legs: { [cafe.id]: { mode: 'walk', minutes: 18 } } });
    expect(list.some((x) => / \d{1,2}:\d{2} (AM|PM)$/.test(x.props.when))).toBe(true);
    expect(list.find((x) => x.props.leave)?.props.leave).toMatch(/^Leave by \d{1,2}:\d{2} (am|pm) · 18 min walk$/);
    expect(list[0].props.journalUrl).toMatch(/\?open=journal$/);
  });
  it('marks alerts, and a briefing until its day ends', () => {
    const list = make({ alerts: 2, briefingUntil: '2027-02-17' });
    expect(shown(list, '2027-02-17T01:00:00Z')).toMatchObject({ alerts: 2, briefing: true, alertsUrl: 'tripplanner:///trip/t1?open=alerts', hereUrl: 'tripplanner:///trip/t1?open=here' });
    expect(shown(list, '2027-02-17T18:00:00Z')).toMatchObject({ alerts: 2, briefing: false });
  });

  it('marks the saved widget when a notification arrives', () => {
    const list = make();
    const marked = markTimeline(list, 'alert', 't1', dawn);
    expect(marked.slice(0, -1).every((e) => e.props.alerts === 1)).toBe(true);
    expect(marked.pop()!.props).toMatchObject({ name: 'Trip finished', alerts: 0 });
    expect(markTimeline(list, 'briefing', 't1', dawn)[0].props.briefing).toBe(true);
    expect(markTimeline(list, 'briefing', 't1', dawn).pop()!.props.briefing).toBe(false);
    expect(markTimeline(list, 'alert', 'other', dawn)).toEqual(list);
    expect(markTimeline(list, 'test', 't1', dawn)).toEqual(list);
  });

  it('reads the notification however Expo passes it', () => {
    const d = { type: 'alert', trip_id: 't1', id: 'x' };
    for (const v of [d, { body: d }, { dataString: JSON.stringify(d) }, { dataString: JSON.stringify({ body: d }) }, { body: JSON.stringify(d) }]) expect(pushData(v)).toEqual({ type: 'alert', trip_id: 't1' });
    expect(pushData({ body: 'hello' })).toEqual({ type: undefined, trip_id: undefined });
  });

  it('counts urgent alerts and only a briefing not opened yet', () => {
    const b = { id: 'b1', kind: 'daily', for_date: '2027-02-17', status: 'ready', dismissed_at: null } as Briefing;
    const a = (severity: string) => ({ severity, dismissed_at: null, ends_at: null }) as TripAlert;
    expect(widgetMarks([b], [a('warning'), a('information')], '2027-02-17', null)).toEqual({ alerts: 1, briefingUntil: '2027-02-17', briefingId: 'b1' });
    expect(widgetMarks([b], [], '2027-02-17', 'b1').briefingUntil).toBeNull();
    expect(widgetMarks([{ ...b, status: 'writing' }], undefined, '2027-02-17', null)).toEqual({ alerts: 0, briefingUntil: null, briefingId: null });
  });
});
