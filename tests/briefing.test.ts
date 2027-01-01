import { describe, expect, it } from 'vitest';

import {
  airLine,
  airPeak,
  backing,
  briefingText,
  buildDaily,
  buildWeekly,
  dayPlan,
  deadlinesWithin,
  dueBriefing,
  headline,
  planningGaps,
  sortAttention,
  splitStanding,
  wakeZone,
  watchingAlerts,
  type BEntry,
  type BTrip,
} from '../src/domain/briefing';

const trip: BTrip = { name: 'Vietnam', exact_start_date: '2027-02-14', exact_end_date: '2027-03-09', home_time_zone: 'America/Toronto' };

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
const entry = (p: Partial<BEntry>): BEntry => ({ ...base, ...p });

const hanoiHotel = entry({
  id: 'h',
  title: 'Hanoi hotel',
  type: 'Hotel',
  booking_status: 'booked',
  start_time_zone: 'Asia/Ho_Chi_Minh',
  latitude: 21.03,
  longitude: 105.85,
  stay: { check_in_day: '2027-02-16', check_in_time: '15:00', nights: 3, check_out_time: '11:00', accommodation_name: 'Hanoi Old Quarter Hotel' },
  booking: { confirmation_number: 'ABC', book_by: null },
});
const flight = entry({
  id: 'f',
  title: 'Taipei to Hanoi',
  type: 'Flight',
  booking_status: 'booked',
  transport: {
    transport_mode: 'flight',
    origin: 'Taipei',
    destination: 'Hanoi',
    departure_at: '2027-02-16T02:00:00Z', // 10:00 in Taipei
    departure_time_zone: 'Asia/Taipei',
    arrival_at: '2027-02-16T05:00:00Z', // 12:00 in Hanoi
    arrival_time_zone: 'Asia/Ho_Chi_Minh',
    provider_number: 'CI791',
  },
});
const lunch = entry({ id: 'l', title: 'Lunch at Bun Cha', start_at: '2027-02-17T06:00:00Z', start_time_zone: 'Asia/Ho_Chi_Minh', latitude: 21.031, longitude: 105.851 });

describe('when a briefing is due', () => {
  it('sends weekly briefings on Sunday 07:00 home time from 8 weeks before', () => {
    // Sunday Dec 20, 2026, 07:10 in Toronto (12:10 UTC): 8 weeks before is Dec 20.
    expect(dueBriefing(trip, [], new Date('2026-12-20T12:10:00Z'))).toEqual({ kind: 'weekly', forDate: '2026-12-20', zone: 'America/Toronto', during: false });
    // Sunday Dec 13 is too early; a Monday never has one.
    expect(dueBriefing(trip, [], new Date('2026-12-13T12:10:00Z'))).toBeNull();
    expect(dueBriefing(trip, [], new Date('2026-12-21T12:10:00Z'))).toBeNull();
  });

  it('switches to daily briefings 7 days before, including the departure day', () => {
    expect(dueBriefing(trip, [], new Date('2027-02-07T12:30:00Z'))).toMatchObject({ kind: 'daily', forDate: '2027-02-07', during: false });
    expect(dueBriefing(trip, [], new Date('2027-02-14T12:30:00Z'))).toMatchObject({ kind: 'daily', forDate: '2027-02-14', during: false });
    // 6 am in Toronto: not yet.
    expect(dueBriefing(trip, [], new Date('2027-02-10T11:30:00Z'))).toBeNull();
  });

  it('during the trip, sends at 07:00 where the owner woke up', () => {
    const entries = [hanoiHotel, flight];
    // Feb 17, 07:15 in Hanoi (UTC+7) = 00:15 UTC.
    expect(dueBriefing(trip, entries, new Date('2027-02-17T00:15:00Z'))).toEqual({ kind: 'daily', forDate: '2027-02-17', zone: 'Asia/Ho_Chi_Minh', during: true });
    expect(wakeZone(trip, entries, '2027-02-17')).toBe('Asia/Ho_Chi_Minh');
  });

  it('can still send up to 3 hours late, never earlier', () => {
    expect(dueBriefing(trip, [], new Date('2027-02-10T14:59:00Z'))).toMatchObject({ forDate: '2027-02-10' });
    expect(dueBriefing(trip, [], new Date('2027-02-10T15:01:00Z'))).toBeNull();
  });

  it('watches urgent alerts from 2 days before to the last day', () => {
    expect(watchingAlerts(trip, new Date('2027-02-11T15:00:00Z'))).toBe(false);
    expect(watchingAlerts(trip, new Date('2027-02-12T15:00:00Z'))).toBe(true);
    expect(watchingAlerts(trip, new Date('2027-03-12T15:00:00Z'))).toBe(false);
  });
});

