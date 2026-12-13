import { describe, expect, it } from 'vitest';

import { standardFields, RESERVATION_LABEL } from '@/domain/entryTypes';
import { changeBooking, emptyStay, emptyTransport, newDraft, type EntryDraft } from '@/features/entries/draft';
import { checkOutOf, dateLine, draftDate, nightsBetween, stageAfterDateChange, starred, toggleStar } from '@/features/entries/panel';

const draft = (init: Partial<EntryDraft> = {}) => newDraft('t1', 'Europe/Lisbon', init);
const fmt = (t: string) => t;

describe('star (change B)', () => {
  it('a new entry is an Idea with the star off', () => {
    const d = draft();
    expect(d.stage).toBe('idea');
    expect(starred(d)).toBe(false);
  });

  it('starring an Idea without a date makes it Shortlisted', () => {
    expect(toggleStar(draft()).stage).toBe('shortlisted');
  });

  it('starring an Idea with a date makes it Planned', () => {
    expect(toggleStar(draft({ date: '2030-05-02' })).stage).toBe('planned');
  });

  it('unstarring returns it to Idea and keeps the date', () => {
    const d = toggleStar(draft({ stage: 'planned', date: '2030-05-02' }));
    expect(d.stage).toBe('idea');
    expect(d.date).toBe('2030-05-02');
    expect(toggleStar(draft({ stage: 'shortlisted' })).stage).toBe('idea');
  });

  it('a Planned entry always shows the star on; Done is never changed here', () => {
    expect(starred(draft({ stage: 'planned' }))).toBe(true);
    const done = draft({ stage: 'done' });
    expect(toggleStar(done)).toBe(done);
  });
});

describe('date and stage (change B)', () => {
  it('giving an Idea or Shortlisted entry a date makes it Planned', () => {
    for (const stage of ['idea', 'shortlisted'] as const) {
      const before = draft({ stage });
      expect(stageAfterDateChange(before, { ...before, date: '2030-05-02' }).stage).toBe('planned');
    }
  });

  it('removing the date returns a Planned entry to Shortlisted', () => {
    const before = draft({ stage: 'planned', date: '2030-05-02' });
    expect(stageAfterDateChange(before, { ...before, date: '' }).stage).toBe('shortlisted');
  });

  it('a Booked entry with no date stays Planned', () => {
    const before = draft({ stage: 'planned', booking_status: 'booked', date: '2030-05-02' });
    expect(stageAfterDateChange(before, { ...before, date: '' }).stage).toBe('planned');
  });

  it('moving a date to another day changes nothing; an unstarred dated Idea stays an Idea', () => {
    const before = draft({ stage: 'idea', date: '2030-05-02' });
    expect(stageAfterDateChange(before, { ...before, date: '2030-05-03' }).stage).toBe('idea');
  });

  it('Done stays Done', () => {
    const before = draft({ stage: 'done', date: '2030-05-02' });
    expect(stageAfterDateChange(before, { ...before, date: '' }).stage).toBe('done');
  });

  it('a stay counts its check-in day and a journey its departure day', () => {
    const stay = draft({ type: 'Stay', stay: emptyStay() });
    expect(draftDate(stay)).toBeNull();
    const dated = { ...stay, stay: { ...stay.stay!, check_in_day: '2030-05-01' } };
    expect(stageAfterDateChange(stay, dated).stage).toBe('planned');
    const leg = draft({ type: 'Getting around', transport: { ...emptyTransport('Europe/Lisbon'), dep_date: '2030-05-04' } });
    expect(draftDate(leg)).toBe('2030-05-04');
  });

  it('becoming Booked still moves an Idea to Planned', () => {
    expect(changeBooking(draft(), 'booked').stage).toBe('planned');
  });
});

describe('Date row (change F)', () => {
  it('no date: null (the row shows "Add date")', () => {
    expect(dateLine(draft(), fmt)).toBeNull();
  });

  it('a day, a start and an end, without a time zone', () => {
    expect(dateLine(draft({ date: '2027-02-15' }), fmt)).toBe('Mon, Feb 15');
    expect(dateLine(draft({ date: '2027-02-15', start_time: '12:30' }), fmt)).toBe('Mon, Feb 15, 12:30');
    expect(dateLine(draft({ date: '2027-02-15', start_time: '12:30', end_time: '13:30' }), fmt)).toBe('Mon, Feb 15, 12:30 → 13:30');
    expect(dateLine(draft({ date: '2027-02-15', start_time: '22:00', end_date: '2027-02-16', end_time: '01:00' }), fmt)).toBe(
      'Mon, Feb 15, 22:00 → Tue, Feb 16, 01:00',
    );
  });

  it("a stay: arrival on the check-in day to departure on the check-out day", () => {
    const stay = { ...emptyStay(), check_in_day: '2027-02-15', nights: '2', planned_arrival_time: '07:00', planned_departure_time: '06:00' };
    expect(dateLine(draft({ type: 'Stay', stay }), fmt)).toBe('Mon, Feb 15, 07:00 → Wed, Feb 17, 06:00');
    expect(dateLine(draft({ type: 'Stay', stay: { ...stay, planned_arrival_time: '', planned_departure_time: '' } }), fmt)).toBe('Mon, Feb 15 → Wed, Feb 17');
    expect(checkOutOf(stay)).toBe('2027-02-17');
  });

  it('a journey: departure to arrival', () => {
    const t = { ...emptyTransport('Europe/Lisbon'), dep_date: '2027-02-15', dep_time: '09:00', arr_time: '11:30' };
    expect(dateLine(draft({ type: 'Getting around', transport: t }), fmt)).toBe('Mon, Feb 15, 09:00 → 11:30');
  });

  it('nights are calculated from the two dates', () => {
    expect(nightsBetween('2027-02-15', '2027-02-17')).toBe(2);
    expect(nightsBetween('2027-02-15', '2027-02-15')).toBeNull();
    expect(nightsBetween('2027-02-15', '')).toBeNull();
  });
});

describe('standard fields (change O) and Reservation (change C)', () => {
  it('each type shows its own fields', () => {
    expect(standardFields('Stay')).toEqual(['stay_policy', 'phone', 'website', 'breakfast']);
    expect(standardFields('Getting around')).toEqual(['route']);
    expect(standardFields('Restaurants')).toEqual(['hours', 'phone', 'website']);
    expect(standardFields('Tours and tickets')).toEqual(['meeting_point', 'website']);
    expect(standardFields('Museums and galleries')).toEqual(['hours', 'website']);
    expect(standardFields('To buy or try')).toEqual([]);
    expect(standardFields('Spa days')).toEqual([]);
  });

  it('"Not needed" reads "Not booked"', () => {
    expect(RESERVATION_LABEL.not_needed).toBe('Not booked');
  });
});
