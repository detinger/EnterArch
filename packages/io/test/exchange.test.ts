// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  EXCHANGE_NAMESPACE,
  EXCHANGE_SCHEMA_31,
  isExchangeXml,
  parseExchangeXml,
  serializeExchangeXml,
  type ExchangeModel,
  type ExchangeNode,
  type ImportIssue,
} from '../src/index.ts';
import { EXCHANGE_ELEMENT_TYPES, EXCHANGE_RELATIONSHIP_TYPES } from '../src/vocabulary.ts';
import { PRESERVED_LIMIT } from '../src/exchange.ts';
import { INVALID_FIXTURES, VALID_FIXTURES, fixture, parse, parseOk } from './helpers.ts';

const codes = (issues: ImportIssue[], severity?: ImportIssue['severity']) =>
  issues.filter((i) => !severity || i.severity === severity).map((i) => i.code);

const flatNodes = (nodes: ExchangeNode[]): ExchangeNode[] => nodes.flatMap((n) => [n, ...flatNodes(n.nodes)]);

const minimal = (body: string, rootAttrs = '') =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<model xmlns="${EXCHANGE_NAMESPACE}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="m"${rootAttrs}><name>M</name>${body}</model>`;

describe('schema pin', () => {
  it('pins the three 3.1 XSDs and the W3C xml.xsd by SHA-256', () => {
    expect(EXCHANGE_SCHEMA_31.namespace).toBe(EXCHANGE_NAMESPACE);
    expect(EXCHANGE_SCHEMA_31.files.map((f) => f.name)).toEqual(['archimate3_Model.xsd', 'archimate3_View.xsd', 'archimate3_Diagram.xsd', 'xml.xsd']);
    for (const f of EXCHANGE_SCHEMA_31.files) expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(EXCHANGE_SCHEMA_31.status).toBe('provisional');
  });
});

describe('detection', () => {
  it('recognizes exchange files by root element and namespace', () => {
    for (const name of VALID_FIXTURES) expect(isExchangeXml(fixture(name))).toBe(true);
    expect(isExchangeXml(fixture('invalid-wrong-namespace.xml'))).toBe(false);
    expect(isExchangeXml('<?xml version="1.0"?><archimate:model xmlns:archimate="http://www.archimatetool.com/archimate" name="x"/>')).toBe(false);
    expect(isExchangeXml('not xml at all')).toBe(false);
    expect(isExchangeXml(`﻿<!-- c --><a:model xmlns:a='${EXCHANGE_NAMESPACE}'/>`)).toBe(true);
  });
});

