// Link capture: which links may be fetched, what is read from a page, how Claude's answer is
// checked, and how suggestions become an unsaved entry marked for review.
import { describe, expect, it } from 'vitest';

import { checkUrl, cleanExtraction, decodeEntities, EXTRACT_SCHEMA, fromMetadata, pageFacts, privateIPv4, privateIPv6, userPrompt } from '../supabase/functions/capture/logic';
import { linkDraft } from '@/features/entries/capture';

describe('checkUrl', () => {
  it('accepts public web pages', () => {
    const u = checkUrl(' https://www.example.com/places/cafe?x=1 ');
    expect(u instanceof URL && u.hostname).toBe('www.example.com');
    expect(checkUrl('http://example.org') instanceof URL).toBe(true);
  });
  it('refuses anything that is not a public web page', () => {
    for (const bad of [
      'ftp://example.com',
      'file:///etc/passwd',
      'https://127.0.0.1/',
      'http://169.254.169.254/latest/meta-data',
      'https://[::1]/',
      'http://localhost:8080/',
      'https://intranet/',
      'https://printer.local/',
      'https://user:pw@example.com/',
      'https://example.com:8443/',
      'not a link',
      '',
    ]) {
      expect(typeof checkUrl(bad), bad).toBe('string');
    }
  });
  it('knows private addresses', () => {
    for (const ip of ['10.1.2.3', '127.0.0.1', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0']) expect(privateIPv4(ip), ip).toBe(true);
    expect(privateIPv4('93.184.216.34')).toBe(false);
    for (const ip of ['::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) expect(privateIPv6(ip), ip).toBe(true);
    expect(privateIPv6('2606:4700::1')).toBe(false);
  });
});

const PAGE = `<!doctype html><html><head>
<title>Café Lua | Best brunch in Lisbon – Example Guide</title>
<meta property="og:title" content="Café Lua">
<meta name="description" content="Brunch &amp; coffee in Alfama.">
<meta property="og:site_name" content="Example Guide">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"Example"},{"@type":"Restaurant","name":"Café Lua","telephone":"+351 21 000 0000"}]}</script>
<style>.x{color:red}</style>
</head><body><nav>Home</nav><h1>Café Lua</h1><p>Open daily 9&ndash;17.</p><script>track()</script></body></html>`;

describe('pageFacts', () => {
  it('reads title, description, structured data and text', () => {
    const f = pageFacts(PAGE, 'https://example.com/cafe-lua');
    expect(f.title).toBe('Café Lua');
    expect(f.description).toBe('Brunch & coffee in Alfama.');
    expect(f.siteName).toBe('Example Guide');
    expect(f.structured).toContain('Restaurant');
    expect(f.structured).not.toContain('WebSite');
    expect(f.text).toContain('Café Lua');
    expect(f.text).toContain('Open daily');
    expect(f.text).not.toContain('track()');
    expect(f.text).not.toContain('color:red');
  });
  it('falls back to the <title> and decodes entities', () => {
    expect(pageFacts('<title>A &amp; B &#233;</title>', 'https://x.com').title).toBe('A & B é');
    expect(decodeEntities('&lt;b&gt; &unknown;')).toBe('<b> &unknown;');
  });
  it('puts the page in tags, as data', () => {
    const p = userPrompt(pageFacts(PAGE, 'https://example.com/cafe-lua'));
    expect(p).toContain('Link: https://example.com/cafe-lua');
    expect(p).toMatch(/<page_text>[\s\S]*<\/page_text>/);
  });
});

describe('cleanExtraction', () => {
  it('keeps good values and drops empty, unknown or malformed ones', () => {
    const out = cleanExtraction({
      title: ' Café Lua ',
      type: 'Restaurants',
      description: '',
      phone: '+351 21 000 0000',
      email: 'not an email',
      website: 'javascript:alert(1)',
      reserve_url: 'https://book.example.com/lua',
      opening_hours: 'Daily: 09:00-17:00',
      extra: 'ignored',
    });
    expect(out).toEqual({ title: 'Café Lua', type: 'Restaurants', phone: '+351 21 000 0000', reserve_url: 'https://book.example.com/lua', opening_hours: 'Daily: 09:00-17:00' });
  });
  it('drops a type that is not one of the standard types', () => {
    expect(cleanExtraction({ type: 'Nightclub' })).toEqual({});
    expect(cleanExtraction(null)).toEqual({});
  });
  it('uses the page title without the site name when Claude cannot help', () => {
    const f = pageFacts('<title>Café Lua | Example Guide</title>', 'https://x.com');
    expect(fromMetadata(f)).toEqual({ title: 'Café Lua' });
  });
  it('asks for every field, with no extra ones', () => {
    expect(EXTRACT_SCHEMA.required).toHaveLength(Object.keys(EXTRACT_SCHEMA.properties).length);
    expect(EXTRACT_SCHEMA.additionalProperties).toBe(false);
  });
});

describe('linkDraft', () => {
  const NOW = new Date('2030-04-01T12:00:00Z');
  it('fills the entry from Claude and marks every value for review', () => {
    const d = linkDraft(
      'https://guide.example.com/cafe-lua',
      'cafe lua',
      { by: 'claude', fields: { title: 'Café Lua', type: 'Restaurants', address: 'Rua X 1, Lisboa', website: 'https://cafelua.pt', opening_hours: 'Daily: 09:00-17:00' } },
      NOW,
    );
    expect(d).toMatchObject({ title: 'Café Lua', type: 'Restaurants', address: 'Rua X 1, Lisboa', website: 'https://cafelua.pt', source_url: 'https://guide.example.com/cafe-lua', source: 'Pasted link' });
    expect(Object.keys(d.ai_fields!).sort()).toEqual(['address', 'custom_metadata.opening_hours', 'title', 'type', 'website']);
    expect((d.custom_metadata!.opening_hours as { source: string; periods: unknown[] }).source).toBe('claude');
    expect((d.custom_metadata!.opening_hours as { periods: unknown[] }).periods).toHaveLength(7);
  });
  it('keeps a listing page as the source only when Claude found no website', () => {
    expect(linkDraft('https://guide.example.com/x', 'x', { by: 'claude', fields: { title: 'X' } }, NOW).website).toBe('');
  });
  it('without Claude: the guessed name, and the link as the website', () => {
    const d = linkDraft('https://cafelua.pt', 'cafelua', null, NOW);
    expect(d).toMatchObject({ title: 'cafelua', website: 'https://cafelua.pt' });
    expect(Object.keys(d.ai_fields!)).toEqual(['title']);
  });
  it('drops opening hours it cannot read', () => {
    const d = linkDraft('https://x.com', 'x', { by: 'claude', fields: { opening_hours: 'mornings only' } }, NOW);
    expect(d.custom_metadata).toBeUndefined();
  });
});
