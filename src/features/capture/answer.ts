// How a What's this? answer is worded on the phone and read aloud. Plain code, tested in
// tests/capture.test.ts.
import type { Answer } from '@/data/whatsThis';

export const SURE_LINE: Record<Answer['sure'], string> = { sure: 'This is', likely: 'This is probably', unsure: 'Not certain, but this may be' };

/** Hours and fees with when and whether they were checked; null when Claude found neither. */
export function hoursLine(a: Pick<Answer, 'hours' | 'fees' | 'hours_source'>, day: string): string | null {
  const facts = [a.hours ? `Hours: ${a.hours}` : null, a.fees ? `Fee: ${a.fees}` : null].filter(Boolean).map((s) => s!.replace(/\.$/, ''));
  if (!facts.length) return null;
  return `${facts.join('. ')}. ${a.hours_source ? `Read on ${day}` : 'Not confirmed: no page found that says so'}.`;
}

/** The answer read aloud, like a guide: no links, no "legend" mixed into the history. */
export function answerSpeech(a: Answer): string {
  const stop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
  return [`${SURE_LINE[a.sure]} ${stop(a.name)}`, a.what, a.history, a.legends ? `There is a legend. ${a.legends}` : '', a.go_in === 'yes' ? 'You can go in.' : a.go_in === 'no' ? 'You cannot go in.' : '', a.visiting ?? '']
    .map((s) => s.trim())
    .filter(Boolean)
    .map(stop)
    .join(' ');
}

/** A description for the idea saved from an answer: what it is, then its history. */
export const ideaDescription = (a: Answer): string => [a.what, a.history, a.legends ? `Legend: ${a.legends}` : '', a.visiting ?? ''].filter(Boolean).join('\n\n').slice(0, 4000);