describe('parse: full fixture (every 3.x element and relationship type)', () => {
  const result = parse(fixture('ferry-cooperative.xml'));
  const model = result.model!;

  it('parses without errors and reports what it detected', () => {
    expect(result.ok).toBe(true);
    expect(codes(result.issues, 'error')).toEqual([]);
    expect(codes(result.issues, 'warning')).toEqual([]);
    expect(result.detected).toEqual({ format: 'Open Group Model Exchange File Format', namespace: EXCHANGE_NAMESPACE, schemaVersion: '3.1' });
    expect(model.identifier).toBe('model-ferry');
    expect(model.version).toBe('1.4');
  });

  it('covers every element type, including junctions, and every relationship type', () => {
    expect(new Set(model.elements.map((e) => e.type))).toEqual(new Set(EXCHANGE_ELEMENT_TYPES));
    expect(new Set(model.relationships.map((r) => r.type))).toEqual(new Set(EXCHANGE_RELATIONSHIP_TYPES));
  });

  it('reads access types, association direction and influence modifiers', () => {
    const rel = (id: string) => model.relationships.find((r) => r.identifier === id)!;
    expect(rel('r-sell-ticket').accessType).toBe('Write');
    expect(rel('r-boarding-ticket').accessType).toBe('Read');
    expect(rel('r-sell-season').accessType).toBe('ReadWrite');
    expect(rel('r-fleet-season').accessType).toBe('Access');
    expect(rel('r-fleet-ticket').accessType).toBeUndefined();
    expect(rel('r-fuel-terminal').isDirected).toBe(true);
    expect(rel('r-quay-scanner').isDirected).toBe(false);
    expect(['r-demand-queues', 'r-queues-punctual', 'r-time-punctual'].map((id) => rel(id).modifier)).toEqual(['+', '--', '5']);
    expect(rel('r-quay-trigger').target).toBe('r-arrival-sell');
  });

  it('keeps all languages, property definitions and properties', () => {
    expect(model.names).toEqual([{ value: 'Harbour Ferry Cooperative', lang: 'en' }, { value: 'Hafenfähren-Genossenschaft', lang: 'de' }]);
    expect(model.propertyDefinitions.map((d) => d.type)).toEqual(['string', 'currency', 'boolean', 'date', 'time', 'number']);
    const coop = model.elements.find((e) => e.identifier === 'ba-coop')!;
    expect(coop.properties[0]).toEqual({ definitionRef: 'pd-owner', values: [{ value: 'Harbour board', lang: 'en' }, { value: 'Conseil du port', lang: 'fr' }] });
    expect(model.properties).toHaveLength(1);
    expect(codes(result.issues, 'info')).toContain('multi-language');
  });

  it('reads organizations as a nested tree', () => {
    expect(model.organizations).toHaveLength(3);
    const business = model.organizations[0];
    expect(business.labels.map((l) => l.lang)).toEqual(['en', 'de']);
    expect(business.items.map((i) => i.identifierRef)).toEqual(['ba-coop', 'bp-sell', undefined]);
    expect(business.items[2].items.map((i) => i.identifierRef)).toEqual(['ct-season', 'pd-season']);
  });

  it('reads views with nested nodes at absolute coordinates, bendpoints, labels, containers and styles', () => {
    expect(model.views.map((v) => v.identifier)).toEqual(['view-quay', 'view-tech']);
    const quay = model.views[0];
    expect(quay.viewpoint).toBe('Layered');
    const nodes = flatNodes(quay.nodes);
    const byId = new Map(nodes.map((n) => [n.identifier, n]));
    // Child coordinates are measured from the diagram origin (absolute), not from the parent.
    expect(byId.get('n-coop')).toMatchObject({ x: 40, y: 60, w: 140, h: 60, type: 'Element', elementRef: 'ba-coop' });
    expect(byId.get('n-quay')!.nodes.map((n) => n.identifier)).toEqual(['n-coop', 'n-sell', 'n-arrival', 'n-and']);
    expect(byId.get('n-agreements')).toMatchObject({ type: 'Container', labels: [{ value: 'Agreements', lang: 'en' }] });
    expect(byId.get('n-note')!.labels[0].value).toBe('Season passes are checked at the counter & at the gangway.');
    expect(byId.get('n-quay')!.styleXml).toBe(
      '<style lineWidth="1"><fillColor r="210" g="230" b="255" a="100"/><lineColor r="60" g="60" b="60"/><font name="Inter" size="9.5" style="bold"><color r="0" g="0" b="0"/></font></style>',
    );
    const conn = quay.connections.find((c) => c.identifier === 'c-and-boarding')!;
    expect(conn.bendpoints).toEqual([{ x: 560, y: 92 }, { x: 560, y: 410 }]);
    expect(quay.connections.find((c) => c.identifier === 'c-note')).toMatchObject({ type: 'Line', source: 'n-note', target: 'n-crossing' });
    expect(quay.connections.find((c) => c.identifier === 'c-quay-sell')!.type).toBe('NestingRelationship');
    const tech = flatNodes(model.views[1].nodes);
    expect(tech.find((n) => n.identifier === 'n-backup')).toMatchObject({ x: 70, y: 100 });
    expect(codes(result.issues, 'info')).toContain('style-not-applied');
  });

  it('keeps unsupported but valid content inert, keyed by owner and slot', () => {
    const paths = model.preserved.map((p) => p.path);
    expect(paths).toEqual([
      'model/metadata',
      "model/views/viewpoints",
      "model/views/diagrams/view[@identifier='view-quay']/@",
      "model/views/diagrams/view[@identifier='view-quay']//node[@identifier='n-coop']/viewRef",
      "model/views/diagrams/view[@identifier='view-quay']//node[@identifier='n-note']/documentation",
      "model/views/diagrams/view[@identifier='view-quay']/connection[@identifier='c-and-boarding']/label",
      "model/views/diagrams/view[@identifier='view-quay']/connection[@identifier='c-and-boarding']/sourceAttachment",
      "model/views/diagrams/view[@identifier='view-quay']/connection[@identifier='c-and-boarding']/targetAttachment",
      "model/views/diagrams/view[@identifier='view-quay']/connection[@identifier='c-note']/documentation",
    ]);
    expect(model.preserved[0].xml).toBe('<metadata><schema>Dublin Core</schema><schemaversion>1.1</schemaversion></metadata>');
    expect(model.preserved[2].xml).toBe('viewpointRef="vp-quay"');
    expect(codes(result.issues, 'info')).toContain('preserved-content');
  });
});

