import { describe, expect, it } from 'vitest';

import { askPrompt, cleanAnswer, facing, readRequest, textAnswer, type AskRequest } from '../supabase/functions/whats-this/logic';

const jpeg = '/9j/4AAQSkZJRg==';

describe("What's this? requests", () => {
  it('needs a photo, a name or a position', () => {
    expect(readRequest({ action: 'ask' })).toMatch(/photo or type/);
    expect(readRequest({ action: 'ask', question: ' ' })).toMatch(/photo or type/);
    expect(readRequest({ action: 'read_photo' })).toMatch(/photo first/);
    expect(readRequest({ action: 'delete' })).toBe('Unknown action.');
    expect(readRequest(null)).toBe('Nothing was asked.');
  });

  it("asks what is here from the position alone", () => {
    const at = { lat: 48.8583, lng: 2.2945 };
    const r = readRequest({ action: 'ask', at, standing: true, address: '1 Example Square' }) as AskRequest;
    expect(r).toMatchObject({ photo: null, question: null, at, standing: true });
    expect(askPrompt(r, '2027-02-17')).toMatch(/^What's here\?/);
    expect(askPrompt(r, '2027-02-17')).toContain('is there now');
    expect(askPrompt({ ...r, standing: false }, '2027-02-17')).toContain('may not be there');
    expect(readRequest({ action: 'ask', question: 'Gate', standing: true })).toMatchObject({ at: null, standing: false });
  });

  it('accepts only a JPEG of a sensible size', () => {
    expect(readRequest({ action: 'ask', photo: 'iVBORw0KGgo=' })).toMatch(/could not be read/);
    expect(readRequest({ action: 'ask', photo: `/9j/${'A'.repeat(4_000_001)}` })).toMatch(/could not be read/);
    expect(readRequest({ action: 'ask', photo: jpeg })).toMatchObject({ photo: jpeg, question: null });
  });

  it('drops a bad position, heading and nearby names', () => {
    expect(readRequest({ action: 'ask', question: 'Gate', at: { lat: 95, lng: 1 }, heading: 400, near: [{ name: 'A', metres: 12.6 }, { name: '' , metres: 1 }, 'x'] })).toMatchObject({ at: null, heading: null, near: [{ name: 'A', metres: 13 }] });
  });

  it('gives Claude where the owner stands and which way the phone points', () => {
    const r = readRequest({ action: 'ask', photo: jpeg, question: 'the red one', at: { lat: 21.0285, lng: 105.8523 }, heading: 92, address: '1 Lake St', town: 'Hanoi', country: 'Vietnam', near: [{ name: 'Temple', metres: 80 }] }) as AskRequest;
    const p = askPrompt(r, '2027-02-17');
    expect(p).toContain('The traveller adds: the red one');
    expect(p).toContain('21.02850, 105.85230, phone pointing east (92°)');
    expect(p).toContain('Temple (80 m)');
    expect(facing(350)).toBe('north');
  });
});

describe("What's this? answers", () => {
  const full = { sure: 'likely', name: '**Gate**', local_name: 'Ô Quan Chưởng', story: 'A city gate.\n\nBuilt 1749.', go_in: 'yes', visiting: null, hours: 'Always open', fees: null, hours_source: 'ftp://x', others: ['Another gate', ''], sources: [{ name: '', url: 'https://example.com/a' }, { name: 'x', url: 'javascript:alert(1)' }] };

  it('keeps only https links and what the phone can show', () => {
    expect(cleanAnswer(full)).toMatchObject({ name: 'Gate', story: 'A city gate.\n\nBuilt 1749.', hours_source: null, others: ['Another gate'], sources: [{ name: 'example.com', url: 'https://example.com/a' }] });
  });

  it('is unsure unless told otherwise, and nothing when empty', () => {
    expect(cleanAnswer({ name: 'X', story: 'y' })).toMatchObject({ sure: 'unsure', go_in: 'unknown' });
    expect(cleanAnswer({ name: 'X', story: '' })).toBeNull();
    expect(textAnswer('It is a bridge.')).toMatchObject({ sure: 'unsure', story: 'It is a bridge.' });
  });
});
