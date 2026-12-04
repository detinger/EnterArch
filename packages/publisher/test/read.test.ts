// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { BundleReadError, assembleHtml, buildBundle, readBundleFromDocument, readNoticesFromDocument } from '../src/index.ts';
import { NASTY, TEMPLATE, fixtureProject } from './fixture.ts';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('readBundleFromDocument', () => {
  it('reads back exactly what was assembled, including hostile text', async () => {
    const result = await buildBundle(
      fixtureProject({ name: `X ${NASTY.script}`, documentation: Object.values(NASTY).join('\n') }),
      { scope: 'full-model', includeDocumentation: true, includeProperties: true, includeScenarios: false, appVersion: 't' },
      '2026-12-04T10:00:00.000Z',
    );
    if (!result.ok) throw new Error(result.errors.join('\n'));
    const doc = parse(assembleHtml(TEMPLATE, result.bundle));
    expect(doc.title).toBe(`X ${NASTY.script}`);
    expect(doc.querySelectorAll('script')).toHaveLength(2);
    expect(readBundleFromDocument(doc)).toEqual(JSON.parse(JSON.stringify(result.bundle)));
  });

  it('explains a missing block, an unreplaced placeholder and damaged data', () => {
    expect(() => readBundleFromDocument(parse('<p>nothing</p>'))).toThrow(/no embedded EnterArch model/);
    try {
      readBundleFromDocument(parse(TEMPLATE));
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(BundleReadError);
      expect((err as BundleReadError).placeholder).toBe(true);
      expect((err as Error).message).toMatch(/empty viewer template/);
    }
    const damaged = TEMPLATE.replace('__ENTERARCH_BUNDLE__', '{"bundleSchemaVersion":1,');
    expect(() => readBundleFromDocument(parse(damaged))).toThrow(/damaged/);
    const future = TEMPLATE.replace('__ENTERARCH_BUNDLE__', '{"bundleSchemaVersion":99}');
    expect(() => readBundleFromDocument(parse(future))).toThrow(/Unsupported bundle schema version 99/);
  });

  it('reads embedded notices and tolerates their absence', () => {
    expect(readNoticesFromDocument(parse(TEMPLATE))).toEqual([]);
    const html = TEMPLATE.replace(
      '</head>',
      '<script type="application/json" id="enterarch-notices">[{"name":"react","version":"19.3.1","license":"MIT","text":"MIT License \\u003c3"}]</script></head>',
    );
    expect(readNoticesFromDocument(parse(html))).toEqual([{ name: 'react', version: '19.3.1', license: 'MIT', text: 'MIT License <3' }]);
  });
});
