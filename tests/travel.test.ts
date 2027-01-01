import { describe, expect, it } from 'vitest';

import type { Entry, TripDay } from '../src/data/models';
import {
  bufferMinutes,
  chipMatches,
  dayOfTrip,
  distanceLabel,
  distanceOrigin,
  leaveBy,
  nearbySearchUrl,
  openStatus,
  panelRows,
  pickDay,
  rideApps,
  emptyMessage,
  closingAlert,
  hoursText,
  directionsApps,
  modeForDistance,
  takeMePhrase,
  fitPoints,
  shortDuration,
  spokenAddress,
  toggleChip,
  tripMatches,
  weeksOf,
  dayHotel,
  dayHotels,
  originFor,
  otherDate,
  dayHotelRows,
  dayJourneys,
  MEDICAL,
  NEARBY,
} from '../src/features/travel/travel';

// Made-up test trip (not the owner's real plans): Lisbon May 1–3, 2030.
const days: TripDay[] = ['2030-05-02', '2030-05-01', '2030-05-03'].map((date) => ({ id: `d-${date}`, trip_id: 't1', date, place_id: 'lis', night_covered: true }));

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

describe('which day the map shows', () => {
  it('is today during the trip, the first day before it and the last day after', () => {
    expect(pickDay(days, '2030-05-02')?.date).toBe('2030-05-02');
    expect(pickDay(days, '2030-04-01')?.date).toBe('2030-05-01');
    expect(pickDay(days, '2030-06-01')?.date).toBe('2030-05-03');
    expect(pickDay([], '2030-05-02')).toBeNull();
  });
  it('says which day of the trip it is', () => {
    expect(dayOfTrip(days, days[0])).toBe('Day 2 of 3');
  });
});

describe('open now', () => {
  const hours = (periods: { day: number; open: string; close: string }[]) => ({ periods, source: 'google' as const, at: '' });
  // Friday = 5.
  const lunchDinner = hours([
    { day: 5, open: '10:00', close: '14:00' },
    { day: 5, open: '17:00', close: '22:00' },
  ]);
  it('reads the current opening', () => {
    expect(openStatus(lunchDinner, 5, '09:00')).toBe('Opens 10:00');
    expect(openStatus(lunchDinner, 5, '12:00')).toBe('Open until 14:00');
    expect(openStatus(lunchDinner, 5, '15:00')).toBe('Opens 17:00');
    expect(openStatus(lunchDinner, 5, '23:00')).toBe('Closed now');
    expect(openStatus(lunchDinner, 6, '12:00')).toBe('Closed today');
  });
  it('handles openings past midnight and unknown hours', () => {
    const late = hours([{ day: 5, open: '18:00', close: '02:00' }]);
    expect(openStatus(late, 5, '23:30')).toBe('Open until 02:00');
    expect(openStatus(late, 6, '01:00')).toBe('Open until 02:00');
    expect(openStatus(hours([{ day: 5, open: '00:00', close: '24:00' }]), 5, '03:00')).toBe('Open 24 hours');
    expect(openStatus(null, 5, '12:00')).toBeNull();
    expect(openStatus({ periods: null, source: 'google', at: '' }, 5, '12:00')).toBeNull();
  });
});

describe('leave by', () => {
  it('is the start less the travel time and the buffer', () => {
    expect(leaveBy('12:30', 12, 5)).toBe('12:13');
    expect(leaveBy('09:00', 30.2, 120)).toBe('06:29');
    expect(leaveBy('00:10', 20, 5)).toBeNull();
  });
  it('keeps more time in hand for flights and trains', () => {
    expect(bufferMinutes(entry({ transport: { transport_mode: 'flight' } as Entry['transport'] }))).toBe(180);
    const fly = (from: string, to: string, meta = {}) => bufferMinutes(entry({ custom_metadata: meta, transport: { transport_mode: 'flight', departure_time_zone: from, arrival_time_zone: to } as Entry['transport'] }));
    expect(fly('Asia/Taipei', 'Asia/Ho_Chi_Minh')).toBe(180);
    // Within one country, even across time zones.
    expect(fly('America/Toronto', 'America/Vancouver')).toBe(120);
    expect(fly('Asia/Taipei', 'Asia/Ho_Chi_Minh', { airport_minutes: 90 })).toBe(90);
    expect(bufferMinutes(entry({ transport: { transport_mode: 'train' } as Entry['transport'] }))).toBe(20);
    expect(bufferMinutes(entry({ type: 'Restaurants' }))).toBe(5);
  });
});