describe('parse: Unicode, long names and escaping', () => {
  const result = parse(fixture('unicode-long-names.xml'));
  const model = result.model!;
  const el = (id: string) => model.elements.find((e) => e.identifier === id)!;

  it('keeps text exactly, including astral characters, CDATA, CR, tabs and surrounding spaces', () => {
    expect(result.ok).toBe(true);
    expect(el('el-long').names[0].value.length).toBeGreaterThan(600);
    expect(el('el-emoji').names.map((n) => n.value)).toEqual(['予約システム 🚢✨', 'نظام الحجز']);
    expect(el('el-escape').names[0].value).toBe(`Tickets & "passes" <draft> 'v2' ]]>`);
    expect(el('el-escape').documentation[0].value).toBe('Raw <markup> & ampersands inside CDATA');
    expect(el('el-combining').names[0].value).toContain('é');
    expect(el('el-combining').names[0].value).toContain('𝔘𝔫𝔦𝔠𝔬𝔡𝔢');
    expect(model.documentation[0].value).toBe('  Leading and trailing spaces are kept.\nSecond line with a tab:\tend.\nCarriage return here:\rdone.  ');
    expect(model.views[0].viewpoint).toBe('Custom & "quoted" <viewpoint>');
    expect(model.views[0].nodes[0].labels[0].value).toBe('Label override with tab\tand newline\ninside');
  });

  it('keeps foreign attributes (xml:lang on the model and an element) for export', () => {
    expect(model.preserved.map((p) => [p.path, p.xml])).toEqual([
      ['model/@', 'xml:lang="en"'],
      ["model/elements/element[@identifier='el-emoji']/@", 'xml:lang="ja"'],
    ]);
  });
});

describe('parse: extensions from other namespaces', () => {
  const model = parseOk('extensions.xml');
  it('keeps extension elements and attributes with their namespace declarations', () => {
    const byPath = new Map(model.preserved.map((p) => [p.path, p.xml]));
    expect(byPath.get('model/@')).toBe('xmlns:ext="urn:x-enterarch:test-extension" ext:owner="Modelling guild"');
    expect(byPath.get('model/#any')).toBe(
      '<ext:note xmlns:ext="urn:x-enterarch:test-extension" kind="model">Model-level extension.</ext:note><ext:audit xmlns:ext="urn:x-enterarch:test-extension"><ext:entry by="R. Okafor" on="2026-11-30">Created</ext:entry><ext:entry by="L. Brandt" on="2026-12-01">Reviewed</ext:entry></ext:audit>',
    );
    expect(byPath.get("model/elements/element[@identifier='x-service']/#any")).toBe(
      '<note xmlns="urn:x-enterarch:test-extension" kind="default-namespace">Declared with a default namespace.</note>',
    );
    expect(byPath.get('model/organizations/item[1]/@')).toBe('identifier="x-folder"');
    expect(byPath.get('model/organizations/item[1]/#any')).toContain('Folder note.');
    expect(byPath.get("model/views/diagrams/view[@identifier='x-view']//node[@identifier='x-n1']/@")).toBe('xmlns:ext="urn:x-enterarch:test-extension" ext:reviewed="true"');
  });
});

