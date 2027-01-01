import { describe, expect, it } from 'vitest';

import type { Entry } from '../src/data/models';
import { alreadySaved, guessTrip, openTrips, pageWorthReading, placeFromMapUrl, readPage, readShare, sameName, splitNameAddress, withPage } from '../src/domain/share';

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

describe('what the shared page or map says (change request 86)', () => {
  const page = (head: string) => `<!doctype html><html><head>${head}</head><body></body></html>`;

  it('splits the name and address Google Maps gives as one text', () => {
    expect(readShare(['https://maps.app.goo.gl/x'], 'https://www.google.com/maps/place/Roundhouse+Park,+255+Bremner+Blvd,+Toronto,+ON+M5V+3M9/data=x')).toMatchObject({ title: 'Roundhouse Park', address: '255 Bremner Blvd, Toronto, ON M5V 3M9' });
    expect(splitNameAddress('Salt, Fat and Heat')).toEqual({ name: 'Salt, Fat and Heat', address: '' });
    expect(splitNameAddress('255 Bremner Blvd, Toronto, ON')).toEqual({ name: '255 Bremner Blvd, Toronto, ON', address: '' });
  });

  it('names a home page by its title, not its web address', () => {
    const raw = readShare(['https://www.cntower.ca/'])!;
    expect(raw.title).toBe('cntower.ca');
    expect(pageWorthReading(raw)).toBe(true);
    expect(withPage(raw, readPage(page('<title>Home | CN Tower</title>')))).toMatchObject({ title: 'CN Tower', guessed: true });
    expect(withPage(raw, null).title).toBe('cntower.ca');
  });

  it('reads the address a page gives for its place', () => {
    const ld = { '@graph': [{ '@type': 'WebSite', name: 'Eat Hanoi' }, { '@type': ['Restaurant'], name: 'Tầm Vị', address: { '@type': 'PostalAddress', streetAddress: '4B Yên Thế', addressLocality: 'Hà Nội', addressCountry: 'VN' } }] };
    expect(readPage(page(`<meta content="Best food" property="og:title"><script type="application/ld+json">${JSON.stringify(ld)}</script>`))).toEqual({ title: 'Tầm Vị', address: '4B Yên Thế, Hà Nội, VN' });
  });

  it('takes no address from a list of places, broken data, or a blocked page', () => {
    const many = ['A', 'B'].map((x) => ({ '@type': 'Restaurant', name: `${x} Bistro`, address: '1 Main St' }));
    expect(readPage(page(`<title>Best bistros - Eater</title><script type="application/ld+json">${JSON.stringify(many)}</script>`))).toEqual({ title: 'Best bistros', address: '' });
    expect(readPage(page('<script type="application/ld+json">{oops</script><meta property=og:title content="Caf&eacute; Gi&#7843;ng &amp; co">'))).toEqual({ title: 'Café Giảng & co', address: '' });
    expect(readPage(page('<title>Just a moment...</title>'))).toBeNull();
  });

  it('uses the words of a search, and does not read that page', () => {
    const s = readShare(['https://www.google.com/search?q=bun+cha+34&hl=en'])!;
    expect(s.title).toBe('bun cha 34');
    expect(pageWorthReading(s)).toBe(false);
  });

  it('accepts a result only under the same name', () => {
    expect(sameName('CN Tower', 'cn tower')).toBe(true);
    expect(sameName('Temple of Literature', 'Temple Of Literature - Van Mieu')).toBe(true);
    expect(sameName('CN Tower', 'Ripley’s Aquarium')).toBe(false);
    expect(sameName('Art', 'Smart Bar')).toBe(false);
  });
});

describe('the trip a share goes to (change request 95)', () => {
  const trip = (id: string, name: string, start: string | null, end: string | null, places: string[], archived: string | null = null) => ({ id, name, exact_start_date: start, exact_end_date: end, archived_at: archived, places: places.map((p) => ({ name: p })) });
  const trips = [
    trip('undated', 'Portugal', null, null, ['Lisbon']),
    trip('later', 'Vietnam', '2027-02-15', '2027-03-02', ['Hanoi', 'In flight']),
    trip('next', 'Toronto', '2027-01-10', '2027-01-12', ['Toronto']),
    trip('past', 'Italy', '2026-05-01', '2026-05-09', ['Rome']),
    trip('archived', 'Japan', '2027-06-01', '2027-06-09', ['Kyoto'], 'x'),
  ];
  const open = openTrips(trips, '2027-01-01');
  const said = (title: string, address = '') => guessTrip(open, { title, address, note: '', url: '' })?.id;

  it('offers only trips running or coming, the next one first', () => {
    expect(open.map((t) => t.id)).toEqual(['next', 'later', 'undated']);
  });
  it('takes the trip whose place or country is in what was shared, else the next one', () => {
    expect(said('Bun Cha 34', '34 Hang Than, Ba Dinh, Ha Noi')).toBe('later');
    expect(said('Cafe', 'Some street, Việt Nam')).toBe('later');
    expect(said('Time Out Market Lisbon')).toBe('undated');
    expect(said('A bakery')).toBe('next');
    expect(said('Romeo and Juliet')).toBe('next');
    expect(guessTrip([], { title: 'x', address: '', note: '', url: '' })).toBeNull();
  });
  it('takes the picture a page gives for itself, over https only', () => {
    const page = (src: string) => readPage(`<title>CN Tower</title><meta property="og:image" content="${src}">`);
    expect(page('https://x.ca/a.jpg')?.image).toBe('https://x.ca/a.jpg');
    expect(page('http://x.ca/a.jpg')).toEqual({ title: 'CN Tower', address: '' });
  });
});
