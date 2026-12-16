import { describe, expect, it } from 'vitest';

import type { Entry, Place, TripDay } from '../src/data/models';
import {
  canQuickFix,
  dayIssues,
  deadlines,
  localSpan,
  overlapsOn,
  plannedOnDay,
  quickFixes,
  stayRole,
} from '../src/domain/alerts';
import { applyFilters, defaultFilters, isFiltered, toggleStage, toggleType, typeOptions } from '../src/domain/filters';
import { searchTrip } from '../src/domain/search';
import { fixPayloads } from '../src/features/plan/fixes';
import { borderPlace, entriesOnDay, locationRows } from '../src/domain/places';
import { checkCurrency, checkedLine, checkZone, cleanText, GUIDE_SECTIONS, linkParts, sectionPatch } from '../src/features/plan/guideFields';

// Made-up test trip (not the owner's real plans): Lisbon May 1â€“3, Porto May 3â€“5, 2030.
const days: TripDay[] = ['2030-05-01', '2030-05-02', '2030-05-03', '2030-05-04', '2030-05-05'].map((date, i) => ({
  id: `d${i + 1}`,
  trip_id: 't1',
  date,
  place_id: i < 2 ? 'lis' : 'opo',
  night_covered: i === 4 ? null : i !== 3,
}));
const places: Place[] = [
  { id: 'lis', trip_id: 't1', place_key: 'lisbon', run_index: 1, name: 'Lisbon', country: 'Portugal', first_day: '2030-05-01', last_day: '2030-05-02', night_count: 2, sort_order: 1 },
  { id: 'opo', trip_id: 't1', place_key: 'porto', run_index: 1, name: 'Porto', country: 'Portugal', first_day: '2030-05-03', last_day: '2030-05-05', night_count: 1, sort_order: 2 },
];

let n = 0;
function entry(p: Partial<Entry>): Entry {
  n += 1;
  return {
    id: `e${String(n).padStart(2, '0')}`, trip_id: 't1', title: `Entry ${n}`, description: null, type: 'Sites', stage: 'planned',
    booking_status: 'not_needed', place_id: null, day_id: null, created_via: 'app',
    start_at: null, end_at: null, start_time_zone: null, end_time_zone: null,
    address: null, address_lookup: null, local_address: null, local_name: null, phone: null, website: null, email: null,
    reserve_url: null, notes: null, source: null, source_url: null, checked_at: null,
    pin_status: 'missing', latitude: null, longitude: null, ai_fields: {}, parent_entry_id: null, breakfast_of: null,
    custom_metadata: {}, created_at: '', updated_at: '', archived_at: null,
    stay: null, transport: null, booking: null, payments: [], deadlines: [],
    ...p,
  };
}
const at = (date: string, time: string) => `${date}T${time}:00.000Z`;
const timed = (title: string, date: string, start: string, end: string | null, p: Partial<Entry> = {}) =>
  entry({ title, start_at: at(date, start), end_at: end ? at(date, end) : null, start_time_zone: 'UTC', end_time_zone: end ? 'UTC' : null, ...p });
const flight = (date: string, p: Partial<Entry> = {}) =>
  entry({
    type: 'Getting around',
    transport: { transport_mode: 'flight', origin: 'A', destination: 'B', departure_at: at(date, '08:00'), departure_time_zone: 'UTC', arrival_at: at(date, '10:00'), arrival_time_zone: 'UTC', provider_number: null, seats: null, route_reference: null },
    ...p,
  });
const stay = (check_in_day: string, nights: number, p: Partial<Entry> = {}) =>
  entry({ type: 'Stay', stay: { check_in_day, check_in_time: null, nights, check_out_time: null, accommodation_name: null, place_name: 'Lisbon', country: null, breakfast_included: false }, ...p });

describe('times are read in the entry\'s own zone', () => {
  it('uses local wall time and date, not UTC', () => {
    // 23:30 UTC on May 1 is 06:30 on May 2 in Ho Chi Minh City (UTC+7).
    const e = entry({ start_at: '2030-05-01T23:30:00.000Z', start_time_zone: 'Asia/Ho_Chi_Minh' });
    expect(localSpan(e)).toMatchObject({ startDate: '2030-05-02', startMin: 6 * 60 + 30 });
  });
});

