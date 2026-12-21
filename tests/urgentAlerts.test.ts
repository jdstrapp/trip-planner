import { describe, expect, it } from 'vitest';

import type { BEntry } from '../src/domain/briefing';
import { adviceChanges, adviceFor, affected, affectedText, deadTokens, gdacsItems, pushesFor, pushMessages, usgsItems, watchPoints } from '../supabase/functions/alerts/logic';

const base: BEntry = {
  id: 'x',
  title: 'X',
  type: 'Sight',
  stage: 'planned',
  booking_status: 'not_needed',
  start_at: null,
  start_time_zone: null,
  archived_at: null,
  parent_entry_id: null,
  custom_metadata: {},
  latitude: null,
  longitude: null,
  stay: null,
  transport: null,
  booking: null,
  payments: [],
  deadlines: [],
};
const hotel: BEntry = {
  ...base,
  id: 'h',
  title: 'Hotel',
  latitude: 21.03,
  longitude: 105.85,
  stay: { check_in_day: '2027-02-16', check_in_time: null, nights: 3, check_out_time: null, accommodation_name: 'Hanoi Old Quarter Hotel' },
};
const tour: BEntry = { ...base, id: 't', title: 'Ha Long cruise', latitude: 20.91, longitude: 107.18, start_at: '2027-02-20T01:00:00Z', start_time_zone: 'Asia/Ho_Chi_Minh' };
const idea: BEntry = { ...base, id: 'i', title: 'Idea', stage: 'idea', latitude: 21.03, longitude: 105.85, start_at: '2027-02-17T01:00:00Z', start_time_zone: 'Asia/Ho_Chi_Minh' };

const usgs = {
  features: [
    { id: 'us1', geometry: { coordinates: [105.9, 21.1, 10] }, properties: { mag: 5.6, place: '20 km NE of Hanoi, Vietnam', time: Date.parse('2027-02-17T03:00:00Z'), url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us1', tsunami: 0 } },
    { id: 'us2', geometry: { coordinates: [130.4, -5.0, 10] }, properties: { mag: 6.1, place: 'Banda Sea', time: Date.parse('2027-02-17T03:00:00Z'), url: 'https://earthquake.usgs.gov/x', tsunami: 0 } },
  ],
};

const gdacs = `<rss><channel>
<item><title>Orange tropical cyclone KAI-TAK-27</title><link>http://www.gdacs.org/report.aspx?eventtype=TC&amp;eventid=1</link>
<gdacs:fromdate>Wed, 17 Feb 2027 00:00:00 GMT</gdacs:fromdate><gdacs:todate>Fri, 19 Feb 2027 00:00:00 GMT</gdacs:todate>
<gdacs:iscurrent>true</gdacs:iscurrent><gdacs:eventtype>TC</gdacs:eventtype><gdacs:alertlevel>Orange</gdacs:alertlevel>
<gdacs:eventid>1</gdacs:eventid><gdacs:episodeid>3</gdacs:episodeid><geo:Point><geo:lat>20.5</geo:lat><geo:long>107.5</geo:long></geo:Point></item>
<item><title>Green drought</title><gdacs:eventtype>DR</gdacs:eventtype><gdacs:alertlevel>Green</gdacs:alertlevel><gdacs:fromdate>Wed, 17 Feb 2027 00:00:00 GMT</gdacs:fromdate><gdacs:todate>Wed, 17 Feb 2027 00:00:00 GMT</gdacs:todate><geo:Point><geo:lat>21</geo:lat><geo:long>105</geo:long></geo:Point></item>
</channel></rss>`;

describe('official feeds', () => {
  it('reads USGS earthquakes with a radius and severity by magnitude', () => {
    const items = usgsItems(usgs);
    expect(items[0]).toMatchObject({ source: 'usgs', key: 'us1', severity: 'advisory', radius: 150_000, title: 'Magnitude 5.6 earthquake: 20 km NE of Hanoi, Vietnam' });
    expect(items[1].severity).toBe('warning');
  });

  it('reads GDACS alerts and leaves out drought', () => {
    const items = gdacsItems(gdacs);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ source: 'gdacs', key: 'TC1-Orange', category: 'weather', severity: 'advisory', url: 'http://www.gdacs.org/report.aspx?eventtype=TC&eventid=1' });
  });
});

