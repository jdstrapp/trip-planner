import { describe, expect, it } from 'vitest';

import type { Entry } from '../src/data/models';
import { alreadySaved, placeFromMapUrl, readShare } from '../src/domain/share';

describe('what another app shares', () => {
  it('reads Google Maps: the name with a short link, or the name behind it', () => {
    expect(readShare(['Bun Cha 34\nhttps://maps.app.goo.gl/AbC123'])).toMatchObject({ title: 'Bun Cha 34', url: 'https://maps.app.goo.gl/AbC123', place: true, guessed: false, note: '' });
    expect(readShare(['https://maps.app.goo.gl/AbC123'], 'https://www.google.com/maps/place/Temple+of+Literature/@21.02,105.83,17z/data=x')).toMatchObject({ title: 'Temple of Literature', guessed: true, place: true });
    expect(readShare(['https://maps.app.goo.gl/AbC123'])).toMatchObject({ title: '', place: true });
  });

  it('reads Apple Maps, but not bare coordinates as a name', () => {
    expect(placeFromMapUrl('https://maps.apple.com/?name=Long%20Bien%20Bridge&ll=21.04,105.86')).toBe('Long Bien Bridge');
    expect(placeFromMapUrl('https://maps.google.com/?q=21.02,105.83')).toBeNull();
    expect(placeFromMapUrl('https://example.com/?q=shoes')).toBeNull();
  });

  it('guesses a name and kind from a page address, marked as a guess', () => {
    expect(readShare(['https://guide.michelin.com/en/ha-noi/restaurant/tam-vi'])).toMatchObject({ title: 'Tam Vi', type: 'Restaurants', guessed: true, place: false });
    expect(readShare(['https://example.com/old-town-walking-tour'])).toMatchObject({ type: 'Tours and tickets' });
  });

  it('leaves the name empty for a post, and keeps the words with it', () => {
    expect(readShare(['https://www.instagram.com/p/CxYz_12/?igsh=1'])).toMatchObject({ title: '', guessed: true });
    const s = readShare(['Best coffee in town\nTry the egg coffee https://www.instagram.com/p/CxYz/).']);
    expect(s).toMatchObject({ title: 'Best coffee in town', url: 'https://www.instagram.com/p/CxYz/', note: 'Try the egg coffee', type: 'Cafés and treats' });
  });

  it('takes plain text, and nothing from nothing', () => {
    expect(readShare(['Hoan Kiem Lake'])).toMatchObject({ title: 'Hoan Kiem Lake', url: '', guessed: false });
    expect(readShare([null, ' '])).toBeNull();
  });

  it('knows a link that is already on the trip', () => {
    const e = { id: 'a', archived_at: null, website: 'https://example.com/x/', source_url: null, reserve_url: null } as Entry;
    expect(alreadySaved([e], 'https://example.com/x')?.id).toBe('a');
    expect(alreadySaved([{ ...e, archived_at: 'x' }], 'https://example.com/x')).toBeNull();
    expect(alreadySaved([e], '')).toBeNull();
  });
});
