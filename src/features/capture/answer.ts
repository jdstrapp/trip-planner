// How a What's this? answer is worded on the phone and read aloud. Plain code, tested in
// tests/capture.test.ts.
import type { Answer } from '@/data/whatsThis';
import type { About } from '@/domain/journal';

export const SURE_LINE: Record<Answer['sure'], string> = { sure: 'This is', likely: 'This is probably', unsure: 'Not certain, but this may be' };

/** Hours and fees with when and whether they were checked; null when Claude found neither. */
export function hoursLine(a: Pick<Answer, 'hours' | 'fees' | 'hours_source'>, day: string): string | null {
  const facts = [a.hours ? `Hours: ${a.hours}` : null, a.fees ? `Fee: ${a.fees}` : null].filter(Boolean).map((s) => s!.replace(/\.$/, ''));
  if (!facts.length) return null;
  return `${facts.join('. ')}. ${a.hours_source ? `Read on ${day}` : 'Not confirmed: no page found that says so'}.`;
}

/** The answer read aloud: the guide's talk, which names the place itself. Doubt is said first. */
export function answerSpeech(a: Answer): string {
  const stop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
  return [a.sure === 'sure' ? '' : `${SURE_LINE[a.sure]} ${a.name}`, a.story, a.go_in === 'yes' ? 'You can go in.' : a.go_in === 'no' ? 'You cannot go in.' : '', a.visiting ?? '']
    .map((s) => s.trim())
    .filter(Boolean)
    .map(stop)
    .join(' ');
}

/** The line about visiting; null for an outdoor place with nothing to add. */
export function visitLine(a: Pick<Answer, 'go_in' | 'visiting'>): string | null {
  if (a.go_in === 'open') return a.visiting;
  const can = a.go_in === 'yes' ? 'You can go in.' : a.go_in === 'no' ? 'You cannot go in.' : 'Not known whether you can go in.';
  return a.visiting ? `${can} ${a.visiting}` : can;
}

/** A description for the idea saved from an answer. */
export const ideaDescription = (a: Answer): string => [a.story, a.visiting ?? ''].filter(Boolean).join('\n\n').slice(0, 4000);

/** The first paragraph of a talk: the journal's description, to edit (change request 96). */
export const firstParagraph = (text: string): string => text.trim().split(/\n\s*\n/)[0].trim();

/** The part of an answer the journal keeps: the talk and its pages. Hours and fees go out of date. */
export const keptAnswer = (a: Answer, now: Date): About => ({ name: a.name, sure: a.sure, text: a.story, sources: a.sources.filter((s) => s.url.length <= 1000), asked_at: now.toISOString() });
