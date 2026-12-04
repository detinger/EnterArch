import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseExchangeXml } from '../src/index.ts';
import { FIXTURES } from './helpers.ts';

/** Node environment: no global DOMParser, so the parser must be injected. */
describe('DOM parser injection', () => {
  const text = readFileSync(join(FIXTURES, 'ferry-cooperative.xml'), 'utf8');

  it('reports a missing XML parser instead of throwing', () => {
    expect((globalThis as { DOMParser?: unknown }).DOMParser).toBeUndefined();
    const r = parseExchangeXml(text);
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.code)).toEqual(['no-xml-parser']);
  });

  it('uses an injected DOMParser (jsdom)', async () => {
    const moduleName = 'jsdom';
    const { JSDOM } = (await import(moduleName)) as { JSDOM: new (html: string) => { window: { DOMParser: new () => DOMParser } } };
    const domParser = new (new JSDOM('')).window.DOMParser();
    const r = parseExchangeXml(text, { domParser });
    expect(r.ok).toBe(true);
    expect(r.model!.elements.length).toBe(67);
  });
});