describe('facts written by code', () => {
  it("lists the day's journeys, check-ins and timed plans in time order", () => {
    expect(dayPlan([hanoiHotel, flight, lunch], '2027-02-16')).toEqual([
      { time: '10:00', text: 'Flight CI791: Taipei to Hanoi', fixed: true, entryId: 'f' },
      { time: '15:00', text: 'Check in: Hanoi Old Quarter Hotel', fixed: true, entryId: 'h' },
    ]);
    expect(dayPlan([lunch], '2027-02-17')).toEqual([{ time: '13:00', text: 'Lunch at Bun Cha', fixed: false, entryId: 'l' }]);
  });

  it('lists deadlines and unpaid payments within the window only', () => {
    const booked = entry({
      id: 'b',
      title: 'Ha Long cruise',
      booking_status: 'booked',
      deadlines: [{ deadline_at: '2027-02-01T16:59:00Z', deadline_time_zone: 'Asia/Ho_Chi_Minh', description: null }],
      payments: [
        { label: 'Balance', amount: 420, currency: 'USD', due_at: '2027-02-03T05:00:00Z', due_time_zone: 'America/Toronto', paid_at: null },
        { label: 'Deposit', amount: 100, currency: 'USD', due_at: '2027-01-02T05:00:00Z', due_time_zone: 'America/Toronto', paid_at: '2027-01-01T00:00:00Z' },
      ],
    });
    expect(deadlinesWithin([booked], '2027-01-31', 7, 'America/Toronto').map((d) => d.text)).toEqual(['Free cancellation ends 23:59: Ha Long cruise', 'Balance due 420 USD: Ha Long cruise']);
    expect(deadlinesWithin([booked], '2027-02-10', 7, 'America/Toronto')).toEqual([]);
  });

  it('counts planning gaps', () => {
    const gaps = planningGaps({ ...trip, exact_start_date: '2027-02-16', exact_end_date: '2027-02-21' }, [hanoiHotel, entry({ id: 't', title: 'Cooking class', booking_status: 'to_book' })]);
    expect(gaps).toEqual(['2 nights without a stay: Feb 19, Feb 20', '1 still to book: Cooking class']);
  });
});

describe('sources and labels', () => {
  const vne = { name: 'VnExpress', url: 'https://vnexpress.net/a' };
  const tt = { name: 'Tuoi Tre', url: 'https://tuoitre.vn/b' };
  const gov = { name: 'Travel.gc.ca', url: 'https://travel.gc.ca/destinations/vietnam' };

  it('labels official, confirmed and one-source items', () => {
    expect(backing([gov])).toEqual({ official: true, count: 1, label: null });
    expect(backing([vne, tt]).label).toBe('Confirmed by 2 sources');
    expect(backing([vne, { name: 'VnExpress again', url: 'https://www.vnexpress.net/c' }]).label).toBe('One source: VnExpress');
  });

  it('keeps a single-source report in Needs attention only near a stay or plan', () => {
    const points = [{ lat: 21.03, lng: 105.85, title: 'Hanoi Old Quarter Hotel' }];
    const { attention, demoted } = sortAttention(
      [
        { text: 'A protest near Hoan Kiem Lake this afternoon.', sources: [vne], lat: 21.0287, lng: 105.8524 },
        { text: 'A protest in Da Nang.', sources: [tt], lat: 16.05, lng: 108.2 },
        { text: 'Typhoon warning for the north coast.', sources: [{ name: 'NCHMF', url: 'https://nchmf.gov.vn/x' }] },
      ],
      points,
    );
    expect(attention.map((a) => a.text)).toEqual(['Unconfirmed reports: A protest near Hoan Kiem Lake this afternoon. (0.3 km from Hanoi Old Quarter Hotel)', 'Typhoon warning for the north coast.']);
    expect(demoted).toEqual([expect.objectContaining({ text: 'A protest in Da Nang.', label: 'Reported by one source' })]);
  });
});

