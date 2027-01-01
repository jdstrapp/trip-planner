import { describe, expect, it } from 'vitest';

import type { BEntry, BTrip } from '../src/domain/briefing';
import { checkAgain, cleanNews, instantOf, newsDue, newsKey, newsStep, occasions, sameStory, touchedBy, touchedText, whereNow, type KnownAlert, type NewsItem } from '../supabase/functions/alerts/news';

const VN = 'Asia/Ho_Chi_Minh';
const trip: BTrip = { name: 'Test', exact_start_date: '2027-02-15', exact_end_date: '2027-02-25', home_time_zone: 'America/Toronto' };
const base: BEntry & { day_id?: string | null } = {
  id: 'x', title: 'X', type: 'Sight', stage: 'planned', booking_status: 'not_needed', start_at: null, start_time_zone: null, archived_at: null, parent_entry_id: null,
  custom_metadata: {}, latitude: null, longitude: null, stay: null, transport: null, booking: null, payments: [], deadlines: [],
};
const hotel = { ...base, id: 'h', title: 'Hotel', latitude: 21.03, longitude: 105.85, start_time_zone: VN, stay: { check_in_day: '2027-02-16', check_in_time: null, nights: 3, check_out_time: null, accommodation_name: 'Old Quarter Hotel' } };
const opera = { ...base, id: 'o', title: 'Opera House', latitude: 21.0245, longitude: 105.857, start_at: '2027-02-18T07:00:00Z', start_time_zone: VN }; // 14:00
const museum = { ...base, id: 'm', title: 'Museum', latitude: 21.024, longitude: 105.84, day_id: 'd18' };
const transport = (mode: string, at: string, zone: string, number: string | null) => ({ transport_mode: mode, origin: 'A', destination: 'B', departure_at: at, departure_time_zone: zone, arrival_at: null, arrival_time_zone: null, provider_number: number });
const train = { ...base, id: 't', title: 'Train to Lao Cai', type: 'Transport', transport: transport('train', '2027-02-19T14:35:00Z', VN, 'SP3') }; // 21:35
const flight = { ...base, id: 'f', title: 'Flight to Hanoi', type: 'Transport', transport: transport('flight', '2027-02-15T15:00:00Z', 'America/Toronto', 'AC 9') };
const idea = { ...base, id: 'i', title: 'Idea', stage: 'idea', latitude: 21.03, longitude: 105.85, start_at: '2027-02-18T07:00:00Z', start_time_zone: VN };
const entries = [hotel, opera, museum, train, flight, idea];
const places = [{ id: 'p1', name: 'Hanoi', country: 'Vietnam' }, { id: 'p2', name: 'Taipei', country: 'Taiwan' }];
const days = Array.from({ length: 11 }, (_, n) => ({ id: `d${15 + n}`, date: `2027-02-${15 + n}`, place_id: n < 5 ? 'p1' : 'p2' }));
const now = new Date('2027-02-15T11:00:00Z');
const all = occasions(trip, entries, days, places, now, '2027-02-15');

const outlet = (n: number) => ({ name: `Outlet ${n}`, url: `https://news${n}.example.com/a` });
const protest: NewsItem = {
  category: 'protest', status: 'on', title: 'March from the Opera House', summary: 's', known_key: null, scope: 'point', country: 'Vietnam', points: [{ lat: 21.0243, lng: 105.8575 }],
  modes: [], airlines: [], from_date: '2027-02-18', to_date: '2027-02-18', from_time: '13:00', to_time: '16:00', sources: [outlet(1), outlet(2)],
};
const strike: NewsItem = { ...protest, category: 'strike', title: 'Rail strike', scope: 'country', points: [], modes: ['train'], from_date: '2027-02-19', to_date: '2027-02-20', from_time: null, to_time: null };
const ids = (i: NewsItem) => touchedBy(i, all).map((o) => o.entryId).sort();

describe('strikes and protests at the trip’s places and times', () => {
  it('reads planned stays, journeys and dated entries, not ideas or what is over', () => {
    expect(all.map((o) => o.entryId).sort()).toEqual(['f', 'h', 'm', 'o', 't']);
    expect(occasions(trip, entries, days, places, new Date('2027-02-18T11:00:00Z'), '2027-02-18').map((o) => o.entryId).sort()).toEqual(['h', 'm', 't']);
  });

  it('matches a protest by place (2 km) and by time where both have one', () => {
    expect(ids(protest)).toEqual(['h', 'm', 'o']);
    expect(ids({ ...protest, from_time: '19:00', to_time: '21:00' })).toEqual(['h', 'm']); // the 14:00 visit is over
    expect(ids({ ...protest, from_date: '2027-02-21', to_date: '2027-02-21' })).toEqual([]);
    expect(ids({ ...protest, points: [{ lat: 21.1, lng: 105.85 }] })).toEqual([]);
  });

  it('matches a strike by what it stops, the date and the country', () => {
    expect(ids(strike)).toEqual(['t']);
    expect(ids({ ...strike, country: 'Thailand' })).toEqual([]);
    expect(ids({ ...strike, modes: ['ferry'] })).toEqual([]);
    expect(ids({ ...strike, from_date: '2027-02-21', to_date: '2027-02-21' })).toEqual([]);
    expect(ids({ ...strike, modes: ['general'], from_date: '2027-02-18', to_date: '2027-02-18' })).toEqual(['h', 'm', 'o']);
  });

  it('matches a city strike near a stay of that date, also for a journey without a pin', () => {
    const city: NewsItem = { ...strike, scope: 'city', points: [{ lat: 21.02, lng: 105.84 }] };
    expect(ids(city)).toEqual(['t']);
    expect(ids({ ...city, points: [{ lat: 10.77, lng: 106.7 }] })).toEqual([]);
  });

  it('matches a flight strike at home, only for the airline named', () => {
    const air: NewsItem = { ...strike, country: 'Canada', modes: ['flight'], airlines: ['AC'], from_date: '2027-02-15', to_date: '2027-02-15' };
    expect(ids(air)).toEqual(['f']);
    expect(ids({ ...air, airlines: ['WS'] })).toEqual([]);
    expect(ids({ ...air, airlines: [] })).toEqual(['f']);
  });

  it('names the plans it touches', () => {
    expect(touchedText(touchedBy(strike, all))).toBe('Train to Lao Cai, Feb 19 at 21:35');
  });
});

