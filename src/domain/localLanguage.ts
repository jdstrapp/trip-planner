// Local-language name and address (owner, Dec 13, 2026): every Planned hotel and restaurant gets
// its name and address in the local language from Google, to show a driver or a passer-by.
// Ordinary code: a fixed table of countries and Google language codes. Pure (tested).
import type { Entry } from '@/data/models';

/** Google language code by country; countries where English addresses are the norm are left out. */
const LANGUAGES: Record<string, string> = {
  vietnam: 'vi',
  'viet nam': 'vi',
  taiwan: 'zh-TW',
  'hong kong': 'zh-HK',
  macau: 'zh-TW',
  macao: 'zh-TW',
  china: 'zh-CN',
  japan: 'ja',
  'south korea': 'ko',
  korea: 'ko',
  thailand: 'th',
  cambodia: 'km',
  laos: 'lo',
  myanmar: 'my',
  indonesia: 'id',
  malaysia: 'ms',
  mongolia: 'mn',
  nepal: 'ne',
  'sri lanka': 'si',
  india: 'hi',
  israel: 'iw',
  jordan: 'ar',
  egypt: 'ar',
  morocco: 'ar',
  'united arab emirates': 'ar',
  turkey: 'tr',
  greece: 'el',
  russia: 'ru',
  ukraine: 'uk',
  georgia: 'ka',
  armenia: 'hy',
  france: 'fr',
  spain: 'es',
  mexico: 'es',
  argentina: 'es',
  chile: 'es',
  peru: 'es',
  colombia: 'es',
  portugal: 'pt',
  brazil: 'pt',
  italy: 'it',
  germany: 'de',
  austria: 'de',
  switzerland: 'de',
  netherlands: 'nl',
  belgium: 'nl',
  denmark: 'da',
  sweden: 'sv',
  norway: 'no',
  finland: 'fi',
  iceland: 'is',
  poland: 'pl',
  czechia: 'cs',
  'czech republic': 'cs',
  hungary: 'hu',
  croatia: 'hr',
};

export function localLanguage(country: string | null | undefined): string | null {
  return country ? LANGUAGES[country.trim().toLowerCase()] ?? null : null;
}

/** Hotels and restaurants, once they are Planned. */
const LOCAL_TYPES = new Set(['Stay', 'Restaurants']);

/**
 * The Google place to ask in the local language, when this entry should get its local name and
 * address now: a Planned hotel or restaurant, matched by Google without a Check flag, in a
 * country with a local language, and with no local address yet (the owner's own is kept).
 */
export function needsLocal(e: Entry, country: string | null | undefined): { placeId: string; language: string } | null {
  if (e.archived_at || e.stage !== 'planned' || !LOCAL_TYPES.has(e.type) || (e.local_address ?? '').trim()) return null;
  const placeId = e.address_lookup && !e.address_lookup.flag ? e.address_lookup.place_id ?? null : null;
  const language = localLanguage(country);
  return placeId && language ? { placeId, language } : null;
}
