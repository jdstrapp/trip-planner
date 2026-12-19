import { describe, expect, it } from 'vitest';

import {
  autocompleteBody,
  corsHeaders,
  foundFrom,
  legFrom,
  localFrom,
  localUrl,
  parseRequest,
  pinFromDetails,
  pinFromGeocode,
  routeBody,
  searchBody,
  suggestionsFrom,
} from '../supabase/functions/maps/logic';

describe('maps function: requests', () => {
  it('accepts only the four known actions with valid fields', () => {
    expect(parseRequest({ action: 'geocode', address: ' 12 Hàng Bạc, Hà Nội ' })).toEqual({ action: 'geocode', address: '12 Hàng Bạc, Hà Nội', near: null });
    expect(parseRequest({ action: 'delete' })).toBe('Unknown action.');
    expect(parseRequest(null)).toBe('Send a JSON object.');
    expect(typeof parseRequest({ action: 'autocomplete', input: 'x' })).toBe('string'); // no session token
    expect(typeof parseRequest({ action: 'details', placeId: '../secret', sessionToken: 't' })).toBe('string');
    expect(typeof parseRequest({ action: 'route', origin: { lat: 99, lng: 0 }, destination: { lat: 0, lng: 0 }, mode: 'walk' })).toBe('string');
    expect(typeof parseRequest({ action: 'route', origin: { lat: 1, lng: 2 }, destination: { lat: 3, lng: 4 }, mode: 'boat' })).toBe('string');
  });

  it('biases suggestions to the trip area when a point is given', () => {
    const r = parseRequest({ action: 'autocomplete', input: 'Pho', sessionToken: 's1', near: { lat: 21, lng: 105.8 } });
    expect(autocompleteBody(r as never)).toEqual({ input: 'Pho', sessionToken: 's1', locationBias: { circle: { center: { latitude: 21, longitude: 105.8 }, radius: 50000 } } });
  });

  it('maps leg modes to Google travel modes and drops past departure times', () => {
    const now = new Date('2030-01-01T00:00:00Z');
    const base = { action: 'route' as const, origin: { lat: 1, lng: 2 }, destination: { lat: 3, lng: 4 } };
    expect(routeBody({ ...base, mode: 'ride', departAt: '2030-02-01T02:00:00Z' }, now)).toMatchObject({ travelMode: 'DRIVE', departureTime: '2030-02-01T02:00:00Z' });
    expect(routeBody({ ...base, mode: 'transit', departAt: '2029-12-01T02:00:00Z' }, now)).not.toHaveProperty('departureTime');
    expect(routeBody({ ...base, mode: 'walk', departAt: '2030-02-01T02:00:00Z' }, now)).not.toHaveProperty('departureTime');
    // Bike (change request 54): Google's cycling mode, no departure time.
    expect(routeBody({ ...base, mode: 'bike', departAt: '2030-02-01T02:00:00Z' }, now)).toEqual(expect.objectContaining({ travelMode: 'BICYCLE' }));
    expect(routeBody({ ...base, mode: 'bike', departAt: '2030-02-01T02:00:00Z' }, now)).not.toHaveProperty('departureTime');
  });

  it('allows only the app\'s own sites in the browser', () => {
    expect(corsHeaders('https://jdstrapp.github.io')['Access-Control-Allow-Origin']).toBe('https://jdstrapp.github.io');
    expect(corsHeaders('https://evil.example')['Access-Control-Allow-Origin']).toBe('https://jdstrapp.github.io');
  });
});

describe('maps function: answers', () => {
  it('reads suggestions', () => {
    const s = suggestionsFrom({
      suggestions: [
        { placePrediction: { placeId: 'abc', text: { text: 'Pho 10, Ly Quoc Su, Hanoi' }, structuredFormat: { mainText: { text: 'Pho 10' }, secondaryText: { text: 'Ly Quoc Su, Hanoi' } } } },
        { queryPrediction: { text: { text: 'pho near me' } } },
      ],
    });
    expect(s).toEqual([{ placeId: 'abc', text: 'Pho 10, Ly Quoc Su, Hanoi', main: 'Pho 10', secondary: 'Ly Quoc Su, Hanoi' }]);
    expect(suggestionsFrom({})).toEqual([]);
  });

  it('a chosen place is an exact pin', () => {
    expect(pinFromDetails({ formattedAddress: '10 Ly Quoc Su', location: { latitude: 21.03, longitude: 105.85 } })).toEqual({ address: '10 Ly Quoc Su', lat: 21.03, lng: 105.85, pin_status: 'verified' });
    expect(pinFromDetails({})).toBeNull();
  });

  it('a looked-up address is exact only for a whole-address building match', () => {
    const res = (location_type: string, partial_match?: boolean, types: string[] = ['street_address']) => ({
      status: 'OK',
      results: [{ formatted_address: 'A', geometry: { location: { lat: 1, lng: 2 }, location_type }, partial_match, types }],
    });
    expect(pinFromGeocode(res('APPROXIMATE', false, ['airport', 'establishment']))?.pin_status).toBe('verified');
    expect(pinFromGeocode(res('APPROXIMATE', false, ['locality', 'political']))?.pin_status).toBe('approximate');
    expect(pinFromGeocode(res('ROOFTOP'))?.pin_status).toBe('verified');
    expect(pinFromGeocode(res('ROOFTOP', true))?.pin_status).toBe('approximate');
    expect(pinFromGeocode(res('RANGE_INTERPOLATED'))?.pin_status).toBe('verified');
    expect(pinFromGeocode(res('GEOMETRIC_CENTER'))?.pin_status).toBe('approximate');
    expect(pinFromGeocode(res('APPROXIMATE'))?.pin_status).toBe('approximate');
    expect(pinFromGeocode({ status: 'ZERO_RESULTS', results: [] })).toBeNull();
  });

  it('passes on the partial match and the address parts (change G)', () => {
    const pin = pinFromGeocode({
      status: 'OK',
      results: [{
        formatted_address: '5 Via Roma, 00184 Roma RM, Italy',
        partial_match: true,
        geometry: { location: { lat: 41.9, lng: 12.5 }, location_type: 'ROOFTOP' },
        types: ['street_address'],
        address_components: [{ long_name: '5', short_name: '5' }, { long_name: 'Rome', short_name: 'Roma' }, { long_name: '00184', short_name: '00184' }],
      }],
    });
    expect(pin?.partial).toBe(true);
    expect(pin?.parts).toEqual(['5', 'Rome', 'Roma', '00184']);
    const [p] = foundFrom({ places: [{ id: 'x', displayName: { text: 'Hotel Roma' }, formattedAddress: 'Via Roma 5', location: { latitude: 41.9, longitude: 12.5 }, types: ['lodging'], addressComponents: [{ longText: 'Via Roma', shortText: 'Via Roma' }] }] });
    expect(p.parts).toEqual(['Hotel Roma', 'Via Roma']);
  });

  it('reads a travel leg', () => {
    expect(legFrom({ routes: [{ duration: '1530s', distanceMeters: 2100, polyline: { encodedPolyline: 'abc' } }] }, 'walk')).toEqual({ mode: 'walk', minutes: 26, meters: 2100, polyline: 'abc' });
    expect(legFrom({ routes: [] }, 'transit')).toBeNull();
    expect(legFrom({}, 'transit')).toBeNull();
  });
});

