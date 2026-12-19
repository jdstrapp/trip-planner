import { describe, expect, it } from 'vitest';

import type { Entry } from '@/data/models';
import { HOURS_KEY } from '@/domain/hours';
import { emergencyFor, telLink } from '@/features/travel/emergency';
import { googleUntil, keptOffline, makeCopy, restoreCopy, withoutGoogle } from '@/features/travel/offline';
import { distanceLabel } from '@/features/travel/travel';

const entry = (over: Partial<Entry> = {}): Entry =>
  ({
    id: 'e1',
    title: 'Pho Hoa',
    address: '260C Pasteur, HCMC',
    local_address: '260C Pasteur, Phường 8, Quận 3',
    address_lookup: { google: '260C Pasteur, Ward 8, District 3, Ho Chi Minh City', flag: null, at: '2026-12-01T00:00:00Z', place_id: 'ChIJ1' },
    latitude: 10.78,
    longitude: 106.69,
    pin_status: 'verified',
    custom_metadata: { [HOURS_KEY]: { periods: [] }, note: 'mine' },
    booking: { confirmation_number: 'ABC123' },
    ...over,
  }) as unknown as Entry;

describe('offline copy', () => {
  it('keeps only the owner data queries', () => {
    expect(keptOffline(['entries', 't1'])).toBe(true);
    expect(keptOffline(['trip', 't1'])).toBe(true);
    expect(keptOffline(['travel', '1,2', '3,4'])).toBe(false);
    expect(keptOffline(['trip-calendar', 't1'])).toBe(false);
    // Wikimedia photo lists are kept; Google's photos never (change request 55).
    expect(keptOffline(['wikiphotos', 'e1'])).toBe(true);
    expect(keptOffline(['gphotos', 'e1', 'wifi'])).toBe(false);
    expect(keptOffline(['tripphoto', 't1', 'Toronto'])).toBe(true);
    const copy = makeCopy(
      [
        { key: ['trips'], data: [] },
        { key: ['travel', 'x'], data: {} },
        { key: ['entries', 't1'], data: undefined },
      ],
      new Date('2026-12-18T10:00:00Z'),
    );
    expect(copy.queries).toEqual([{ key: ['trips'], data: [] }]);
    expect(copy.savedAt).toBe('2026-12-18T10:00:00.000Z');
  });

  it("drops Google's address line, hours and pin but keeps the owner's data and the place ID", () => {
    const e = withoutGoogle(entry());
    expect(e.address_lookup).toEqual({ google: null, flag: null, at: '2026-12-01T00:00:00Z', place_id: 'ChIJ1' });
    expect(e.custom_metadata).toEqual({ note: 'mine' });
    expect([e.latitude, e.longitude, e.pin_status]).toEqual([null, null, 'missing']);
    expect([e.address, e.local_address, e.booking?.confirmation_number]).toEqual(['260C Pasteur, HCMC', '260C Pasteur, Phường 8, Quận 3', 'ABC123']);
  });

  it('keeps Google data under 30 days, then leaves it out', () => {
    const copy = makeCopy([{ key: ['entries', 't1'], data: [entry()] }], new Date('2027-02-14T08:00:00Z'));
    expect(googleUntil(copy.savedAt).toISOString()).toBe('2027-03-15T08:00:00.000Z');
    const fresh = restoreCopy(copy, new Date('2027-03-15T07:59:00Z'));
    expect(fresh.googleDropped).toBe(false);
    expect((fresh.queries[0].data as Entry[])[0].latitude).toBe(10.78);
    const old = restoreCopy(copy, new Date('2027-03-15T08:00:00Z'));
    expect(old.googleDropped).toBe(true);
    expect((old.queries[0].data as Entry[])[0].latitude).toBeNull();
    expect((old.queries[0].data as Entry[])[0].booking?.confirmation_number).toBe('ABC123');
  });
});

describe('emergency card', () => {
  it('has numbers and Canadian offices for the trip countries', () => {
    expect(emergencyFor('Vietnam')?.numbers.map((n) => n.number)).toEqual(['113', '115', '114']);
    expect(emergencyFor('Viet Nam')?.offices).toHaveLength(2);
    expect(emergencyFor('Taiwan')?.numbers.find((n) => n.number === '119')?.label).toBe('Ambulance and fire');
    expect(emergencyFor('Singapore')?.offices[0].phone).toBe('+65 6854 5900');
    expect(emergencyFor('Narnia')).toBeNull();
    expect(telLink('+84 24 3734 5000')).toBe('tel:+842437345000');
  });
});

describe('distance units', () => {
  it('shows miles when chosen', () => {
    expect(distanceLabel(1609, 'mi')).toBe('1.0 mi');
    expect(distanceLabel(32_000, 'mi')).toBe('20 mi');
    expect(distanceLabel(320)).toBe('320 m');
  });
});

describe('all bookings', () => {
  it('lists Booked entries by date and time, stays by check-in', async () => {
    const { bookingList } = await import('@/features/travel/travel');
    const list = bookingList([
      entry({ id: 'a', title: 'Dinner', booking_status: 'booked', start_at: '2027-02-16T12:00:00Z', start_time_zone: 'Asia/Ho_Chi_Minh' } as Partial<Entry>),
      entry({ id: 'b', title: 'Hotel', booking_status: 'booked', stay: { check_in_day: '2027-02-16', nights: 3 } } as Partial<Entry>),
      entry({ id: 'c', title: 'Idea', booking_status: 'to_book' } as Partial<Entry>),
      entry({ id: 'd', title: 'Flight', booking_status: 'booked', transport: { departure_at: '2027-02-15T01:00:00Z', departure_time_zone: 'Asia/Taipei' } } as Partial<Entry>),
    ]);
    expect(list.map((b) => [b.entry.id, b.date, b.time])).toEqual([
      ['d', '2027-02-15', '09:00'],
      ['b', '2027-02-16', null],
      ['a', '2027-02-16', '19:00'],
    ]);
  });
});