describe('distances', () => {
  const hotel = { lat: 38.71, lng: -9.14 };
  it("measures from you in the place, else from tonight's hotel", () => {
    expect(distanceOrigin({ lat: 38.72, lng: -9.13 }, hotel, null)).toEqual({ at: { lat: 38.72, lng: -9.13 }, fromHotel: false });
    expect(distanceOrigin({ lat: 43.65, lng: -79.38 }, hotel, null)).toEqual({ at: hotel, fromHotel: true });
    expect(distanceOrigin(null, hotel, null)).toEqual({ at: hotel, fromHotel: true });
  });
  it('reads distances simply', () => {
    expect(distanceLabel(318)).toBe('320 m');
    expect(distanceLabel(1234)).toBe('1.2 km');
    expect(distanceLabel(14_400)).toBe('14 km');
    expect(distanceLabel(null)).toBe('');
  });
});

describe('the panel', () => {
  // Lisbon is UTC+1 in May.
  const day = days[1]; // May 1
  const at = (lat: number, lng: number) => ({ latitude: lat, longitude: lng });
  const lunch = entry({ title: 'Lunch', type: 'Restaurants', booking_status: 'booked', start_at: '2030-05-01T11:30:00Z', start_time_zone: 'Europe/Lisbon', ...at(38.711, -9.14) });
  const museum = entry({ title: 'Museum', start_at: '2030-05-01T14:00:00Z', start_time_zone: 'Europe/Lisbon', ...at(38.72, -9.14) });
  const hotel = entry({
    title: 'Hotel',
    type: 'Stay',
    ...at(38.71, -9.14),
    stay: {
      check_in_day: '2030-05-01',
      check_in_time: null,
      nights: 2,
      check_out_time: null,
      accommodation_name: null,
      place_name: 'Lisbon',
      country: null,
      breakfast_included: false,
    },
  });
  const cafe = entry({ title: 'Café', type: 'Cafés and treats', stage: 'idea', place_id: 'lis', ...at(38.7105, -9.14) });
  const shop = entry({ title: 'Shop', type: 'Shopping', stage: 'shortlisted', place_id: 'lis', ...at(38.75, -9.14) });
  const elsewhere = entry({ title: 'Porto bar', stage: 'idea', place_id: 'opo' });
  const all = [lunch, museum, hotel, cafe, shop, elsewhere];
  const origin = { lat: 38.71, lng: -9.14 };

  it('puts the hotel first, then the timed entries, the starred nearest first, then the rest (change requests 47, 50 and 112)', () => {
    const rows = panelRows({ day, entries: all, originOf: () => origin, isToday: true, nowTime: '10:00', chips: [] });
    expect(rows.map((r) => [r.entry.title, r.role, r.group])).toEqual([
      ['Hotel', 'hotel', 'top'],
      ['Lunch', 'next', 'starred'],
      ['Museum', 'near', 'starred'],
      ['Shop', 'near', 'starred'],
      ['Café', 'near', 'other'],
    ]);
    expect(rows[1]).toMatchObject({ time: '12:30', fixed: true });
    expect(rows[2]).toMatchObject({ time: '15:00', fixed: false });
  });

  it('keeps the hotel whatever the chips (change request 47)', () => {
    expect(panelRows({ day, entries: all, originOf: () => origin, isToday: true, nowTime: '10:00', chips: ['shops'] }).map((r) => r.entry.title)).toEqual(['Hotel', 'Shop']);
  });

  it('moves on to the next entry once one has started', () => {
    const rows = panelRows({ day, entries: all, originOf: () => origin, isToday: true, nowTime: '13:00', chips: [] });
    // The day stays in time order (change request 112).
    expect(rows.slice(1, 3).map((r) => [r.entry.title, r.role])).toEqual([
      ['Lunch', 'near'],
      ['Museum', 'next'],
    ]);
  });

  it('keeps the timed stops in time order, and the other places below them (change request 112)', () => {
    const timed = (title: string, utc: string, lat: number, over = {}) => entry({ title, start_at: utc, start_time_zone: 'Europe/Lisbon', ...at(lat, -9.14), ...over });
    const early = timed('Early but far', '2030-05-01T09:00:00Z', 38.8);
    const late = timed('Late but close', '2030-05-01T18:00:00Z', 38.7101);
    const maybe = timed('Shortlisted at 4 pm', '2030-05-01T15:00:00Z', 38.73, { stage: 'shortlisted' });
    const ride = entry({ title: 'Ride', type: 'Getting around', transport: { transport_mode: 'ride', departure_at: '2030-05-01T16:00:00Z', departure_time_zone: 'Europe/Lisbon' } as Entry['transport'] });
    const tomorrow = timed('Tomorrow', '2030-05-02T11:00:00Z', 38.7102, { place_id: 'lis' });
    const rows = panelRows({ day, entries: [late, ...all, maybe, ride, tomorrow, early], originOf: () => origin, isToday: false, nowTime: '23:00', chips: [] });
    expect(rows.map((r) => r.entry.title)).toEqual(['Hotel', 'Early but far', 'Lunch', 'Museum', 'Shortlisted at 4 pm', 'Ride', 'Late but close', 'Tomorrow', 'Shop', 'Café']);
    expect(rows.filter((r) => r.role === 'next').map((r) => r.entry.title)).toEqual(['Early but far']);
    expect(otherDate(tomorrow, day, days)).toBe('2030-05-02');
    expect(otherDate(entry({ title: 'Day only', day_id: days[0].id }), day, days)).toBe(days[0].date);
    expect(otherDate(lunch, day, days)).toBeNull();
    expect(otherDate(shop, day, days)).toBeNull();
  });

  it("on another day, starts with that day's first entry", () => {
    const rows = panelRows({ day, entries: all, originOf: () => origin, isToday: false, nowTime: '23:00', chips: [] });
    expect(rows[1].entry.title).toBe('Lunch');
  });

  it('filters with the chips', () => {
    // One Food chip for restaurants and cafés (owner, Dec 18, 2026).
    expect(panelRows({ day, entries: all, originOf: () => origin, isToday: true, nowTime: '10:00', chips: ['food'] }).map((r) => r.entry.title)).toEqual(['Hotel', 'Lunch', 'Café']);
    expect(emptyMessage(['food'], false)).toBe('No food saved for this day.');
    expect(emptyMessage(['food', 'sights'], false)).toBe('No food or sights saved for this day.');
    expect(emptyMessage([], false)).toBe('Nothing saved for this day.');
    expect(emptyMessage([], true)).toBe('Nothing matches.');
    expect(chipMatches(['sights'], museum)).toBe(true);
    expect(chipMatches(['shops'], shop)).toBe(true);
    expect(chipMatches(['food'], shop)).toBe(false);
  });

  it('searches the whole trip (change request 43)', () => {
    expect(tripMatches(all, 'lunch').map((m) => m.entry.title)).toEqual(['Lunch']);
    expect(tripMatches(all, '   ')).toEqual([]);
  });

  it('turns chips on and off; none on shows everything (change request 38)', () => {
    expect(panelRows({ day, entries: all, originOf: () => origin, isToday: true, nowTime: '10:00', chips: ['food', 'sights'] }).length).toBeGreaterThanOrEqual(2);
    expect(chipMatches([], shop)).toBe(true);
    expect(toggleChip([], 'sights')).toEqual(['sights']);
    expect(toggleChip(['sights'], 'food')).toEqual(['food', 'sights']);
    expect(toggleChip(['food', 'sights'], 'food')).toEqual(['sights']);
  });
});