describe('round trip (Phase 5 exit criterion: supported XML round-trips)', () => {
  for (const name of VALID_FIXTURES) {
    it(`${name}: parse(serialize(parse(x))) equals parse(x), and serialize is idempotent`, () => {
      const first = parse(fixture(name));
      expect(first.ok).toBe(true);
      const xml1 = serializeExchangeXml(first.model!);
      const second = parse(xml1);
      expect(second.ok).toBe(true);
      expect(second.model).toEqual(first.model);
      expect(codes(second.issues)).toEqual(codes(first.issues).filter((c) => c !== 'schema-version'));
      const xml2 = serializeExchangeXml(second.model!);
      expect(xml2).toBe(xml1);
      expect(serializeExchangeXml(first.model!)).toBe(xml1);
    });
  }

  it('writes schema order and the pinned schema location regardless of input order', () => {
    const result = parse(fixture('invalid-schema-structure.xml'));
    const xml = serializeExchangeXml(result.model!);
    expect(xml.indexOf('<elements>')).toBeLessThan(xml.indexOf('<relationships>'));
    expect(xml).toContain('xsi:schemaLocation="http://www.opengroup.org/xsd/archimate/3.0/ http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd"');
    expect(xml).toContain('x="0"'); // -5 written as a valid non-negative integer
    expect(xml).toContain('x="201"'); // 200.5 rounded
  });

  it('escapes text and attributes and replaces characters XML cannot carry', () => {
    const model: ExchangeModel = {
      identifier: 'm-esc',
      names: [{ value: 'a & b < c > d "e" \'f\'\r\n\tg' }],
      documentation: [{ value: 'bad\u0001char and lone \uD800 surrogate', lang: 'en' }],
      properties: [],
      propertyDefinitions: [],
      elements: [{ identifier: 'e1', type: 'BusinessActor', names: [{ value: '<&>' }], documentation: [], properties: [] }],
      relationships: [],
      organizations: [],
      views: [
        {
          identifier: 'v1',
          type: 'Diagram',
          names: [{ value: 'v' }],
          documentation: [],
          viewpoint: 'tab\tline\nquote"amp&',
          properties: [],
          nodes: [{ identifier: 'n1', type: 'Element', elementRef: 'e1', x: 1, y: 2, w: 3, h: 4, labels: [], nodes: [] }],
          connections: [],
        },
      ],
      preserved: [],
    };
    const xml = serializeExchangeXml(model);
    expect(xml).toContain('viewpoint="tab&#9;line&#10;quote&quot;amp&amp;"');
    const back = parse(xml).model!;
    expect(back.names[0].value).toBe(model.names[0].value);
    expect(back.views[0].viewpoint).toBe(model.views[0].viewpoint);
    expect(back.documentation[0].value).toBe('bad�char and lone � surrogate');
    expect(back.elements[0].names[0].value).toBe('<&>');
  });
});

