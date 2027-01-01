import { describe, expect, it } from 'vitest';

import { articleAmong, googlePhotos, matchingArticle, nearbyPhotosFit, roughly, sameName, wikiPhotosFrom } from '../src/features/travel/photos';
import { fileUrl, imageFileFrom, itemFrom, photoNames } from '../src/features/trips/tripPhotoLookup';
import { parseRequest, photoFrom, photoMediaUrl, photoRefsFrom } from '../supabase/functions/maps/logic';

describe('Wikimedia photos (change request 55)', () => {
  it('matches an article by a distinctive word of the name, not by words like Museum', () => {
    expect(sameName(['Ben Thanh Market'], 'Bến Thành Market')).toBe(true);
    expect(sameName(['War Remnants Museum'], 'War Remnants Museum')).toBe(true);
    expect(sameName(['Fine Arts Museum'], 'Ho Chi Minh City Museum')).toBe(false);
    expect(sameName(['Pho Hoa'], 'Saigon Opera House')).toBe(false);
  });

  it('picks the nearest matching article', () => {
    const json = {
      query: {
        geosearch: [
          { title: 'Saigon Central Post Office', dist: 40 },
          { title: 'Notre-Dame Cathedral Basilica of Saigon', dist: 120 },
        ],
      },
    };
    expect(matchingArticle(json, { title: 'Notre Dame Cathedral', local_name: null })).toBe('Notre-Dame Cathedral Basilica of Saigon');
    expect(matchingArticle(json, { title: 'Pho 2000', local_name: null })).toBeNull();
    expect(matchingArticle(null, { title: 'x', local_name: null })).toBeNull();
  });

  it('keeps JPEG photos only, with the photographer and licence', () => {
    const json = {
      query: {
        pages: [
          {
            imageinfo: [
              {
                thumburl: 'https://upload.wikimedia.org/a.jpg',
                mime: 'image/jpeg',
                descriptionurl: 'https://commons.wikimedia.org/wiki/File:A.jpg',
                extmetadata: { Artist: { value: '<a href="x">Jane Doe</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } },
              },
            ],
          },
          { imageinfo: [{ thumburl: 'https://upload.wikimedia.org/logo.svg.png', mime: 'image/svg+xml' }] },
          { imageinfo: [{ url: 'https://upload.wikimedia.org/b.jpg', mime: 'image/jpeg' }] },
        ],
      },
    };
    expect(wikiPhotosFrom(json)).toEqual([
      {
        uri: 'https://upload.wikimedia.org/a.jpg',
        credit: 'Photo: Jane Doe · CC BY-SA 4.0 · Wikimedia Commons',
        link: 'https://commons.wikimedia.org/wiki/File:A.jpg',
        source: 'wikimedia',
      },
      { uri: 'https://upload.wikimedia.org/b.jpg', credit: 'Photo: Wikimedia Commons', link: null, source: 'wikimedia' },
    ]);
  });

  it('uses photos taken nearby only for sights', () => {
    expect(nearbyPhotosFit({ type: 'Sites' })).toBe(true);
    expect(nearbyPhotosFit({ type: 'Restaurants' })).toBe(false);
  });
});

describe('Google photos through the maps service (change request 55)', () => {
  it('asks for photos by place ID only', () => {
    expect(parseRequest({ action: 'photos', placeId: 'ChIJ123' })).toEqual({ action: 'photos', placeId: 'ChIJ123' });
    expect(parseRequest({ action: 'photos', placeId: '../x' })).toBe('photos needs placeId.');
  });
  it('takes at most four photos with their photographer, and a key-free image link', () => {
    const refs = photoRefsFrom({
      photos: [
        { name: 'places/ChIJ1/photos/AbC', authorAttributions: [{ displayName: 'Sam', uri: 'https://maps.google.com/contrib/1' }] },
        { name: 'bad/name' },
        ...Array.from({ length: 5 }, (_, i) => ({ name: `places/ChIJ1/photos/P${i}` })),
      ],
    });
    expect(refs).toHaveLength(4);
    expect(refs[0]).toEqual({ name: 'places/ChIJ1/photos/AbC', credit: 'Sam', creditUrl: 'https://maps.google.com/contrib/1' });
    expect(photoMediaUrl('places/ChIJ1/photos/AbC')).toBe('https://places.googleapis.com/v1/places/ChIJ1/photos/AbC/media?maxWidthPx=800&skipHttpRedirect=true');
    expect(photoFrom(refs[0], { photoUri: 'https://lh3.googleusercontent.com/x' })).toEqual({
      uri: 'https://lh3.googleusercontent.com/x',
      credit: 'Sam',
      creditUrl: 'https://maps.google.com/contrib/1',
    });
    expect(photoFrom(refs[0], {})).toBeNull();
    expect(googlePhotos([{ uri: 'https://x', credit: null, creditUrl: null }])[0].credit).toBe('Photo: Google · Google');
  });
});

describe('the trip picture (change request 56)', () => {
  it('tries the trip name, then the places in order, once each and not In flight', () => {
    const places = [
      { id: 'b', name: 'Taipei', sort_order: 2 },
      { id: 'a', name: 'In flight', sort_order: 1 },
      { id: 'c', name: 'Hanoi', sort_order: 3 },
      { id: 'd', name: 'Hanoi', sort_order: 5 },
    ];
    expect(photoNames({ name: 'Vietnam', places })).toEqual(['Vietnam', 'Taipei', 'Hanoi']);
  });
  it('reads the article, its Wikidata image and skips disambiguation pages', () => {
    expect(itemFrom({ query: { pages: [{ pageprops: { wikibase_item: 'Q172' } }] } })).toBe('Q172');
    expect(itemFrom({ query: { pages: [{ missing: true }] } })).toBeNull();
    expect(itemFrom({ query: { pages: [{ pageprops: { wikibase_item: 'Q1', disambiguation: '' } }] } })).toBeNull();
    expect(imageFileFrom({ claims: { P18: [{ mainsnak: { datavalue: { value: 'Toronto skyline.jpg' } } }] } })).toBe('Toronto skyline.jpg');
    expect(imageFileFrom({ claims: {} })).toBeNull();
    expect(fileUrl('Toronto skyline.jpg')).toContain('titles=File%3AToronto%20skyline.jpg');
  });
});

describe('photos of a place Claude named (change request 94)', () => {
  it('takes the article among the pages it read, only when it is about that place', () => {
    const pages = [{ url: 'https://vietnam.travel/x' }, { url: 'https://en.wikipedia.org/wiki/Hanoi' }, { url: 'https://en.wikipedia.org/wiki/Ho%C3%A0n_Ki%E1%BA%BFm_Lake#History' }];
    expect(articleAmong(pages, ['Hoan Kiem Lake', null])).toBe('Hoàn Kiếm Lake');
    expect(articleAmong(pages, ['Turtle Tower'])).toBeNull();
    expect(articleAmong([{ url: 'https://en.wikipedia.org/wiki/%E0%A4%A' }], ['x'])).toBeNull();
  });
  it('asks with a rough position, not where you stand', () => {
    expect(roughly({ lat: 21.028511, lng: 105.852049 })).toEqual({ lat: 21.029, lng: 105.852 });
  });
});