describe('what a strike or protest does', () => {
  const known = (over: Partial<KnownAlert> = {}): KnownAlert => ({ id: 'k', source_key: 'key', category: 'protest', severity: 'information', title: 'March', starts_at: '2027-02-18T06:00:00Z', ends_at: '2027-02-18T09:00:00Z', latitude: 21.024, longitude: 105.857, ...over });
  const single = { ...protest, sources: [outlet(1)] };

  it('warns and notifies once two outlets or an official source report it', () => {
    expect(newsStep(protest, 2, null)).toMatchObject({ action: 'save', push: true, severity: 'warning', confirmed: true });
    expect(newsStep({ ...protest, sources: [{ name: 'Police', url: 'https://police.gov.vn/x' }] }, 1, null)).toMatchObject({ push: true, official: true });
    expect(newsStep(single, 2, null)).toMatchObject({ action: 'save', push: false, severity: 'information', confirmed: false });
  });

  it('leaves what does not touch the itinerary to the briefings', () => {
    expect(newsStep(protest, 0, null).action).toBe('skip');
  });

  it('raises an unconfirmed one when confirmed, and notifies only once', () => {
    expect(newsStep(protest, 1, known())).toMatchObject({ action: 'raise', push: true, severity: 'warning' });
    expect(newsStep(protest, 1, known({ severity: 'warning' }))).toMatchObject({ action: 'update', push: false, severity: 'warning' });
    expect(newsStep(single, 1, known({ severity: 'warning' })).action).toBe('skip');
  });

  it('says when it is called off, once, and only for one already shown', () => {
    const off = { ...protest, status: 'called_off' as const };
    expect(newsStep(off, 1, null).action).toBe('skip');
    expect(newsStep(off, 1, known({ severity: 'warning' }))).toMatchObject({ action: 'call_off', push: true });
    expect(newsStep(off, 1, known({ title: 'Called off: March' })).action).toBe('skip');
  });

  it('recognises the same story by key, or by kind, dates and place', () => {
    expect(sameStory({ ...protest, known_key: 'key' }, [known()])?.id).toBe('k');
    expect(sameStory(protest, [known()])?.id).toBe('k');
    expect(sameStory(protest, [known({ category: 'strike' })])).toBeNull();
    expect(sameStory(strike, [known({ category: 'strike', source_key: newsKey(strike), latitude: null, longitude: null })])?.id).toBe('k');
    expect(newsKey(strike)).toBe('strike:2027-02-19:vietnam:train');
  });

  it('drops malformed answers', () => {
    expect(cleanNews([{ ...protest, from_date: 'soon' }, { ...protest, sources: [] }, { ...protest, sources: [{ name: 'x', url: 'javascript:1' }] }])).toEqual([]);
    expect(cleanNews([{ ...protest, to_date: 'x', from_time: '25:00', points: [{ lat: 0, lng: 0 }] }])[0]).toMatchObject({ to_date: '2027-02-18', from_time: null, points: [] });
  });
});

describe('when to look', () => {
  it('looks at 06:00, 12:00 and 18:00 where the owner is, never at night', () => {
    const here = (hour: number) => ({ date: '2027-02-17', hour, zone: VN });
    expect(newsDue(here(5), null)).toBe(false);
    expect(newsDue(here(6), null)).toBe(true);
    expect(newsDue(here(23), null)).toBe(false);
    expect(newsDue(here(11), '2027-02-16T23:05:00Z')).toBe(false); // looked at 06:05
    expect(newsDue(here(12), '2027-02-16T23:05:00Z')).toBe(true);
    expect(newsDue(here(6), '2027-02-16T11:05:00Z')).toBe(true); // last looked at 18:05 the day before
  });

  it('uses home before the trip and the local zone during it', () => {
    expect(whereNow(trip, entries, new Date('2027-02-14T17:00:00Z'))).toMatchObject({ date: '2027-02-14', hour: 12, zone: 'America/Toronto' });
    expect(whereNow(trip, entries, new Date('2027-02-18T00:10:00Z'))).toMatchObject({ date: '2027-02-18', hour: 7, minute: 10, zone: VN });
  });

  it('turns a local time into an instant, across a clock change', () => {
    expect(instantOf('2027-02-18', '14:00', VN)).toBe('2027-02-18T07:00:00.000Z');
    expect(instantOf('2027-07-01', '09:00', 'America/Toronto')).toBe('2027-07-01T13:00:00.000Z');
  });
});

describe('Check for alerts by hand (change request 102)', () => {
  it('searches again only after the wait', () => {
    const at = new Date('2027-02-15T12:00:00Z');
    expect(checkAgain(null, at, 60)).toBe(true);
    expect(checkAgain('2027-02-15T11:00:00Z', at, 60)).toBe(true);
    expect(checkAgain('2027-02-15T11:01:00Z', at, 60)).toBe(false);
  });
});