describe('getting there', () => {
  it('offers ride apps that work in the country', () => {
    const to = { lat: 10.77, lng: 106.7, name: 'Hotel' };
    expect(rideApps('Vietnam', to).map((r) => r.name)).toEqual(['Grab']);
    expect(rideApps('Taiwan', to).map((r) => r.name)).toEqual(['Uber']);
    expect(rideApps('China', to)).toEqual([]);
  });
  it('opens Google Maps, Apple Maps or Waze on the place, in the right mode', () => {
    const apps = directionsApps({ query: '93 Front St E, Toronto', lat: 43.6487, lng: -79.3716 }, 'walking');
    expect(apps.map((a) => a.name)).toEqual(['Google Maps', 'Apple Maps', 'Waze']);
    expect(apps[1].app).toBe('maps://?daddr=43.6487%2C-79.3716&dirflg=w');
    expect(apps[1].web).toBe('https://maps.apple.com/?daddr=43.6487%2C-79.3716&dirflg=w');
    expect(apps[2].web).toBe('https://waze.com/ul?ll=43.6487%2C-79.3716&navigate=yes');
    expect(directionsApps({ query: 'Little Italy, Toronto' }, 'transit')[2].app).toBe('waze://?q=Little%20Italy%2C%20Toronto&navigate=yes');
  });
  it('walks up to 1.5 km, else takes transit', () => {
    expect(modeForDistance(1200)).toBe('walking');
    expect(modeForDistance(1600)).toBe('transit');
    expect(modeForDistance(null)).toBe('transit');
  });
  it('has the driver phrase in the local language', () => {
    expect(takeMePhrase('vi')).toEqual({ text: 'Xin vui lòng đưa tôi đến', voice: 'vi-VN' });
    expect(takeMePhrase('zh-TW')?.voice).toBe('zh-TW');
    expect(takeMePhrase('zh-CN')?.voice).toBe('zh-CN');
    expect(takeMePhrase('xx')).toBeNull();
    expect(takeMePhrase(null)).toEqual({ text: 'Please take me to', voice: 'en-US' });
  });
  it('searches for medical help, cash and washrooms near you', () => {
    expect(nearbySearchUrl('ATM', { lat: 10.7769, lng: 106.7009 })).toBe('https://www.google.com/maps/search/?api=1&query=ATM%20near%2010.77690%2C106.70090');
  });
  it('opens cycling directions for Bike (change request 54)', () => {
    const [google, apple] = directionsApps({ query: 'Ben Thanh Market', lat: 10.772, lng: 106.698 }, 'bicycling');
    expect(google.app).toContain('directionsmode=bicycling');
    expect(google.web).toContain('travelmode=bicycling');
    expect(apple.app).toContain('dirflg=w');
  });
  it('offers Hospital, Clinic and Pharmacy as separate searches (change request 52)', () => {
    expect(NEARBY.find((x) => x.value === 'medical')?.choices).toBe(MEDICAL);
    expect(MEDICAL.map((m) => m.label)).toEqual(['Hospital', 'Clinic', 'Pharmacy']);
    expect(MEDICAL.map((m) => m.query)).toEqual(['hospital', 'medical clinic', 'pharmacy']);
  });
});

