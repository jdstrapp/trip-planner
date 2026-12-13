// The place Guide (change L, Dec 12, 2026): seven plain-text sections, each saved on its own.
// Pure code (tested in tests/planning.test.ts).
import type { PlaceGuide } from '@/data/models';
import { formatDate } from '@/domain/dates';
import type { AiFields } from '@/domain/review';
import { isValidTimeZone } from '@/domain/time';

export type GuideKey = 'visa_border_rules' | 'weather_clothing' | 'currency_exchange' | 'language' | 'ride_apps' | 'health_advisories' | 'scams';
export type Section = { key: GuideKey; title: string; hint: string };

export const GUIDE_SECTIONS: Section[] = [
  { key: 'visa_border_rules', title: 'Visa and border', hint: 'Entry rules for this country, with links to the official pages.' },
  { key: 'weather_clothing', title: 'Weather and clothing', hint: 'Typical conditions for your dates (not a forecast) and what to pack.' },
  { key: 'currency_exchange', title: 'Local currency', hint: 'The currency, cash or card, ATMs, tipping.' },
  { key: 'language', title: 'Language and key phrases', hint: 'The language, then useful phrases, one per line: Xin chào = Hello.' },
  { key: 'ride_apps', title: 'Ride apps', hint: 'Which apps work here, and getting to and from the airport.' },
  { key: 'health_advisories', title: 'Health advisory', hint: 'Vaccines, water, travel advisories, with links to the official pages.' },
  { key: 'scams', title: 'Scams', hint: 'Common scams and how to avoid them.' },
];

/** Text as saved: trimmed, and null when empty. */
export function cleanText(s: string): string | null {
  const t = s.replace(/\s+$/gm, '').trim();
  return t ? t : null;
}

export function checkCurrency(s: string): { value: string | null } | { error: string } {
  const t = s.trim();
  if (!t) return { value: null };
  return /^[A-Za-z]{3}$/.test(t) ? { value: t.toUpperCase() } : { error: 'Use the three-letter code, e.g. VND.' };
}

export function checkZone(s: string): { value: string | null } | { error: string } {
  const t = s.trim();
  if (!t) return { value: null };
  return isValidTimeZone(t) ? { value: t } : { error: 'Enter a time zone such as Asia/Ho_Chi_Minh.' };
}

/** Text split into plain parts and web addresses, so the addresses can be clicked. */
export function linkParts(text: string): { text: string; url?: string }[] {
  const out: { text: string; url?: string }[] = [];
  const re = /\b(https?:\/\/[^\s<>"]+|www\.[^\s<>"]+)/gi;
  let last = 0;
  for (const m of text.matchAll(re)) {
    // A full stop, comma or bracket at the end belongs to the sentence, not the address.
    const raw = m[0].replace(/[.,;:!?)\]]+$/, '');
    const at = m.index ?? 0;
    if (at > last) out.push({ text: text.slice(last, at) });
    out.push({ text: raw, url: raw.toLowerCase().startsWith('www.') ? `https://${raw}` : raw });
    last = at + raw.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** "Checked gov.uk, Dec 12, 2026" while a section Claude filled waits for the owner. */
export function checkedLine(ai: AiFields, sources: Record<string, string>, key: GuideKey): string | null {
  const at = ai[key];
  if (!at) return null;
  const date = /^\d{4}-\d{2}-\d{2}/.test(at) ? formatDate(at.slice(0, 10), { year: true }) : null;
  const src = sources[key]?.trim();
  return [src ? `Checked ${src}` : 'Filled by Claude', date].filter(Boolean).join(', ');
}

/** The change when the owner saves a section: its text, and its To check mark and source cleared. */
export function sectionPatch(guide: Pick<PlaceGuide, 'ai_fields' | 'sources'> | undefined, key: GuideKey, text?: string) {
  const ai = { ...(guide?.ai_fields ?? {}) };
  const sources = { ...(guide?.sources ?? {}) };
  delete ai[key];
  delete sources[key];
  return { ...(text !== undefined ? { [key]: cleanText(text) } : {}), ai_fields: ai, sources };
}