describe('overlaps', () => {
  it('flags overlapping Planned entries and treats a missing end as one hour', () => {
    const a = timed('Museum', '2030-05-02', '10:00', '12:00');
    const b = timed('Lunch', '2030-05-02', '11:30', null);
    const c = timed('Walk', '2030-05-02', '12:00', '13:00'); // touches the museum, overlaps lunch
    const pairs = overlapsOn('2030-05-02', [a, b, c]).map((o) => `${o.a.title}/${o.b.title}`);
    expect(pairs).toEqual(['Museum/Lunch', 'Lunch/Walk']);
  });

  it('is only a quiet note when a flexible time is involved; two fixed times stay an alert (item 20)', () => {
    const show = timed('Show', '2030-05-02', '19:00', '21:00', { booking_status: 'booked' });
    const dinner = timed('Dinner', '2030-05-02', '20:00', '21:00', { booking_status: 'booked' });
    const walk = timed('Walk', '2030-05-02', '20:30', '21:30');
    const all = overlapsOn('2030-05-02', [show, dinner, walk]).map((o) => `${o.a.title}/${o.b.title}:${o.soft ? 'soft' : 'firm'}`);
    expect(all).toEqual(['Show/Dinner:firm', 'Show/Walk:soft', 'Dinner/Walk:soft']);
  });
  it('ignores ideas, archived entries, stays, tour parent/child pairs and kept pairs', () => {
    const a = timed('A', '2030-05-02', '10:00', '11:00');
    const idea = timed('Idea', '2030-05-02', '10:00', '11:00', { stage: 'idea' });
    const gone = timed('Gone', '2030-05-02', '10:00', '11:00', { archived_at: '2030-01-01' });
    const child = timed('Child', '2030-05-02', '10:00', '11:00', { parent_entry_id: a.id });
    const kept = timed('Kept', '2030-05-02', '10:30', '11:30', { custom_metadata: { overlap_ok: [a.id, child.id] } });
    expect(overlapsOn('2030-05-02', [a, idea, gone, child, kept, stay('2030-05-02', 1)])).toEqual([]);
  });
});

describe('quick fixes', () => {
  const fmt = (t: string) => t;
  it('offers move, shorten and next-day fixes only for the unbooked entry', () => {
    const booked = timed('Tour', '2030-05-02', '10:00', '12:00', { booking_status: 'booked' });
    const free = timed('Cafe', '2030-05-02', '11:00', '12:00');
    const [o] = overlapsOn('2030-05-02', [booked, free]);
    const fixes = quickFixes(o, days, fmt, (d) => d);
    expect(fixes.map((f) => f.label)).toEqual([
      'Move Cafe to 12:00, after Tour',
      'Move Cafe to 09:00, before Tour',
      'Move Cafe to 2030-05-03',
      'Keep both (stop flagging this pair)',
    ]);
    expect(fixes.every((f) => f.kind === 'keep' || f.entry.id === free.id)).toBe(true);
  });
  it('never offers a move for booked entries, tour children or travel', () => {
    expect(canQuickFix(timed('B', '2030-05-02', '10:00', '11:00', { booking_status: 'booked' }))).toBe(false);
    expect(canQuickFix(timed('C', '2030-05-02', '10:00', '11:00', { parent_entry_id: 'x' }))).toBe(false);
    expect(canQuickFix(flight('2030-05-02'))).toBe(false);
    const a = timed('A', '2030-05-02', '10:00', '11:00', { booking_status: 'booked' });
    const b = timed('B', '2030-05-02', '10:00', '11:00', { booking_status: 'booked' });
    expect(quickFixes(overlapsOn('2030-05-02', [a, b])[0], days, fmt, (d) => d)).toEqual([]);
  });
});