describe('maps function: place search', () => {
  it('narrows to airports and keeps the trip area as a preference', () => {
    const r = parseRequest({ action: 'find', query: 'TPE Taipei airport', kind: 'airport', near: { lat: 25, lng: 121.5 } });
    expect(r).toEqual({ action: 'find', query: 'TPE Taipei airport', kind: 'airport', near: { lat: 25, lng: 121.5 } });
    expect(parseRequest({ action: 'find', query: 'x', kind: 'casino' })).toEqual({ action: 'find', query: 'x', kind: null, near: null });
    const b = searchBody(r as Extract<typeof r, { action: 'find' }>);
    expect(b).toMatchObject({ textQuery: 'TPE Taipei airport', pageSize: 5, includedType: 'airport', strictTypeFiltering: true });
    expect(b.locationBias?.circle.center).toEqual({ latitude: 25, longitude: 121.5 });
  });
  it('turns places into pins: a building is exact, a town is approximate', () => {
    const found = foundFrom({
      places: [
        { id: 'a', displayName: { text: 'Taiwan Taoyuan International Airport' }, formattedAddress: 'Dayuan, Taoyuan', location: { latitude: 25.08, longitude: 121.23 }, types: ['airport', 'point_of_interest'] },
        { id: 'b', displayName: { text: 'Taipei' }, formattedAddress: 'Taipei, Taiwan', location: { latitude: 25.03, longitude: 121.56 }, types: ['locality', 'political'] },
        { id: 'c', displayName: { text: 'broken' } },
      ],
    });
    expect(found.map((f) => [f.placeId, f.pin_status])).toEqual([
      ['a', 'verified'],
      ['b', 'approximate'],
    ]);
    expect(found[0].name).toBe('Taiwan Taoyuan International Airport');
    expect(foundFrom(null)).toEqual([]);
  });
});

describe('maps function: local language (owner, Dec 13, 2026)', () => {
  it('checks the request and asks Google in that language', () => {
    expect(parseRequest({ action: 'local', placeId: 'ChIJabc', language: 'zh-TW' })).toEqual({ action: 'local', placeId: 'ChIJabc', language: 'zh-TW' });
    expect(typeof parseRequest({ action: 'local', placeId: 'ChIJabc', language: 'vi; drop' })).toBe('string');
    expect(localUrl({ action: 'local', placeId: 'ChIJabc', language: 'vi' })).toBe('https://places.googleapis.com/v1/places/ChIJabc?languageCode=vi');
  });
  it('reads the name and address', () => {
    expect(localFrom({ displayName: { text: '台北101' }, formattedAddress: '110台北市信義區信義路五段7號' })).toEqual({ name: '台北101', address: '110台北市信義區信義路五段7號' });
    expect(localFrom({})).toBeNull();
  });
});

describe('place ID refresh (Phase 7)', () => {
  it('accepts a place ID and reads the current one', async () => {
    const m = await import('../supabase/functions/maps/logic');
    expect(m.parseRequest({ action: 'refreshId', placeId: 'ChIJ_abc-1' })).toEqual({ action: 'refreshId', placeId: 'ChIJ_abc-1' });
    expect(m.parseRequest({ action: 'refreshId', placeId: 'bad id!' })).toBe('refreshId needs placeId.');
    expect(m.refreshedIdFrom({ id: 'ChIJnew' })).toBe('ChIJnew');
    expect(m.refreshedIdFrom({})).toBeNull();
    expect(m.ID_FIELDS).toBe('id');
  });
});
