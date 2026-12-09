// Guide sections and the conversion between form text and stored guide values.
// Pure code (tested in tests/planning.test.ts).
import type { PlaceGuide, PlaceGuidePatch } from '@/data/models';
import { isValidTimeZone } from '@/domain/time';

export type Key = keyof PlaceGuidePatch;
export type FieldDef = { key: Key; label: string; kind: 'text' | 'list' | 'phrases' | 'short'; hint?: string };
export type Section = { id: string; title: string; fields: FieldDef[] };

export const GUIDE_SECTIONS: Section[] = [
  { id: 'visa', title: 'Visa and border rules', fields: [{ key: 'visa_border_rules', label: 'Visa and border rules', kind: 'text', hint: 'Entry rules for this country. Add official links under Health and advisories.' }] },
  { id: 'weather', title: 'Weather and clothing', fields: [{ key: 'weather_clothing', label: 'Weather and clothing', kind: 'text', hint: 'Typical conditions for your dates; not a forecast.' }] },
  {
    id: 'airport',
    title: 'Airport',
    fields: [
      { key: 'airport_arrival', label: 'Arriving', kind: 'text' },
      { key: 'airport_departure', label: 'Leaving', kind: 'text' },
    ],
  },
  {
    id: 'currency',
    title: 'Currency',
    fields: [
      { key: 'currency_code', label: 'Currency code', kind: 'short', hint: 'Three letters, e.g. VND.' },
      { key: 'currency_exchange', label: 'Exchange and payment notes', kind: 'text' },
    ],
  },
  { id: 'scams', title: 'Scams', fields: [{ key: 'scams', label: 'Scams and cautions', kind: 'text' }] },
  {
    id: 'language',
    title: 'Language and ride apps',
    fields: [
      { key: 'language', label: 'Language', kind: 'short' },
      { key: 'time_zone', label: 'Time zone', kind: 'short', hint: 'e.g. Asia/Ho_Chi_Minh' },
      { key: 'ride_apps', label: 'Ride apps', kind: 'list', hint: 'One per line.' },
      { key: 'phrases', label: 'Useful phrases', kind: 'phrases', hint: 'One per line: phrase = meaning' },
    ],
  },
  {
    id: 'health',
    title: 'Health and advisories',
    fields: [
      { key: 'health_advisories', label: 'Health and travel advisories', kind: 'text' },
      { key: 'official_links', label: 'Official links', kind: 'list', hint: 'One link per line.' },
    ],
  },
];

export type GuideValue = PlaceGuide[Key];

export function toText(kind: FieldDef['kind'], v: GuideValue | undefined): string {
  if (v == null) return '';
  if (kind === 'list') return (v as string[]).join('\n');
  if (kind === 'phrases') return (v as PlaceGuide['phrases']).map((x) => (x.meaning ? `${x.phrase} = ${x.meaning}` : x.phrase)).join('\n');
  return String(v);
}

/** Text from the form back to a guide value; returns an error message for invalid input. */
export function fromText(def: FieldDef, s: string): { value: GuideValue } | { error: string } {
  const t = s.trim();
  const lines = t
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  switch (def.kind) {
    case 'list':
      if (def.key === 'official_links' && lines.some((l) => !/^https?:\/\/\S+$/i.test(l))) return { error: 'Each link must start with https:// (one per line).' };
      return { value: lines };
    case 'phrases':
      return {
        value: lines.map((l) => {
          const [phrase, ...rest] = l.split('=');
          const meaning = rest.join('=').trim();
          return meaning ? { phrase: phrase.trim(), meaning } : { phrase: phrase.trim() };
        }),
      };
    default:
      if (def.key === 'currency_code' && t && !/^[A-Za-z]{3}$/.test(t)) return { error: 'Use the three-letter code, e.g. VND.' };
      if (def.key === 'time_zone' && t && !isValidTimeZone(t)) return { error: 'Enter a time zone such as Asia/Ho_Chi_Minh.' };
      return { value: t ? (def.key === 'currency_code' ? t.toUpperCase() : t) : null };
  }
}

export const isEmpty = (v: GuideValue | undefined) => v == null || (Array.isArray(v) && v.length === 0) || v === '';