describe('fitPoints', () => {
  const hotel = { lat: 43.69, lng: -79.39 };
  const cn = { lat: 43.6426, lng: -79.3871 };
  const airport = { lat: 43.6777, lng: -79.6248 };
  const taipei = { lat: 25.03, lng: 121.56 };
  it('drops a far-off pin so the map stays on the city', () => {
    expect(fitPoints([hotel, cn, taipei], hotel)).toEqual([hotel, cn]);
    expect(fitPoints([cn, airport, taipei], null)).toEqual([cn, airport]);
  });
  it('keeps everything when nothing is near, and a single pin as it is', () => {
    expect(fitPoints([taipei, cn], { lat: 0, lng: 0 })).toEqual([taipei, cn]);
    expect(fitPoints([cn], hotel)).toEqual([cn]);
  });
});

describe('closing time in the directions box', () => {
  const hours = { periods: [{ day: 4, open: '10:00', close: '21:00' }], source: 'google' as const, at: '' };
  it('warns when it closes soon after you arrive, or is closed by then', () => {
    expect(closingAlert(hours, 4, '17:00', 20)).toEqual({ text: 'Open until 21:00', level: 'ok' });
    expect(closingAlert(hours, 4, '20:00', 25)).toEqual({ text: 'Closes 21:00 · 35 min after you arrive', level: 'soon' });
    expect(closingAlert(hours, 4, '20:50', 20)).toEqual({ text: 'Closed by the time you arrive', level: 'closed' });
    expect(closingAlert(hours, 4, '08:00', 20)).toEqual({ text: 'Closed by the time you arrive · opens 10:00', level: 'closed' });
    expect(closingAlert(hours, 5, '12:00', null)).toEqual({ text: 'Closed today', level: 'closed' });
    expect(closingAlert(null, 4, '12:00', 10)).toBeNull();
  });
  it("shows a day's hours", () => {
    expect(hoursText(hours, 4)).toBe('10:00–21:00');
    expect(hoursText(hours, 5)).toBe('Closed');
  });
});

