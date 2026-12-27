import { describe, expect, it } from 'vitest';

import { answerSpeech, hoursLine, ideaDescription } from '../src/features/capture/answer';

const a = { sure: 'likely' as const, name: 'Old gate', local_name: null, what: 'A city gate.', history: 'Built in 1749', legends: 'A turtle lives below.', go_in: 'yes' as const, visiting: null, hours: '08:00 to 17:00.', fees: '30,000 VND', hours_source: 'https://example.com', others: [], sources: [] };

describe("What's this? on the phone", () => {
  it('dates hours and fees, or says they are not confirmed', () => {
    expect(hoursLine(a, 'Feb 17, 2027')).toBe('Hours: 08:00 to 17:00. Fee: 30,000 VND. Read on Feb 17, 2027.');
    expect(hoursLine({ ...a, hours_source: null }, 'Feb 17, 2027')).toContain('Not confirmed');
    expect(hoursLine({ ...a, hours: null, fees: null }, 'x')).toBeNull();
  });
  it('reads aloud in whole sentences, with the legend apart', () => {
    expect(answerSpeech(a)).toBe('This is probably Old gate. A city gate. Built in 1749. There is a legend. A turtle lives below. You can go in.');
  });
  it('keeps the legend labelled in a saved idea', () => {
    expect(ideaDescription(a)).toBe('A city gate.\n\nBuilt in 1749\n\nLegend: A turtle lives below.');
  });
});