describe('applying a quick fix', () => {
  const ctx = { days, tripStart: '2030-05-01', tripEnd: '2030-05-05', defaultZone: 'UTC' };
  const tour = timed('Tour', '2030-05-02', '10:00', '12:00', { booking_status: 'booked' });
  const cafe = timed('Cafe', '2030-05-02', '11:00', '12:30');
  const [o] = overlapsOn('2030-05-02', [tour, cafe]);
  const fixes = quickFixes(o, days, (t) => t, (d) => d);
  it('moves keeping the length, and the undo payload restores the original times', () => {
    const r = fixPayloads(fixes.find((f) => f.kind === 'move')!, ctx);
    if ('error' in r) throw new Error(r.error);
    expect(r.apply).toMatchObject({ id: cafe.id, start_at: at('2030-05-02', '12:00'), end_at: at('2030-05-02', '13:30') });
    expect(r.undo).toMatchObject({ id: cafe.id, start_at: cafe.start_at, end_at: cafe.end_at });
  });
  it('moving to the next day keeps the time; keeping both records the pair', () => {
    const day = fixPayloads(fixes.find((f) => f.kind === 'day')!, ctx);
    if ('error' in day) throw new Error(day.error);
    expect(day.apply.start_at).toBe(at('2030-05-03', '11:00'));
    const keep = fixPayloads(fixes.find((f) => f.kind === 'keep')!, ctx);
    if ('error' in keep) throw new Error(keep.error);
    const kept = { ...keep.apply.id === tour.id ? tour : cafe, custom_metadata: keep.apply.custom_metadata };
    expect(overlapsOn('2030-05-02', [kept.id === tour.id ? kept : tour, kept.id === cafe.id ? kept : cafe])).toEqual([]);
  });
});

describe('day alerts', () => {
  it('reports missing nights (not on the last day) and missing travel on first, last and move days', () => {
    const issues = days.map((d) => dayIssues(d, days, places, []).map((i) => i.text));
    expect(issues).toEqual([
      ['No arrival travel'],
      [],
      ['No travel from Lisbon to Porto'],
      ['No accommodation tonight'],
      ['No travel home'],
    ]);
  });
  it('accepts Planned travel on the move day or the evening before, but not ideas', () => {
    const idea = flight('2030-05-03', { stage: 'idea' });
    expect(dayIssues(days[2], days, places, [idea]).map((i) => i.kind)).toEqual(['travel']);
    expect(dayIssues(days[2], days, places, [flight('2030-05-02')])).toEqual([]);
    expect(dayIssues(days[0], days, places, [flight('2030-05-01')])).toEqual([]);
  });
});

describe('day contents', () => {
  it('shows stays covering the night or checking out, and dated entries', () => {
    const s = stay('2030-05-01', 2);
    const dinner = timed('Dinner', '2030-05-02', '19:00', null);
    const ideaDinner = timed('Maybe', '2030-05-02', '20:00', null, { stage: 'idea' });
    expect(plannedOnDay(days[1], [s, dinner, ideaDinner]).map((e) => e.title)).toEqual([s.title, 'Dinner']);
    expect(plannedOnDay(days[2], [s, dinner]).map((e) => e.title)).toEqual([s.title]);
    expect([0, 1, 2, 3].map((i) => stayRole(s, days[i].date))).toEqual(['check_in', 'tonight', 'check_out', null]);
  });
});

describe('deadlines', () => {
  it('lists booked cancellations and payments with deterministic states', () => {
    const e = entry({
      booking_status: 'booked',
      deadlines: [{ deadline_at: at('2030-04-10', '12:00'), deadline_time_zone: 'UTC', description: null, penalty_text: null }],
      payments: [
        { label: 'Deposit', amount: 100, currency: 'EUR', due_at: at('2030-04-01', '00:00'), due_time_zone: 'UTC', paid_at: null, home_amount: null },
        { label: 'Balance', amount: 200, currency: 'EUR', due_at: at('2030-04-30', '00:00'), due_time_zone: 'UTC', paid_at: null, home_amount: null },
        { label: 'Paid one', amount: 5, currency: 'EUR', due_at: at('2030-03-01', '00:00'), due_time_zone: 'UTC', paid_at: '2030-02-01', home_amount: null },
      ],
    });
    const tobook = entry({ booking_status: 'to_book', booking: { confirmation_number: null, total: null, currency: null, unit: null, booked_through: null, booked_on: null, terms: null, book_by: '2030-04-05', booking_phone: null } });
    const list = deadlines([e, tobook], '2030-04-05', 'UTC').map((d) => `${d.date} ${d.what} ${d.status}`);
    expect(list).toEqual([
      '2030-03-01 Paid one paid',
      '2030-04-01 Deposit overdue',
      '2030-04-05 Book by soon',
      '2030-04-10 Free cancellation ends soon',
      '2030-04-30 Balance upcoming',
    ]);
  });
});