describe('the briefing', () => {
  it('leaves out empty sections and keeps deadlines out of the shared text', () => {
    const body = buildDaily({
      forDate: '2027-02-16',
      place: 'Hanoi',
      entries: [hanoiHotel, flight, entry({ id: 'p', title: 'Tour', booking_status: 'booked', payments: [{ label: null, amount: 50, currency: 'USD', due_at: '2027-02-18T05:00:00Z', due_time_zone: 'America/Toronto', paid_at: null }] })],
      homeZone: 'America/Toronto',
      claude: { attention: [], weather: [{ text: 'Cool and cloudy, 14 to 19 °C.', sources: [] }], news: [], else: [], askHotel: { en: 'Is there a protest?', local: 'Có biểu tình không?', language: 'vi' } },
    });
    expect(body.sections.map((s) => s.key)).toEqual(['plan', 'weather', 'deadlines']);
    // No unconfirmed report, so no question for the hotel.
    expect(body.askHotel).toBeNull();
    const text = briefingText(body, 'Daily briefing: Hanoi');
    expect(text).toContain('TODAY\'S PLAN');
    // Always shared, deadlines and payments too (change request 107).
    expect(text).toContain('Payment due 50 USD: Tour');
    expect(headline(body, 'Vietnam')).toEqual({ title: 'Daily briefing: Hanoi', body: '2 things planned today' });
  });

  it('builds the weekly briefing with code-made deadlines and gaps', () => {
    const body = buildWeekly({ forDate: '2026-12-20', trip: { ...trip, exact_start_date: '2027-02-16', exact_end_date: '2027-02-19' }, entries: [hanoiHotel], claude: null });
    expect(body.sections.map((s) => s.key)).toEqual([]);
    const withNews = buildWeekly({ forDate: '2026-12-20', trip, entries: [], claude: { places: [{ text: 'Tet falls on Feb 6.', sources: [{ name: 'A', url: 'https://a.vn/x' }] }], season: [], events: [], advice: [], else: [] } });
    expect(withNews.sections[0]).toMatchObject({ key: 'places', items: [{ text: 'Tet falls on Feb 6.', label: 'Reported by one source', ai: true }] });
  });
});

describe('standing reminders (change request 108)', () => {
  const c = (text: string) => ({ text, sources: [{ name: 'A', url: 'https://a.ca/x' }] });
  it('moves visas to the bottom wherever Claude put them, once, unless they changed', () => {
    const r = splitStanding({ news: [c('Canadians need an e-visa for Vietnam.'), c('Metro line 1 opens.')], else: [c('Changed: the e-visa now lasts 90 days.'), c('Visa card offers at the airport.')] }, [c('Canadians need an e-visa for Vietnam.')]);
    expect(r.lists.news.map((x) => x.text)).toEqual(['Metro line 1 opens.']);
    expect(r.lists.else.map((x) => x.text)).toContain('Changed: the e-visa now lasts 90 days.');
    expect(r.standing.filter((x) => x.text.startsWith('Canadians')).length).toBe(1);
  });
  it('puts them last in the briefing', () => {
    const body = buildWeekly({ forDate: '2026-12-20', trip, entries: [], claude: { places: [c('Tet falls on Feb 6.')], season: [], events: [], advice: [c('Passport must be valid six months.')], else: [], standing: [] } });
    expect(body.sections.at(-1)).toMatchObject({ key: 'standing', title: 'Standing reminders' });
    expect(body.sections.some((s) => s.key === 'advice')).toBe(false);
  });
});

describe('air quality (change request 109)', () => {
  const data = { hourly: { time: ['2027-02-16T03:00', '2027-02-16T09:00', '2027-02-16T18:00', '2027-02-17T09:00'], us_aqi: [300, 141, 168, 400] } };
  it('takes the highest index of the waking day', () => {
    expect(airPeak(data, '2027-02-16')).toBe(168);
    expect(airPeak(data, '2027-02-18')).toBeNull();
    expect(airPeak({ error: true }, '2027-02-16')).toBeNull();
  });
  it('says what it means, with advice only when poor', () => {
    expect(airLine({ place: 'Hanoi', aqi: 168 })).toMatch(/^Hanoi, air quality: up to 168 today \(US index\), unhealthy\. .*mask/);
    expect(airLine({ place: 'Hue', aqi: 42 })).toBe('Hue, air quality: up to 42 today (US index), good.');
  });
  it('stands with the weather, from the app and not Claude', () => {
    const body = buildDaily({ forDate: '2027-02-16', place: 'Hanoi', entries: [], homeZone: 'America/Toronto', claude: null, air: [{ place: 'Hanoi', aqi: 60 }] });
    expect(body.sections[0]).toMatchObject({ key: 'weather', title: 'Weather and air quality', items: [{ ai: false }] });
  });
});
