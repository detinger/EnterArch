// @vitest-environment jsdom
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { serializeExchangeXml, type ExchangeModel } from '../src/index.ts';
import { EXTENSION_FIXTURES, FIXTURES, INVALID_FIXTURES, VALID_FIXTURES, XSD_SKIP_REASON, fixture, parse, parseOk, validateXsd } from './helpers.ts';

/**
 * Schema validation with xmllint --nonet against the pinned Open Group 3.1 XSDs, fetched into
 * conformance/cache/xsd/3.1 by `npm run fetch:xsd` (not committed: no redistribution grant).
 * The suite is skipped, with the reason in its name, when the cache or xmllint is missing.
 */
const title = `XSD validation against the pinned exchange-format 3.1 schemas${XSD_SKIP_REASON ? ` [SKIPPED: ${XSD_SKIP_REASON}]` : ''}`;

describe.skipIf(XSD_SKIP_REASON !== null)(title, () => {
  describe('positive cases', () => {
    for (const name of VALID_FIXTURES) {
      const withExtension = EXTENSION_FIXTURES.includes(name);
      it(`${name} validates as written${withExtension ? ' (with the test extension schema)' : ''}`, () => {
        const r = validateXsd({ file: join(FIXTURES, name) }, { withExtension });
        expect(r.output).toContain('validates');
        expect(r.valid).toBe(true);
      });

      it(`${name}: the serialized staging model validates`, () => {
        const xml = serializeExchangeXml(parseOk(name));
        const r = validateXsd({ text: xml, name: `out-${name}` }, { withExtension });
        expect(r.output).toContain('validates');
        expect(r.valid).toBe(true);
      });
    }

    it('a minimal serialized model (no views, no relationships) validates', () => {
      const model: ExchangeModel = {
        identifier: 'm-min',
        names: [{ value: 'Minimal' }],
        documentation: [],
        properties: [],
        propertyDefinitions: [],
        elements: [{ identifier: 'e-1', type: 'AndJunction', names: [], documentation: [], properties: [] }],
        relationships: [],
        organizations: [],
        views: [],
        preserved: [],
      };
      expect(validateXsd({ text: serializeExchangeXml(model), name: 'minimal.xml' }).valid).toBe(true);
    });
  });

  describe('negative cases', () => {
    for (const name of INVALID_FIXTURES) {
      it(`${name} fails schema validation, and import reports it`, () => {
        const r = validateXsd({ file: join(FIXTURES, name) });
        expect(r.valid).toBe(false);
        const parsed = parse(fixture(name));
        // Every negative case is reported by import: as an error, or (for repairable structure
        // and unknown types) as warnings.
        expect(parsed.issues.some((i) => i.severity === 'error' || i.severity === 'warning')).toBe(true);
      });
    }

    it('the extension fixture fails without the extension schema (strict wildcards)', () => {
      const r = validateXsd({ file: join(FIXTURES, 'extensions.xml') });
      expect(r.valid).toBe(false);
      expect(r.output).toContain('strict wildcard');
    });

    it('a staging model with an unknown xsi:type serializes to schema-invalid XML (export must be gated)', () => {
      const model = parse(fixture('invalid-unknown-type.xml')).model!;
      const r = validateXsd({ text: serializeExchangeXml(model), name: 'unknown-out.xml' });
      expect(r.valid).toBe(false);
      expect(r.output).toMatch(/BusinessWidget|UsedBy/);
    });

    it('a dangling elementRef in serialized output fails the keyref check', () => {
      const model = parseOk('ferry-cooperative.xml');
      const broken: ExchangeModel = {
        ...model,
        views: model.views.map((v, i) => (i === 1 ? { ...v, nodes: v.nodes.map((n, j) => (j === 0 ? { ...n, elementRef: 'nowhere' } : n)) } : v)),
      };
      const r = validateXsd({ text: serializeExchangeXml(broken), name: 'keyref-out.xml' });
      expect(r.valid).toBe(false);
      expect(r.output).toMatch(/keyref|No match found/i);
    });
  });
});
