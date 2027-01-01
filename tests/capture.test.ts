import { describe, expect, it } from 'vitest';

import { phoneKind } from '../src/domain/entryTypes';
import { answerSpeech, firstParagraph, hoursLine, ideaDescription, keptAnswer, visitLine } from '../src/features/capture/answer';

const a = { sure: 'likely' as const, name: 'Old gate', local_name: null, story: 'A city gate, built in 1749', go_in: 'yes' as const, visiting: null, hours: '08:00 to 17:00.', fees: '30,000 VND', hours_source: 'https://example.com', others: [], sources: [] };

describe("What's this? on the phone", () => {
  it('dates hours and fees, or says they are not confirmed', () => {
    expect(hoursLine(a, 'Feb 17, 2027')).toBe('Hours: 08:00 to 17:00. Fee: 30,000 VND. Read on Feb 17, 2027.');
    expect(hoursLine({ ...a, hours_source: null }, 'Feb 17, 2027')).toContain('Not confirmed');
    expect(hoursLine({ ...a, hours: null, fees: null }, 'x')).toBeNull();
  });
  it('reads the talk aloud, saying first when it is not certain', () => {
    expect(answerSpeech(a)).toBe('This is probably Old gate. A city gate, built in 1749. You can go in.');
    expect(answerSpeech({ ...a, sure: 'sure', go_in: 'open' })).toBe('A city gate, built in 1749.');
  });
  it('says nothing about going in for an outdoor place', () => {
    expect(visitLine({ go_in: 'open', visiting: null })).toBeNull();
    expect(visitLine({ go_in: 'yes', visiting: 'Cover your shoulders.' })).toBe('You can go in. Cover your shoulders.');
    expect(visitLine({ go_in: 'unknown', visiting: null })).toMatch(/Not known/);
  });
  it('keeps the talk in a saved idea', () => {
    expect(ideaDescription({ ...a, visiting: 'Cover your shoulders.' })).toBe('A city gate, built in 1749\n\nCover your shoulders.');
  });
  it('keeps the talk and its pages in the journal, not the hours (change request 92)', () => {
    const kept = keptAnswer({ ...a, hours: '9 to 5' }, new Date('2030-05-01T12:00:00Z'));
    expect(kept).toEqual({ name: a.name, sure: a.sure, text: a.story, sources: a.sources, asked_at: '2030-05-01T12:00:00.000Z' });
  });
});

describe('what the journal takes from an answer (change requests 96 and 99)', () => {
  it('uses the first paragraph as the description', () => {
    expect(firstParagraph('You are at the lake.\nIt is green.\n\nLong ago…\n\nLook for the turtle.')).toBe('You are at the lake.\nIt is green.');
    expect(firstParagraph('One only. ')).toBe('One only.');
  });
  it('saves a café with the restaurants and a market with the shops, and leaves the rest', () => {
    expect(['Cafés and treats', 'Markets', 'Sites', 'Tours and tickets'].map(phoneKind)).toEqual(['Restaurants', 'Shopping', 'Sites', 'Tours and tickets']);
  });
});
