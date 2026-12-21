import { describe, expect, it } from 'vitest';

import { forget, freshMemory, markSent, MAX_PLACES, MOVE_ID, nearbyAlert, nearbyPlaces, openNow, pauseToday, pickRegions, tripRunning, type NearbyPlace } from '../src/domain/nearby';
import type { OpeningHours } from '../src/domain/hours';

const entry = (over: Partial<Parameters<typeof nearbyPlaces>[0][number]> = {}) => ({
  id: 'e1',
  title: 'Temple of Literature',
  type: 'Sites',
  stage: 'shortlisted',
  archived_at: null,
  latitude: 21.0285,
  longitude: 105.8355,
  pin_status: 'verified',
  custom_metadata: {},
  ...over,
});

// Open 08:00–17:00 every day (Hanoi local time).
const hours: OpeningHours = { periods: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '08:00', close: '17:00' })), source: 'google', at: '2027-02-01T00:00:00Z' };
const place: NearbyPlace = { id: 'e1', title: 'Temple of Literature', lat: 21.0285, lng: 105.8355, hours };

describe('nearby alerts: which entries are watched', () => {
  it('keeps list entries with a pin; drops Done, archived, stays, journeys and missing pins', () => {
    const got = nearbyPlaces([
      entry(),
      entry({ id: 'done', stage: 'done' }),
      entry({ id: 'arch', archived_at: '2027-01-01T00:00:00Z' }),
      entry({ id: 'stay', type: 'Stay' }),
      entry({ id: 'ride', type: 'Getting around' }),
      entry({ id: 'nopin', latitude: null, longitude: null }),
      entry({ id: 'missing', pin_status: 'missing' }),
    ]);
    expect(got.map((p) => p.id)).toEqual(['e1']);
  });

  it('watches only from the first to the last day of the trip', () => {
    const trip = { exact_start_date: '2027-02-14', exact_end_date: '2027-03-07', archived_at: null };
    expect(tripRunning(trip, '2027-02-13')).toBe(false);
    expect(tripRunning(trip, '2027-02-14')).toBe(true);
    expect(tripRunning(trip, '2027-03-07')).toBe(true);
    expect(tripRunning(trip, '2027-03-08')).toBe(false);
    expect(tripRunning({ ...trip, exact_start_date: null }, '2027-02-20')).toBe(false);
  });

  it('gives iOS the nearest 19 places plus one "moved" area that reaches the farthest', () => {
    const many: NearbyPlace[] = Array.from({ length: 30 }, (_, i) => ({ ...place, id: `p${i}`, lat: 21 + i * 0.01 }));
    const regions = pickRegions(many, { lat: 21, lng: 105.8355 });
    expect(regions).toHaveLength(MAX_PLACES + 1);
    expect(regions[0].identifier).toBe('p0');
    expect(regions.slice(0, MAX_PLACES).map((r) => r.identifier)).not.toContain('p25');
    const moved = regions[regions.length - 1];
    expect(moved.identifier).toBe(MOVE_ID);
    expect(moved.notifyOnExit).toBe(true);
    expect(moved.radius).toBeGreaterThan(18 * 0.01 * 111_000 * 0.95);
    expect(pickRegions([], { lat: 0, lng: 0 })).toEqual([]);
  });
});

describe('nearby alerts: when one is sent', () => {
  const day = '2027-02-16';

  it('alerts when open now, says to check when hours are unknown, and stays quiet when closed', () => {
    expect(openNow(hours, day, '10:00')).toBe('open');
    expect(openNow(hours, day, '19:00')).toBe('closed');
    expect(openNow(null, day, '19:00')).toBe('unknown');
    expect(nearbyAlert(place, freshMemory(day), day, '10:00')?.body).toMatch(/open now/);
    expect(nearbyAlert({ ...place, hours: null }, freshMemory(day), day, '10:00')?.body).toMatch(/check before you go/);
    expect(nearbyAlert(place, freshMemory(day), day, '19:00')).toBeNull();
  });

  it('alerts at most once per entry per day; a new day starts again', () => {
    const sent = markSent(freshMemory(day), 'e1');
    expect(nearbyAlert(place, sent, day, '11:00')).toBeNull();
    expect(nearbyAlert(place, sent, '2027-02-17', '11:00')).not.toBeNull();
  });

  it('Remind me next time lets the next arrival alert again; Pause stops all alerts for the day', () => {
    const sent = markSent(freshMemory(day), 'e1');
    expect(nearbyAlert(place, forget(sent, 'e1'), day, '11:00')).not.toBeNull();
    const paused = pauseToday(freshMemory(day));
    expect(nearbyAlert(place, paused, day, '11:00')).toBeNull();
    expect(nearbyAlert(place, paused, '2027-02-17', '11:00')).not.toBeNull();
  });
});