describe('shortDuration', () => {
  it('keeps travel times to one short line', () => {
    expect(shortDuration(36)).toBe('36m');
    expect(shortDuration(63)).toBe('1h 03m');
    expect(shortDuration(198)).toBe('3h 18m');
    expect(shortDuration(120)).toBe('2h');
    expect(shortDuration(0)).toBe('0m');
  });
});

describe('spokenAddress (change request 44)', () => {
  it('stops at the city or town', () => {
    expect(spokenAddress('290 Bremner Blvd, Toronto, ON M5V 3L9, Canada')).toBe('290 Bremner Blvd, Toronto');
    expect(spokenAddress('Toronto, ON, Canada')).toBe('Toronto');
    expect(spokenAddress('29 Liễu Giai, Ngọc Khánh, Ba Đình, Hà Nội 100000, Việt Nam')).toBe('29 Liễu Giai, Ngọc Khánh, Ba Đình, Hà Nội');
    expect(spokenAddress('235 Dong Khoi, Ben Nghe, District 1, Ho Chi Minh City, Vietnam')).toBe('235 Dong Khoi, Ben Nghe, District 1, Ho Chi Minh City');
    expect(spokenAddress('No. 1, Songzhi Rd, Xinyi District, Taipei City, Taiwan 110')).toBe('No. 1, Songzhi Rd, Xinyi District, Taipei City');
    expect(spokenAddress('110台北市信義區松智路1號')).toBe('台北市信義區松智路1號');
    expect(spokenAddress('One George Street, #11-01, Singapore 049145')).toBe('One George Street, #11-01, Singapore');
  });
  it('speaks an address it cannot read whole', () => {
    expect(spokenAddress('Somewhere Lane, Smalltown')).toBe('Somewhere Lane, Smalltown');
    expect(spokenAddress('')).toBe('');
  });
});

