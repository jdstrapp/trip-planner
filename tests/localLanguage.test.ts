import { describe, expect, it } from 'vitest';

import type { Entry } from '../src/data/models';
import { tripWeeks } from '../src/domain/calendar';
import { localLanguage, needsLocal } from '../src/domain/localLanguage';

const base = {
  id: 'e1', trip_id: 't1', title: 'Made-up hotel', description: null, type: 'Stay', stage: 'planned', booking_status: 'booked', place_id: null, day_id: null,
  created_via: 'app', start_at: null, end_at: null, start_time_zone: null, end_time_zone: null, address: '1 Test St', local_address: null, local_name: null,
  phone: null, website: null, email: null, reserve_url: null, notes: null, source: null, source_url: null, checked_at: null, pin_status: 'exact',
  latitude: 1, longitude: 1, ai_fields: {}, parent_entry_id: null, breakfast_of: null, custom_metadata: {}, created_at: '', updated_at: '', archived_at: null,
  address_lookup: { google: '1 Test St', flag: null, at: '2030-01-01', place_id: 'ChIJx' },
  stay: null, transport: null, booking: null, payments: [], deadlines: [],
} as unknown as Entry;

describe('local-language name and address (owner, Dec 13, 2026)', () => {
  it('knows the language of the trip countries, not English-speaking ones', () => {
    expect(localLanguage('Vietnam')).toBe('vi');
    expect(localLanguage(' taiwan ')).toBe('zh-TW');
    expect(localLanguage('Singapore')).toBeNull();
    expect(localLanguage(null)).toBeNull();
  });
  it('asks for Planned hotels and restaurants with a trusted Google match and no local address', () => {
    expect(needsLocal(base, 'Taiwan')).toEqual({ placeId: 'ChIJx', language: 'zh-TW' });
    expect(needsLocal({ ...base, type: 'Restaurants' }, 'Vietnam')).toEqual({ placeId: 'ChIJx', language: 'vi' });
    expect(needsLocal({ ...base, type: 'Sites' }, 'Vietnam')).toBeNull();
    expect(needsLocal({ ...base, stage: 'shortlisted' }, 'Vietnam')).toBeNull();
    expect(needsLocal({ ...base, local_address: 'already written' }, 'Vietnam')).toBeNull();
    expect(needsLocal({ ...base, address_lookup: { google: 'x', flag: 'far', at: '', place_id: 'ChIJx' } } as Entry, 'Vietnam')).toBeNull();
    expect(needsLocal(base, 'Singapore')).toBeNull();
  });
});

describe('Month as one run of weeks (owner, Dec 13, 2026)', () => {
  it('runs Monday to Sunday from the week before the trip to the week after', () => {
    const w = tripWeeks('2030-05-01', '2030-05-20');
    expect(w[0][0]).toBe('2030-04-22');
    expect(w[w.length - 1][6]).toBe('2030-06-02');
    expect(w.every((x) => x.length === 7)).toBe(true);
    expect(w).toHaveLength(6);
  });
});