describe('invalid and hostile input', () => {
  it('never throws, for every invalid fixture and for truncated files', () => {
    for (const name of INVALID_FIXTURES) expect(() => parse(fixture(name))).not.toThrow();
    const text = fixture('ferry-cooperative.xml');
    for (let i = 0; i < text.length; i += 997) {
      const r = parse(text.slice(0, i));
      expect(typeof r.ok).toBe('boolean');
      if (i < text.length - 20) expect(r.ok).toBe(false);
    }
    expect(parseExchangeXml(undefined as unknown as string).ok).toBe(false);
  });

  it('dangling references: errors for semantic references, warnings for view references', () => {
    const r = parse(fixture('invalid-dangling-refs.xml'));
    expect(r.ok).toBe(false);
    expect(r.model).toBeDefined();
    const errors = r.issues.filter((i) => i.severity === 'error');
    expect(errors.map((i) => [i.code, i.ids])).toEqual([
      ['dangling-reference', ['d-broken']],
      ['dangling-reference', ['d-actor']],
    ]);
    expect(errors[1].message).toContain('pd-missing');
    const warnings = r.issues.filter((i) => i.code === 'dangling-view-reference');
    expect(warnings.map((i) => [i.severity, i.ids])).toEqual([
      ['warning', ['d-c2']],
      ['warning', ['d-n2']],
      ['warning', ['d-c1']],
    ]);
  });

  it('duplicate identifiers are errors', () => {
    const r = parse(fixture('invalid-duplicate-ids.xml'));
    expect(r.ok).toBe(false);
    expect(r.issues.filter((i) => i.code === 'duplicate-identifier').map((i) => i.ids)).toEqual([['dup-1'], ['dup-2']]);
  });

  it('unknown types are warnings and stay in the staging model', () => {
    const r = parse(fixture('invalid-unknown-type.xml'));
    expect(r.ok).toBe(true);
    expect(r.issues.filter((i) => i.code === 'unknown-type').map((i) => [i.severity, i.ids])).toEqual([
      ['warning', ['u-widget']],
      ['warning', ['u-odd']],
    ]);
    expect(r.model!.elements.find((e) => e.identifier === 'u-widget')!.type).toBe('BusinessWidget');
  });

  it('refuses DOCTYPE and entity declarations before parsing', () => {
    let called = false;
    const spy = {
      parseFromString(): Document {
        called = true;
        throw new Error('must not be called');
      },
    };
    const r = parseExchangeXml(fixture('invalid-doctype-entity.xml'), { domParser: spy });
    expect(r.ok).toBe(false);
    expect(called).toBe(false);
    expect(codes(r.issues)).toEqual(['doctype-forbidden']);
    expect(r.model).toBeUndefined();
    expect(codes(parse('<?xml version="1.0"?><!ENTITY x "y"><model/>').issues)).toEqual(['doctype-forbidden']);
  });

  it('wrong root or namespace gives a clear error', () => {
    const v2 = parse(fixture('invalid-wrong-namespace.xml'));
    expect(v2.ok).toBe(false);
    expect(codes(v2.issues)).toEqual(['unsupported-version']);
    expect(v2.detected.namespace).toBe('http://www.opengroup.org/xsd/archimate');
    const other = parse('<model xmlns="urn:example:other" identifier="m"/>');
    expect(codes(other.issues)).toEqual(['wrong-root']);
    expect(other.issues[0].message).toContain('expected a <model> root element in namespace http://www.opengroup.org/xsd/archimate/3.0/');
    expect(codes(parse(`<diagram xmlns="${EXCHANGE_NAMESPACE}"/>`).issues)).toEqual(['wrong-root']);
    const archi = parse('<archimate:model xmlns:archimate="http://www.archimatetool.com/archimate" name="x" id="y" version="5.0.0"/>');
    expect(codes(archi.issues)).toEqual(['archi-native']);
  });

  it('not well-formed XML gives an error', () => {
    const r = parse(fixture('invalid-not-xml.xml'));
    expect(r.ok).toBe(false);
    expect(codes(r.issues)).toEqual(['not-xml']);
    expect(codes(parse('').issues)).toEqual(['not-xml']);
    expect(codes(parse('plain text').issues)).toEqual(['not-xml']);
  });

  it('schema-structure problems are reported as warnings with export repairs', () => {
    const r = parse(fixture('invalid-schema-structure.xml'));
    expect(r.ok).toBe(true);
    expect(codes(r.issues, 'warning').sort()).toEqual(
      ['invalid-attribute', 'invalid-geometry', 'invalid-geometry', 'missing-name', 'schema-order', 'unsupported-content'].sort(),
    );
    expect(r.model!.relationships[0].accessType).toBeUndefined();
  });

  it('enforces the size limit (UTF-8 bytes)', () => {
    const text = fixture('ferry-cooperative.xml');
    expect(codes(parse(text, { maxBytes: 1000 }).issues)).toEqual(['too-large']);
    expect(codes(parse('€'.repeat(10), { maxBytes: 20 }).issues)).toEqual(['too-large']);
    expect(parse(text).ok).toBe(true);
  });

  it('bounds preserved content and nesting depth', () => {
    const big = `<x:blob xmlns:x="urn:x">${'z'.repeat(PRESERVED_LIMIT)}</x:blob>`;
    const r = parse(minimal(`<x:small xmlns:x="urn:x">kept</x:small>${big}`));
    expect(r.ok).toBe(true);
    expect(codes(r.issues)).toContain('preserved-limit');
    expect(r.model!.preserved.reduce((n, p) => n + p.xml.length, 0)).toBeLessThanOrEqual(PRESERVED_LIMIT);
    expect(r.model!.preserved[0].xml).toBe('<x:small xmlns:x="urn:x">kept</x:small>');

    const depth = 200;
    const items = `${'<item><label>f</label>'.repeat(depth)}${'</item>'.repeat(depth)}`;
    const deep = parse(minimal(`<organizations>${items}</organizations>`));
    expect(deep.ok).toBe(true);
    expect(codes(deep.issues)).toContain('too-deep');
    const nested = `${'<x:a xmlns:x="urn:x">'.repeat(100)}${'</x:a>'.repeat(100)}`;
    expect(codes(parse(minimal(nested)).issues)).toContain('preserved-too-deep');
  });

  it('reads prefixed exchange documents and prefixed xsi:type values', () => {
    const xml = `<a:model xmlns:a="${EXCHANGE_NAMESPACE}" xmlns:i="http://www.w3.org/2001/XMLSchema-instance" identifier="m"><a:name>P</a:name><a:elements><a:element identifier="e" i:type="a:Goal"><a:name>G</a:name></a:element></a:elements></a:model>`;
    const r = parse(xml);
    expect(r.ok).toBe(true);
    expect(r.model!.elements[0].type).toBe('Goal');
  });
});