describe('a travel day (change request 53)', () => {
  const day = days[0]; // May 2, Lisbon (UTC+1)
  const stay = (title: string, checkIn: string, nights: number) =>
    entry({
      title,
      type: 'Stay',
      latitude: 38.71,
      longitude: -9.14,
      stay: { check_in_day: checkIn, check_in_time: null, nights, check_out_time: null, accommodation_name: null, place_name: 'Lisbon', country: null, breakfast_included: false },
    });
  const lisbon = stay('Lisbon hotel', '2030-05-01', 1);
  const porto = stay('Porto hotel', '2030-05-02', 1);
  const journey = (title: string, mode: string, utc: string) =>
    entry({
      title,
      type: 'Getting around',
      transport: { transport_mode: mode, departure_at: utc, departure_time_zone: 'Europe/Lisbon' } as Entry['transport'],
    });
  const train = journey('Train to Porto', 'train', '2030-05-02T17:00:00Z'); // 18:00 local
  const flight = journey('Flight', 'flight', '2030-05-02T08:00:00Z'); // 09:00 local
  const ride = journey('Ride', 'ride', '2030-05-02T07:00:00Z');
  const all = [lisbon, porto, train, flight, ride];

  it('lists the flights, trains and ferries first, by time; rides are not among them', () => {
    expect(dayJourneys(day, all).map((j) => [j.entry.title, j.time])).toEqual([
      ['Flight', '09:00'],
      ['Train to Porto', '18:00'],
    ]);
    const rows = panelRows({ day, entries: all, originOf: () => null, isToday: true, nowTime: '07:00', chips: ['food'], today: day.date });
    expect(rows.slice(0, 4).map((r) => [r.entry.title, r.role, r.group])).toEqual([
      ['Lisbon hotel', 'checkout', 'top'],
      ['Flight', 'journey', 'top'],
      ['Train to Porto', 'journey', 'top'],
      ['Porto hotel', 'hotel', 'top'],
    ]);
  });

  it('shows both hotels on a travel day; on today the check-out goes once the first journey leaves (change request 69)', () => {
    const titles = (r: { checkout: Entry | null; tonight: Entry | null }) => [r.checkout?.title ?? null, r.tonight?.title ?? null];
    expect(titles(dayHotelRows(all, day, '2030-04-01', '10:00'))).toEqual(['Lisbon hotel', 'Porto hotel']); // a future day
    expect(titles(dayHotelRows(all, day, day.date, '08:59'))).toEqual(['Lisbon hotel', 'Porto hotel']);
    expect(titles(dayHotelRows(all, day, day.date, '09:00'))).toEqual([null, 'Porto hotel']);
    expect(titles(dayHotelRows([lisbon, porto], day, day.date, '08:00'))).toEqual([null, 'Porto hotel']); // no journey
    expect(titles(dayHotelRows([lisbon, flight], day, day.date, '08:00'))).toEqual(['Lisbon hotel', null]); // flying home
  });

  it('measures each stop from the closest of the two hotels (change request 111)', () => {
    const taipei = { ...stay('Taipei hotel', '2030-05-01', 1), latitude: 25.05, longitude: 121.51 };
    const saigon = { ...stay('Saigon hotel', '2030-05-02', 2), latitude: 10.772, longitude: 106.694 };
    const site = (title: string, utc: string, latitude: number, longitude: number) => entry({ title, type: 'Sites', stage: 'planned', start_at: utc, start_time_zone: 'Europe/Lisbon', latitude, longitude });
    const cathedral = site('Cathedral', '2030-05-02T14:00:00Z', 10.78, 106.699);
    const temple = site('Temple', '2030-05-02T05:00:00Z', 25.04, 121.5);
    const entries = [taipei, saigon, flight, cathedral, temple];
    const pins = dayHotels(entries, day).map((e) => ({ lat: e.latitude!, lng: e.longitude! }));
    expect(dayHotels(entries, day).map((e) => e.title)).toEqual(['Taipei hotel', 'Saigon hotel']);
    expect(dayHotels([saigon], { ...day, date: '2030-05-03' })).toHaveLength(1);
    const toronto = { lat: 43.65, lng: -79.38 };
    const inTaipei = { lat: 25.06, lng: 121.52 };
    for (const you of [toronto, inTaipei, null]) {
      const rows = panelRows({ day, entries, originOf: (to) => originFor(to, you, pins, null).at, isToday: false, nowTime: '08:00', chips: [], today: '2030-04-01' });
      const metres = (title: string) => rows.find((r) => r.entry.title === title)!.metres!;
      expect(metres('Cathedral')).toBeLessThan(1500);
      expect(metres('Temple')).toBeLessThan(5000);
    }
    const to = { lat: 10.78, lng: 106.699 };
    expect(originFor(to, inTaipei, pins, null)).toEqual({ at: pins[1], fromHotel: true });
    expect(originFor({ lat: 25.04, lng: 121.5 }, inTaipei, pins, null)).toEqual({ at: inTaipei, fromHotel: false });
    expect(originFor(to, { lat: 10.77, lng: 106.7 }, pins, null).fromHotel).toBe(false);
    expect(originFor(to, toronto, [], null)).toEqual({ at: toronto, fromHotel: false });
  });

  it("shows this morning's hotel until the first departure, then tonight's", () => {
    expect(dayHotel(all, day, day.date, '08:59')?.title).toBe('Lisbon hotel');
    expect(dayHotel(all, day, day.date, '09:00')?.title).toBe('Porto hotel');
    expect(dayHotel(all, day, '2030-05-01', '23:00')?.title).toBe('Lisbon hotel');
    expect(dayHotel(all, day, '2030-05-03', '08:00')?.title).toBe('Porto hotel');
    expect(dayHotel([lisbon, porto], day, day.date, '08:00')?.title).toBe('Porto hotel');
  });
});

describe('Trip days by week (change request 103)', () => {
  it('starts each week on a Monday, with short first and last weeks', () => {
    const days = ['2027-02-20', '2027-02-21', '2027-02-22', '2027-02-28', '2027-03-01'].map((date) => ({ id: date, date }) as TripDay);
    expect(weeksOf([...days].reverse()).map((w) => w.map((d) => d.date.slice(5)))).toEqual([['02-20', '02-21'], ['02-22', '02-28'], ['03-01']]);
  });
});