describe('filters', () => {
  const list = [
    entry({ title: 'Idea', stage: 'idea' }),
    entry({ title: 'Booked', stage: 'planned', booking_status: 'booked', type: 'Restaurants' }),
    entry({ title: 'To book', stage: 'planned', booking_status: 'to_book', type: 'Restaurants' }),
    entry({ title: 'Old', stage: 'idea', archived_at: '2030-01-01' }),
    entry({ title: 'Check', stage: 'shortlisted', ai_fields: { title: '2030-01-01' }, type: 'Puppet shows' }),
  ];
  it('List hides archived by default; stages are independent checkboxes', () => {
    const f = defaultFilters('shared');
    expect(applyFilters(list, f).map((e) => e.title)).toEqual(['Idea', 'Booked', 'To book', 'Check']);
    expect(isFiltered(f, 'shared')).toBe(false);
    const g = toggleStage(f, 'archived');
    expect(applyFilters(list, g).map((e) => e.title)).toContain('Old');
    expect(isFiltered(g, 'shared')).toBe(true);
  });
  it('filters by type (owner types included) and by alert', () => {
    const all = typeOptions(list);
    expect(all.at(-1)).toBe('Puppet shows');
    const onlyFood = toggleType({ ...defaultFilters('shared'), types: ['Sites'] }, 'Restaurants', all);
    expect(applyFilters(list, { ...onlyFood, types: ['Restaurants'] }).map((e) => e.title)).toEqual(['Booked', 'To book']);
    expect(applyFilters(list, { ...defaultFilters('shared'), alert: 'to_book' }).map((e) => e.title)).toEqual(['To book']);
    expect(applyFilters(list, { ...defaultFilters('shared'), alert: 'to_check' }).map((e) => e.title)).toEqual(['Check']);
  });
  it('turning every type back on stores "all types" again', () => {
    const all = typeOptions(list);
    const off = toggleType(defaultFilters('shared'), 'Sites', all);
    expect(off.types).not.toBeNull();
    expect(toggleType(off, 'Sites', all).types).toBeNull();
  });
});

describe('places', () => {
  it('builds the location table: stays, arrival travel, to-book and ideas per place', () => {
    const lisStay = stay('2030-05-01', 2, { title: 'Hotel Lis', booking_status: 'booked' });
    const opoStay = stay('2030-05-03', 1, { title: 'Hotel Opo', booking_status: 'to_book', stay: { check_in_day: '2030-05-03', check_in_time: null, nights: 1, check_out_time: null, accommodation_name: null, place_name: 'Porto', country: null, breakfast_included: false } });
    const train = flight('2030-05-03', { title: 'Train', booking_status: 'to_book' });
    const idea = entry({ title: 'Idea', stage: 'idea', place_id: 'opo' });
    const rows = locationRows(places, days, [lisStay, opoStay, train, idea]);
    expect(rows.map((r) => ({ name: r.place.name, stays: r.stays.map((s) => s.title), arrive: r.arrive?.title ?? null, toBook: r.toBook, ideas: r.ideas, country: r.newCountry }))).toEqual([
      { name: 'Lisbon', stays: ['Hotel Lis'], arrive: null, toBook: 0, ideas: 0, country: 'Portugal' },
      { name: 'Porto', stays: ['Hotel Opo'], arrive: 'Train', toBook: 1, ideas: 1, country: null },
    ]);
  });
  it('shows visa rules where the trip crosses into a country, again after leaving and returning', () => {
    const mk = (id: string, country: string) => ({ ...places[0], id, country });
    const route = [mk('a', 'Vietnam'), mk('b', 'Vietnam'), mk('c', 'Singapore'), mk('d', 'Vietnam')];
    expect(route.map((pl) => borderPlace(pl, route)?.id)).toEqual(['a', 'a', 'c', 'd']);
  });
  it('a day-scoped list includes ideas filed on that day', () => {
    const dayIdea = entry({ title: 'Day idea', stage: 'idea', day_id: 'd2' });
    expect(entriesOnDay(days[1], [dayIdea, timed('Planned', '2030-05-02', '10:00', null)]).map((e) => e.title)).toEqual(['Day idea', 'Planned']);
  });
});

