import { describe, expect, it, vi } from 'vitest';

import type { Entry } from '../src/data/models';
import { albumName, finishFor, matches, sendMoment, stars, takenAt, takenWhere, withQueued, type Moment, type Queued, type SendApi } from '../src/domain/journal';

const VN = 'Asia/Ho_Chi_Minh';
const entry = (id: string, over: Partial<Entry> = {}): Entry =>
  ({ id, title: id, type: 'Restaurant', stage: 'shortlisted', archived_at: null, stay: null, transport: null, breakfast_of: null, latitude: null, longitude: null, pin_status: 'missing', start_at: null, start_time_zone: null, day_id: null, ...over }) as Entry;
const at = { lat: 21.03, lng: 105.85 };
const here = { latitude: 21.0302, longitude: 105.8501, pin_status: 'verified' as const }; // ~25 m
const down = { latitude: 21.0312, longitude: 105.85, pin_status: 'verified' as const }; // ~130 m
const far = { latitude: 21.033, longitude: 105.85, pin_status: 'verified' as const }; // ~330 m
const noon = '2027-02-17T05:30:00Z'; // 12:30 in Hanoi

describe('which entry a moment belongs to', () => {
  it('proposes the place you are at, and offers the others nearby', () => {
    const m = matches([entry('far', far), entry('here', here), entry('hotel', { ...here, stay: {} as Entry['stay'] })], at, noon);
    expect(m.best?.entry.id).toBe('here');
    expect(m.others.map((o) => o.entry.id)).toEqual(['far']);
  });

  it('prefers the one planned about now when two are close', () => {
    const planned = entry('planned', { ...down, start_at: '2027-02-17T05:00:00Z', start_time_zone: VN });
    expect(matches([entry('here', here), planned], at, noon).best?.entry.id).toBe('here'); // 25 m against 130-100
    const near = entry('next door', { latitude: 21.0305, longitude: 105.85, pin_status: 'verified' }); // ~55 m
    expect(matches([near, planned], at, noon).best?.entry.id).toBe('planned');
  });

  it('proposes nothing when nothing is really here', () => {
    const m = matches([entry('far', far)], at, noon);
    expect(m.best).toBeNull();
    expect(m.others).toHaveLength(1);
  });

  it('uses the plan alone when there is no position', () => {
    const lunch = entry('lunch', { ...here, start_at: '2027-02-17T05:00:00Z', start_time_zone: VN });
    expect(matches([lunch, entry('x', here)], null, noon).best?.entry.id).toBe('lunch');
    expect(matches([lunch], null, '2027-02-18T05:30:00Z').best).toBeNull();
  });
});

describe('library photos', () => {
  it('reads the time with its own offset, else in the zone given', () => {
    expect(takenAt({ DateTimeOriginal: '2027:02:17 12:30:44', OffsetTimeOriginal: '+07:00' }, 'America/Toronto')).toBe('2027-02-17T05:30:00.000Z');
    expect(new Date(takenAt({ DateTimeOriginal: '2027:02:17 12:30:44' }, VN)!).toISOString()).toBe('2027-02-17T05:30:00.000Z');
    expect(takenAt({}, VN)).toBeNull();
    expect(takenAt({ DateTimeOriginal: '0000:00:00 00:00:00' }, VN)).toBeNull();
  });

  it('reads the place, south and west included', () => {
    expect(takenWhere({ GPSLatitude: 21.03, GPSLatitudeRef: 'N', GPSLongitude: 105.85, GPSLongitudeRef: 'E' })).toEqual(at);
    expect(takenWhere({ GPSLatitude: 33.9, GPSLatitudeRef: 'S', GPSLongitude: 70.6, GPSLongitudeRef: 'W' })).toEqual({ lat: -33.9, lng: -70.6 });
    expect(takenWhere({})).toBeNull();
  });
});

describe('marking Done', () => {
  const m = { happened_at: noon, time_zone: VN };
  const days = [{ id: 'd17', date: '2027-02-17' }];
  it('gives a date only to an entry without one', () => {
    expect(finishFor(entry('a'), m, days)).toEqual({ when: { start_at: noon, start_time_zone: VN, day_id: 'd17' } });
    expect(finishFor(entry('a', { day_id: 'd16' }), m, days)).toEqual({ when: null });
    expect(finishFor(entry('a', { stage: 'done' }), m, days)).toBeNull();
  });
});

describe('sending', () => {
  const moment: Moment = { id: 'm1', trip_id: 't', entry_id: null, happened_at: noon, time_zone: VN, had: 'Pho', note: null, rating: 4, latitude: null, longitude: null, has_photo: true, ai_fields: {} };
  const q: Queued = { owner_id: 'o', moment, newEntry: { title: 'Pho place' } as Queued['newEntry'], finish: null };
  const api = (over: Partial<SendApi> = {}): SendApi => ({ entryFor: vi.fn(async () => null), createEntry: vi.fn(async () => 'e1'), finish: vi.fn(async () => undefined), save: vi.fn(async () => undefined), ...over });

  it('makes the new place once, even when the connection drops after it', async () => {
    let kept = q;
    const keep = async (n: Queued) => void (kept = n);
    const first = api({ save: vi.fn(async () => Promise.reject(new Error('offline'))) });
    await expect(sendMoment(q, first, keep)).rejects.toThrow('offline');
    expect(kept).toMatchObject({ newEntry: null, moment: { entry_id: 'e1' } });
    const second = api();
    await sendMoment(kept, second, keep);
    expect(second.createEntry).not.toHaveBeenCalled();
    expect(second.save).toHaveBeenCalledWith(expect.objectContaining({ entry_id: 'e1' }));
  });

  it('finds the place again when the phone never heard it was made', async () => {
    const a = api({ entryFor: vi.fn(async () => 'e9') });
    await sendMoment(q, a, async () => undefined);
    expect(a.createEntry).not.toHaveBeenCalled();
    expect(a.save).toHaveBeenCalledWith(expect.objectContaining({ entry_id: 'e9' }));
  });

  it('shows what is waiting over what is saved, newest first', () => {
    const old = { ...moment, id: 'm0', happened_at: '2027-02-16T05:00:00Z', had: 'Tea' };
    const list = withQueued([old, { ...moment, had: 'before' }], [q, { ...q, moment: { ...moment, id: 'x', trip_id: 'other' } }], 't');
    expect(list.map((m) => [m.id, m.had, m.waiting])).toEqual([['m1', 'Pho', true], ['m0', 'Tea', false]]);
  });

  it('names the album and the stars', () => {
    expect(albumName('Vietnam')).toBe('Trip Planner · Vietnam');
    expect(stars(3)).toBe('★★★☆☆');
    expect(stars(null)).toBe('');
  });
});