describe('matching to the trip (code, never AI)', () => {
  const points = watchPoints([hotel, tour, idea]);

  it('watches only planned entries with a position, over their dates', () => {
    expect(points.map((p) => [p.entryId, p.first, p.last])).toEqual([
      ['h', '2027-02-16', '2027-02-19'],
      ['t', '2027-02-20', '2027-02-20'],
    ]);
  });

  it('names the entries an item touches by distance and date', () => {
    const [near, far] = usgsItems(usgs);
    // Magnitude 5.6: 150 km. The cruise on Feb 20 is 134 km away and within 3 days, so it counts too.
    expect(affected(near, points, '2027-02-17').map((p) => p.entryId)).toEqual(['h', 't']);
    // Seen on Feb 21, after both: nothing left to affect.
    expect(affected(near, points, '2027-02-21')).toEqual([]);
    expect(affected(far, points, '2027-02-17')).toEqual([]);
    // The cyclone is 300 km wide: the hotel (Feb 16 to 19) and the cruise on Feb 20, within 3 days after it ends.
    const storm = gdacsItems(gdacs)[0];
    const hit = affected(storm, points, '2027-02-17');
    expect(hit.map((p) => p.entryId)).toEqual(['h', 't']);
    expect(affectedText(hit)).toBe('Hanoi Old Quarter Hotel, Feb 16 to Feb 19; Ha Long cruise, Feb 20');
  });

  it('pushes only warnings and advisories that touch a planned entry', () => {
    expect(pushesFor('advisory', 1)).toBe(true);
    expect(pushesFor('information', 3)).toBe(false);
    expect(pushesFor('warning', 0)).toBe(false);
  });
});

describe("Canada's travel advice", () => {
  const feed = {
    data: {
      VN: { 'country-iso': 'VN', 'country-eng': 'Vietnam', 'advisory-state': 1, 'has-regional-advisory': 0, 'recent-updates-type': 'Editorial change', 'date-published': { date: '2027-02-10 10:00:00' }, eng: { name: 'Vietnam', 'url-slug': 'vietnam', 'advisory-text': 'Exercise a high degree of caution' } },
      TW: { 'country-iso': 'TW', 'country-eng': 'Taiwan', 'advisory-state': 0, 'has-regional-advisory': 0, 'recent-updates-type': 'Health', 'date-published': { date: '2027-02-11 10:00:00' }, eng: { name: 'Taiwan', 'url-slug': 'taiwan', 'advisory-text': 'Exercise normal security precautions' } },
      FR: { 'country-iso': 'FR', 'country-eng': 'France', 'advisory-state': 1, eng: { name: 'France' } },
    },
  };

  it("finds the trip's countries by name", () => {
    expect(adviceFor(feed, ['Viet Nam', 'Taiwan']).map((a) => a.iso)).toEqual(['VN', 'TW']);
  });

  it('alerts on a new level, lists other updates, and stays quiet the first time', () => {
    const now = adviceFor(feed, ['Vietnam', 'Taiwan']);
    expect(adviceChanges(now, {})).toEqual([]);
    const changes = adviceChanges(now, {
      VN: { level: 0, regional: false, updated: '2027-01-01 10:00:00' },
      TW: { level: 0, regional: false, updated: '2027-01-05 10:00:00' },
    });
    expect(changes.map((c) => [c.advice.iso, c.kind])).toEqual([
      ['VN', 'level'],
      ['TW', 'update'],
    ]);
  });
});

describe('push messages', () => {
  it('builds one message per phone and forgets phones Expo no longer knows', () => {
    expect(pushMessages(['a', 'b'], 'T', 'B', { type: 'test' })).toHaveLength(2);
    expect(deadTokens(['a', 'b'], { data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] })).toEqual(['b']);
  });
});