describe('guide input', () => {
  it('has the seven sections in order', () => {
    expect(GUIDE_SECTIONS.map((x) => x.title)).toEqual(['Visa and border', 'Weather and clothing', 'Local currency', 'Language and key phrases', 'Ride apps', 'Health advisory', 'Scams']);
  });
  it('checks currency codes and time zones, and trims text', () => {
    expect(checkCurrency('vnd')).toEqual({ value: 'VND' });
    expect(checkCurrency('dong')).toHaveProperty('error');
    expect(checkCurrency(' ')).toEqual({ value: null });
    expect(checkZone('Mars/Base')).toHaveProperty('error');
    expect(checkZone('Asia/Ho_Chi_Minh')).toEqual({ value: 'Asia/Ho_Chi_Minh' });
    expect(cleanText('  Grab  \nBe  \n\n')).toBe('Grab\nBe');
    expect(cleanText('   ')).toBeNull();
  });
  it('makes web addresses clickable, leaving the full stop out', () => {
    expect(linkParts('See https://travel.gc.ca/vietnam. Or www.gov.uk')).toEqual([
      { text: 'See ' },
      { text: 'https://travel.gc.ca/vietnam', url: 'https://travel.gc.ca/vietnam' },
      { text: '. Or ' },
      { text: 'www.gov.uk', url: 'https://www.gov.uk' },
    ]);
    expect(linkParts('No links')).toEqual([{ text: 'No links' }]);
  });
  it('shows Claude\'s source and date until the owner checks or edits the section', () => {
    const g = { ai_fields: { scams: '2026-12-12T15:00:00Z', language: '2026-12-12T15:00:00Z' }, sources: { scams: 'gov.uk' } };
    expect(checkedLine(g.ai_fields, g.sources, 'scams')).toBe('Checked gov.uk, Dec 12, 2026');
    expect(checkedLine(g.ai_fields, g.sources, 'language')).toBe('Filled by Claude, Dec 12, 2026');
    expect(checkedLine(g.ai_fields, g.sources, 'ride_apps')).toBeNull();
    expect(sectionPatch(g, 'scams', ' New text ')).toEqual({ scams: 'New text', ai_fields: { language: '2026-12-12T15:00:00Z' }, sources: {} });
    expect(sectionPatch(g, 'scams')).toEqual({ ai_fields: { language: '2026-12-12T15:00:00Z' }, sources: {} });
  });
});

describe('search', () => {
  const es = [entry({ title: 'Time Out Market', type: 'Markets', place_id: 'lis' }), entry({ title: 'Port tasting', notes: 'lisbon friend' })];
  it('finds places, days and entries, places first on a tie', () => {
    const r = searchTrip('lis', { entries: es, places, days });
    expect(r[0]).toMatchObject({ kind: 'place', id: 'lis' });
    expect(searchTrip('market', { entries: es, places, days })[0]).toMatchObject({ kind: 'entry', label: 'Time Out Market' });
    expect(searchTrip('may 3', { entries: es, places, days })[0]).toMatchObject({ kind: 'day', id: 'd3' });
    expect(searchTrip('day 2', { entries: es, places, days })[0]).toMatchObject({ kind: 'day', id: 'd2' });
    expect(searchTrip('   ', { entries: es, places, days })).toEqual([]);
  });
});
