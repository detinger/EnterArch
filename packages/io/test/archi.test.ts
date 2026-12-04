// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32 as zlibCrc32, deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { validateProject } from '@enterarch/archimate-rules';
import { applyMigration, isArchiModel, isExchangeXml, isZipArchive, parseArchiFile, parseArchiModel, planMigration, type ExchangeModel, type ExchangeNode, type ParseResult } from '../src/index.ts';
import { FIXTURES as EXCHANGE_FIXTURES, ROOT } from './helpers.ts';

const ARCHI_FIXTURES = join(ROOT, 'tests', 'fixtures', 'archi');
const fixture = (name: string): string => readFileSync(join(ARCHI_FIXTURES, name), 'utf8');
const NOW = '2026-12-04T10:00:00.000Z';

function parseOk(text: string): ExchangeModel {
  const r = parseArchiModel(text);
  if (!r.ok || !r.model) throw new Error(JSON.stringify(r.issues.filter((i) => i.severity === 'error')));
  return r.model;
}

const codes = (r: ParseResult) => r.issues.map((i) => i.code);
const errorCodes = (r: ParseResult) => r.issues.filter((i) => i.severity === 'error').map((i) => i.code);

function allNodes(nodes: ExchangeNode[]): ExchangeNode[] {
  return nodes.flatMap((n) => [n, ...allNodes(n.nodes)]);
}

/** A model with one view; `children` is the XML of the view's shapes. */
function oneView(children: string, folders = ''): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Sizes" id="id-m" version="5.0.0">
  <folder name="Business" id="id-fb" type="business">
    <element xsi:type="archimate:BusinessFunction" name="Lending" id="id-fn"/>
    <element xsi:type="archimate:BusinessProcess" name="Return" id="id-pr"/>
  </folder>
  <folder name="Other" id="id-fo" type="other">
    <element xsi:type="archimate:Grouping" name="Branch" id="id-gr"/>
    <element xsi:type="archimate:Junction" id="id-jn"/>
  </folder>${folders}
  <folder name="Views" id="id-fv" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="View" id="id-v">${children}
    </element>
  </folder>
</archimate:model>`;
}

/**
 * Builds a zip the way Java's ZipOutputStream writes Archi archives: deflated entries with
 * the data-descriptor flag, so the local headers carry no sizes and only the central directory does.
 */
function zip(entries: { name: string; data: Uint8Array; method?: 0 | 8; crc?: number }[]): Uint8Array {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const method = e.method ?? 8;
    const body = method === 8 ? deflateRawSync(e.data) : Buffer.from(e.data);
    const crc = e.crc ?? zlibCrc32(e.data);
    const name = Buffer.from(e.name, 'utf8');
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0808, 6);
    head.writeUInt16LE(method, 8);
    head.writeUInt16LE(name.length, 26);
    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc, 4);
    descriptor.writeUInt32LE(body.length, 8);
    descriptor.writeUInt32LE(e.data.length, 12);
    local.push(head, name, body, descriptor);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0808, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(body.length, 20);
    cd.writeUInt32LE(e.data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += head.length + name.length + body.length + descriptor.length;
  }
  const cdBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...local, cdBytes, end]));
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

describe('Archi model detection', () => {
  it('recognises Archi models and not exchange files', () => {
    expect(isArchiModel(fixture('bike-share.archimate'))).toBe(true);
    expect(isArchiModel(readFileSync(join(EXCHANGE_FIXTURES, 'ferry-cooperative.xml'), 'utf8'))).toBe(false);
    expect(isExchangeXml(fixture('bike-share.archimate'))).toBe(false);
    expect(isArchiModel(fixture('invalid-wrong-root.archimate'))).toBe(false);
  });

  it('recognises zip archives by their signature', () => {
    expect(isZipArchive(zip([{ name: 'model.xml', data: new TextEncoder().encode('<x/>') }]))).toBe(true);
    expect(isZipArchive(new TextEncoder().encode(fixture('bike-share.archimate')))).toBe(false);
  });
});

describe('Archi model → exchange staging model', () => {
  const result = parseArchiModel(fixture('bike-share.archimate'));
  const model = result.model!;
  const element = (id: string) => model.elements.find((e) => e.identifier === id)!;
  const rel = (id: string) => model.relationships.find((r) => r.identifier === id)!;
  const view = (id: string) => model.views.find((v) => v.identifier === id)!;
  const node = (viewId: string, id: string) => allNodes(view(viewId).nodes).find((n) => n.identifier === id)!;

  it('reads the model, its purpose and properties', () => {
    expect(result.ok).toBe(true);
    expect(result.detected).toEqual({ format: 'Archi model file', namespace: 'http://www.archimatetool.com/archimate', schemaVersion: '5.0.0' });
    expect(model).toMatchObject({ identifier: 'id-model', version: '5.0.0', names: [{ value: 'Riverside Bike Share' }], documentation: [{ value: 'Bike sharing for the riverside district.' }] });
    expect(model.properties).toEqual([{ definitionRef: 'propid-3', values: [{ value: 'Enterprise architecture' }] }]);
    // One definition per property key, in order of first use, as Archi's exporter writes them.
    expect(model.propertyDefinitions.map((d) => [d.identifier, d.names[0].value, d.type])).toEqual([
      ['propid-1', 'Segment', 'string'],
      ['specialization', 'Specialization', 'string'],
      ['propid-2', 'Channel', 'string'],
      ['propid-3', 'Course', 'string'],
    ]);
    expect(model.preserved).toEqual([]);
  });

  it('reads elements with documentation, properties, profiles and junction types', () => {
    expect(model.elements).toHaveLength(22);
    expect(element('id-rider')).toEqual({
      identifier: 'id-rider',
      type: 'BusinessActor',
      names: [{ value: 'Rider' }],
      documentation: [{ value: 'Anyone with the app and a payment card.' }],
      properties: [
        { definitionRef: 'propid-1', values: [{ value: 'Commuter' }] },
        { definitionRef: 'specialization', values: [{ value: 'Member' }] },
      ],
    });
    expect(element('id-quay').properties).toEqual([{ definitionRef: 'specialization', values: [{ value: 'Docking station' }] }]);
    expect(element('id-and').type).toBe('AndJunction');
    expect(element('id-or').type).toBe('OrJunction');
    // A property without a key is left out (Archi's exporter skips it too).
    expect(element('id-goal').properties).toEqual([]);
    // Identifiers that start with a digit get Archi's "id-" prefix, in references too.
    expect(element('id-4f1e2d3c').names).toEqual([{ value: 'Rider app' }]);
    expect(rel('id-r-access-app').source).toBe('id-4f1e2d3c');
    expect(node('id-view-tech', 'id-n-app').elementRef).toBe('id-4f1e2d3c');
  });

  it('reads relationship attributes, applying the ecore defaults EMF leaves out', () => {
    expect(model.relationships).toHaveLength(24);
    // accessType: absent is 0 = write; 1 read; 2 unspecified (access); 3 read/write.
    expect(['id-r-access-rent-trip', 'id-r-access-unlock', 'id-r-access-pay', 'id-r-access-app'].map((id) => rel(id).accessType)).toEqual(['Write', 'Read', 'Access', 'ReadWrite']);
    expect(rel('id-r-influence').modifier).toBe('+');
    expect(rel('id-r-assoc-directed')).toMatchObject({ type: 'Association', isDirected: true, names: [{ value: 'rides' }] });
    expect(rel('id-r-assoc-plain').isDirected).toBeUndefined();
    expect(rel('id-r-assoc-plain').accessType).toBeUndefined();
    // Relationship to relationship.
    expect(rel('id-r-goal-serving')).toMatchObject({ source: 'id-goal', target: 'id-r-serve-and' });
    expect(rel('id-r-serve-and')).toMatchObject({
      type: 'Serving',
      documentation: [{ value: 'Riders and subscribers both use the rental service.' }],
      properties: [{ definitionRef: 'propid-2', values: [{ value: 'App' }] }],
    });
    expect(rel('id-r-spec').type).toBe('Specialization');
  });

  it('maps folders and nested folders to organizations, as Archi’s exporter does', () => {
    expect(model.organizations.map((o) => o.labels[0].value)).toEqual(['Strategy', 'Business', 'Application', 'Technology & Physical', 'Motivation', 'Other', 'Relations', 'Views']);
    const business = model.organizations[1];
    // Sub-folders first, then the folder's own entries.
    expect(business.items[0]).toMatchObject({ labels: [{ value: 'Customers' }], documentation: [{ value: 'People who rent bikes.' }] });
    expect(business.items[0].items.map((i) => i.identifierRef)).toEqual(['id-rider', 'id-subscriber']);
    expect(business.items.slice(1).map((i) => i.identifierRef)).toEqual(['id-rent', 'id-rental-service', 'id-trip', 'id-terms', 'id-returned', 'id-pay']);
    // Sketch and canvas views are not listed.
    const views = model.organizations[7];
    expect(views.items[0].items.map((i) => i.identifierRef)).toEqual(['id-view-rental']);
    expect(views.items.slice(1).map((i) => i.identifierRef)).toEqual(['id-view-tech']);
  });

  it('converts nested bounds to absolute view coordinates and resolves default sizes', () => {
    expect(model.views.map((v) => [v.identifier, v.names[0].value, v.viewpoint])).toEqual([
      ['id-view-rental', 'Rental overview', 'Layered'],
      ['id-view-tech', 'Technology', undefined],
    ]);
    expect(view('id-view-rental').documentation).toEqual([{ value: 'How a rider rents a bike.' }]);
    // Group (24,24) › Rider at (12,36) relative.
    expect(node('id-view-rental', 'id-n-rider')).toMatchObject({ type: 'Element', x: 36, y: 60, w: 120, h: 55 });
    // Width and height -1 (omitted): the default 120 × 55.
    expect(node('id-view-rental', 'id-n-sub')).toMatchObject({ x: 288, y: 60, w: 120, h: 55 });
    // Three levels: group (24,24) › process (12,120) › trip record (160,50).
    expect(node('id-view-rental', 'id-n-rent')).toMatchObject({ x: 36, y: 144, w: 300, h: 130 });
    expect(node('id-view-rental', 'id-n-trip')).toMatchObject({ x: 196, y: 194, w: 120, h: 55 });
    // The nesting itself is kept in the staging model.
    expect(view('id-view-rental').nodes[0].nodes.map((n) => n.identifier)).toEqual(['id-n-rider', 'id-n-sub', 'id-n-rent']);
    expect(view('id-view-rental').nodes[0].nodes[2].nodes.map((n) => n.identifier)).toEqual(['id-n-trip']);
    // Junction and note defaults.
    expect(node('id-view-rental', 'id-n-and')).toMatchObject({ x: 588, y: 180, w: 15, h: 15 });
    expect(node('id-view-rental', 'id-n-note')).toMatchObject({ type: 'Label', w: 185, h: 80, labels: [{ value: 'Bikes are docked at stations.\nPayment happens after the trip.' }] });
    // Group and view reference.
    expect(node('id-view-rental', 'id-n-group')).toMatchObject({ type: 'Container', x: 24, y: 24, w: 432, h: 264, labels: [{ value: 'Customer side' }] });
    expect(node('id-view-rental', 'id-n-ref')).toMatchObject({ type: 'Label', labels: [{ value: 'Technology' }] });
  });

  it('shifts a view with negative coordinates so that nothing is left of or above the origin', () => {
    // Cloud at (-40, 24) and lock at (200, -12): the view moves by (40, 12).
    expect(node('id-view-tech', 'id-n-cloud')).toMatchObject({ x: 0, y: 36, w: 160, h: 80 });
    expect(node('id-view-tech', 'id-n-lock')).toMatchObject({ x: 240, y: 0, w: 120, h: 55 });
    expect(node('id-view-tech', 'id-n-app')).toMatchObject({ x: 40, y: 172 });
  });

  it('converts bendpoints from centre offsets to absolute points, as Archi’s exporter does', () => {
    const conn = (id: string) => model.views.flatMap((v) => v.connections).find((c) => c.identifier === id)!;
    // Offsets that agree on one point give that point.
    expect(conn('id-c-sub-rent').bendpoints).toEqual([{ x: 348, y: 209 }]);
    expect(conn('id-c-and-rider').bendpoints).toEqual([
      { x: 595, y: 240 },
      { x: 300, y: 240 },
      { x: 96, y: 240 },
    ]);
    // Offsets that disagree are mixed by weight 1/2: x = trunc((600+40)/2 + 595/2), y = trunc(90/2 + (187-60)/2).
    expect(conn('id-c-serve').bendpoints).toEqual([{ x: 617, y: 108 }]);
    expect(conn('id-c-sub-rent')).toMatchObject({ type: 'Relationship', relationshipRef: 'id-r-assign-sub', source: 'id-n-sub', target: 'id-n-rent' });
    // A plain connection becomes a Line; a connection to a connection keeps its target.
    expect(conn('id-c-note-line')).toMatchObject({ type: 'Line', source: 'id-n-note', target: 'id-n-service' });
    expect(conn('id-c-note-line').relationshipRef).toBeUndefined();
    expect(conn('id-c-goal-assoc')).toMatchObject({ target: 'id-c-serve', bendpoints: [] });
  });

  it('leaves out nested connections, images, sketch and canvas views with an issue each', () => {
    const ids = model.views.flatMap((v) => v.connections.map((c) => c.identifier));
    expect(ids).not.toContain('id-c-rent-trip');
    expect(ids).not.toContain('id-c-image-line');
    expect(allNodes(view('id-view-tech').nodes).map((n) => n.identifier)).toEqual(['id-n-cloud', 'id-n-lock', 'id-n-app', 'id-n-bike']);
    expect(codes(result)).toEqual([
      'sketch-not-imported',
      'canvas-not-imported',
      'identifier-prefixed',
      'property-without-key',
      'folder-properties-not-carried',
      'image-shapes-dropped',
      'images-not-imported',
      'connections-dropped',
      'nested-connections-hidden',
      'view-reference-as-label',
      'style-not-applied',
      'features-not-carried',
    ]);
    expect(result.issues.find((i) => i.code === 'sketch-not-imported')).toMatchObject({ severity: 'warning', message: 'Sketch view “Station ideas” was left out: EnterArch has no sketch views.', ids: ['id-sketch'] });
    expect(result.issues.find((i) => i.code === 'canvas-not-imported')?.message).toContain('Rider journey canvas');
    expect(result.issues.find((i) => i.code === 'image-shapes-dropped')?.severity).toBe('warning');
  });

  it('is deterministic', () => {
    expect(parseArchiModel(fixture('bike-share.archimate'))).toEqual(result);
  });
});

describe('default sizes for width and height -1', () => {
  it('uses Archi’s figure defaults per type, and resolves each dimension on its own', () => {
    const model = parseOk(
      oneView(`
      <child xsi:type="archimate:DiagramObject" id="id-n1" archimateElement="id-fn"><bounds x="10" y="10"/></child>
      <child xsi:type="archimate:DiagramObject" id="id-n2" archimateElement="id-fn" type="1"><bounds x="10" y="100"/></child>
      <child xsi:type="archimate:DiagramObject" id="id-n3" archimateElement="id-gr"><bounds x="200" y="10"/></child>
      <child xsi:type="archimate:DiagramObject" id="id-n4" archimateElement="id-jn"><bounds x="200" y="200"/></child>
      <child xsi:type="archimate:Group" id="id-n5" name="Area"><bounds x="700" y="10"/></child>
      <child xsi:type="archimate:DiagramObject" id="id-n6" archimateElement="id-pr"><bounds x="10" y="300" width="200"/></child>
      <child xsi:type="archimate:DiagramObject" id="id-n7" archimateElement="id-pr"/>`),
    );
    const size = (id: string) => {
      const n = allNodes(model.views[0].nodes).find((x) => x.identifier === id)!;
      return [n.x, n.y, n.w, n.h];
    };
    expect(size('id-n1')).toEqual([10, 10, 120, 55]);
    // The alternate (icon) figure of a function is square.
    expect(size('id-n2')).toEqual([10, 100, 55, 55]);
    expect(size('id-n3')).toEqual([200, 10, 400, 140]);
    expect(size('id-n4')).toEqual([200, 200, 15, 15]);
    expect(size('id-n5')).toEqual([700, 10, 400, 140]);
    expect(size('id-n6')).toEqual([10, 300, 200, 55]);
    // No bounds at all: origin and default size.
    expect(size('id-n7')).toEqual([0, 0, 120, 55]);
  });
});

describe('ArchiMate 4 migration of an Archi model', () => {
  const model = parseOk(fixture('bike-share.archimate'));
  const plan = planMigration(model);
  const outcome = applyMigration(model, plan, {}, { projectId: 'prj-archi', now: NOW, source: { fileName: 'bike-share.archimate', sha256: 'b'.repeat(64) }, sourceFormat: 'Archi model file 5.0.0' });
  const p = outcome.project;

  it('plans the migration like any 3.x model', () => {
    expect(plan.summary).toEqual({ same: 15, merged: 6, moved: 0, removed: 1, unknown: 0, needsDecision: 2 });
    expect(plan.elements.find((e) => e.id === 'id-terms')).toMatchObject({ mapping: 'removed', needsDecision: true });
  });

  it('produces a project with no validation errors under the default decisions', () => {
    expect(outcome.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(validateProject(p).filter((d) => d.severity === 'error')).toEqual([]);
    expect(Object.keys(p.elements)).toHaveLength(22);
    expect(Object.keys(p.relationships)).toHaveLength(24);
    expect(p.description).toBe('Bike sharing for the riverside district.');
    expect(p.origin).toMatchObject({ kind: 'exchange-xml', fileName: 'bike-share.archimate', sourceFormat: 'Archi model file 5.0.0', sourceEdition: 'archimate-3.x' });
  });

  it('carries specializations, junction types and relationship attributes', () => {
    expect(p.elements['id-rider']).toMatchObject({ name: 'Rider', specialization: 'Member', properties: [{ key: 'Segment', value: 'Commuter' }] });
    expect(p.elements['id-quay'].specialization).toBe('Docking station');
    expect(p.elements['id-or']).toMatchObject({ type: 'junction', junctionType: 'or' });
    expect(p.elements['id-and']).toMatchObject({ type: 'junction', junctionType: 'and' });
    expect(p.elements['id-terms'].specialization).toBe('Contract');
    const r = p.relationships;
    expect(['id-r-access-rent-trip', 'id-r-access-unlock', 'id-r-access-pay', 'id-r-access-app'].map((id) => r[id].accessMode)).toEqual(['write', 'read', 'access', 'readwrite']);
    expect(r['id-r-influence'].influenceStrength).toBe('+');
    expect(r['id-r-assoc-directed'].directed).toBe(true);
    expect(r['id-r-goal-serving']).toMatchObject({ type: 'association', target: 'id-r-serve-and' });
  });

  it('keeps nested shapes at their absolute positions', () => {
    const v = p.views.find((x) => x.id === 'id-view-rental')!;
    expect(v.nodes.map((n) => n.id)).toEqual(['id-n-rider', 'id-n-sub', 'id-n-rent', 'id-n-trip', 'id-n-service', 'id-n-and', 'id-n-goal']);
    expect(v.nodes.find((n) => n.id === 'id-n-trip')).toMatchObject({ conceptId: 'id-trip', x: 196, y: 194, w: 120, h: 55 });
    expect(v.connections.map((c) => c.id)).toEqual(['id-c-rider-sub', 'id-c-sub-rent', 'id-c-serve', 'id-c-and-rider']);
    expect(v.connections.find((c) => c.id === 'id-c-and-rider')!.bendpoints).toEqual([
      { x: 595, y: 240 },
      { x: 300, y: 240 },
      { x: 96, y: 240 },
    ]);
    expect(p.views.find((x) => x.id === 'id-view-tech')!.nodes.find((n) => n.id === 'id-n-cloud')).toMatchObject({ x: 0, y: 36 });
  });
});

describe('Archi archives (zip with model.xml and images)', () => {
  const xml = new TextEncoder().encode(fixture('bike-share.archimate'));

  it('reads model.xml from a deflated archive and reports the images', async () => {
    const r = await parseArchiFile(zip([{ name: 'model.xml', data: xml }, { name: 'images/_dock.png', data: PNG }, { name: 'images/_bike.png', data: PNG }]));
    expect(r.ok).toBe(true);
    expect(r.detected).toMatchObject({ format: 'Archi model archive', schemaVersion: '5.0.0' });
    expect(r.model).toEqual(parseOk(fixture('bike-share.archimate')));
    expect(r.issues.filter((i) => i.code === 'images-not-imported').map((i) => i.message)).toEqual([
      'The file is an Archi archive with 2 images. Images are not imported.',
      '1 shape or specialization uses a custom image. Images are not imported.',
    ]);
  });

  it('reads stored entries and ignores other files with a note', async () => {
    const r = await parseArchiFile(zip([{ name: 'images/', data: new Uint8Array(), method: 0 }, { name: 'model.xml', data: xml, method: 0 }, { name: 'notes.txt', data: PNG, method: 0 }]));
    expect(r.ok).toBe(true);
    expect(r.issues.find((i) => i.code === 'images-not-imported')?.message).toBe('The file is an Archi archive with 0 images. Images are not imported. It also holds 1 other file, which was ignored.');
  });

  it('reads plain XML bytes too', async () => {
    const r = await parseArchiFile(xml);
    expect(r.ok).toBe(true);
    expect(r.detected.format).toBe('Archi model file');
    expect(r.issues.some((i) => i.message.includes('Archi archive'))).toBe(false);
  });

  it('refuses a zip without model.xml, a damaged archive and a damaged entry', async () => {
    expect(errorCodes(await parseArchiFile(zip([{ name: 'images/a.png', data: PNG }])))).toEqual(['archive-without-model']);
    const good = zip([{ name: 'model.xml', data: xml }]);
    expect(errorCodes(await parseArchiFile(good.slice(0, good.length - 30)))).toEqual(['archive-damaged']);
    expect(errorCodes(await parseArchiFile(zip([{ name: 'model.xml', data: xml, crc: 1234 }])))).toEqual(['archive-damaged']);
    const corrupt = zip([{ name: 'model.xml', data: xml }]);
    corrupt.fill(0xff, 40, 80);
    expect(errorCodes(await parseArchiFile(corrupt))).toEqual(['archive-damaged']);
  });

  it('applies the size limit to the unpacked model', async () => {
    const r = await parseArchiFile(zip([{ name: 'model.xml', data: xml }]), { maxBytes: 1000 });
    expect(errorCodes(r)).toEqual(['too-large']);
  });

  it('says how to read an archive that was decoded as text', () => {
    expect(errorCodes(parseArchiModel('PK\u0003\u0004rest'))).toEqual(['archive-not-unpacked']);
  });
});

describe('refusals and reference checks', () => {
  it('refuses a file whose root is not an Archi model', () => {
    const r = parseArchiModel(fixture('invalid-wrong-root.archimate'));
    expect(r.ok).toBe(false);
    expect(errorCodes(r)).toEqual(['wrong-root']);
    expect(r.issues[0].message).toContain('expected an <archimate:model> root element');
    const exchange = parseArchiModel(readFileSync(join(EXCHANGE_FIXTURES, 'ferry-cooperative.xml'), 'utf8'));
    expect(exchange.issues[0].message).toBe('This is an Open Group exchange file, not an Archi model file. Import it as an exchange file (.xml).');
  });

  it('refuses DOCTYPE and entity declarations before parsing', () => {
    const r = parseArchiModel(fixture('invalid-doctype.archimate'));
    expect(errorCodes(r)).toEqual(['doctype-forbidden']);
    expect(r.issues[0].message).toContain('Archi model files never need them');
  });

  it('refuses malformed XML, empty files and files over the size limit', () => {
    expect(errorCodes(parseArchiModel('<archimate:model xmlns:archimate="http://www.archimatetool.com/archimate" version="5.0.0">'))).toEqual(['not-xml']);
    expect(errorCodes(parseArchiModel('  '))).toEqual(['not-xml']);
    expect(errorCodes(parseArchiModel(fixture('bike-share.archimate'), { maxBytes: 1000 }))).toEqual(['too-large']);
  });

  it('reports dangling references like the exchange path: errors for relationships, warnings for views', () => {
    const r = parseArchiModel(fixture('invalid-dangling.archimate'));
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => [i.severity, i.code, i.ids])).toEqual([
      ['warning', 'dangling-reference', ['id-desk']],
      ['warning', 'dangling-view-reference', ['id-n-ref']],
      ['error', 'dangling-reference', ['id-r-dangling']],
      ['warning', 'dangling-view-reference', ['id-n-ghost']],
      ['warning', 'dangling-view-reference', ['id-c-gone']],
      ['info', 'view-reference-as-label', []],
    ]);
    expect(r.issues[2].message).toBe('Relationship id-r-dangling has target id-not-there, which is not an element or relationship in the file.');
  });

  it('refuses models from Archi 3 and earlier (ArchiMate 2) and tells the student what to do', () => {
    const r = parseArchiModel(fixture('old-version.archimate'));
    expect(r.ok).toBe(false);
    expect(errorCodes(r)).toEqual(['unsupported-version']);
    expect(r.detected.schemaVersion).toBe('3.1.1');
    expect(r.issues[0].message).toBe(
      'This Archi model has model version 3.1.1, from Archi 3 or earlier (ArchiMate 2). EnterArch reads model version 4.0.0 and later (ArchiMate 3). Open it in a current Archi (version 4 or later), save it, and import the saved file; Archi converts the model when it saves.',
    );
    const noVersion = parseArchiModel(fixture('bike-share.archimate').replace(' version="5.0.0"', ''));
    expect(errorCodes(noVersion)).toEqual(['unsupported-version']);
  });

  it('accepts Archi 4 models and notes newer model versions', () => {
    expect(parseArchiModel(fixture('bike-share.archimate').replace('version="5.0.0"', 'version="4.0.0"')).ok).toBe(true);
    const newer = parseArchiModel(fixture('bike-share.archimate').replace('version="5.0.0"', 'version="5.1.0"'));
    expect(newer.ok).toBe(true);
    expect(newer.issues[0]).toMatchObject({ severity: 'info', code: 'newer-version' });
  });

  it('reports duplicate identifiers as errors', () => {
    const r = parseArchiModel(fixture('bike-share.archimate').replace('id="id-subscriber"', 'id="id-rider"'));
    expect(errorCodes(r)).toContain('duplicate-identifier');
  });

  it('reports unknown content instead of dropping it silently', () => {
    const r = parseArchiModel(
      oneView(
        `
      <child xsi:type="archimate:DiagramObject" id="id-n1" archimateElement="id-pr"><bounds x="10" y="10"/>
        <child xsi:type="archimate:FancyShape" id="id-n2"><bounds/></child>
        <sourceConnection xsi:type="archimate:Connection" id="id-c1" source="id-n1" target="id-n2" archimateRelationship="id-r1"/>
      </child>
      <wobble/>`,
        `
  <folder name="Relations" id="id-fr" type="relations">
    <element xsi:type="archimate:AssignmentRelationship" id="id-r1" source="id-gr" target="id-pr"/>
    <element xsi:type="archimate:Hologram" name="Future thing" id="id-x1"/>
    <element xsi:type="other:Thing" xmlns:other="urn:example" id="id-x2"/>
  </folder>`,
      ),
    );
    expect(r.ok).toBe(true);
    expect(r.issues.map((i) => [i.severity, i.code])).toEqual([
      ['warning', 'unknown-type'],
      ['warning', 'unsupported-content'],
      ['warning', 'unsupported-content'],
      ['warning', 'unsupported-content'],
      ['warning', 'connections-dropped'],
    ]);
    // An unknown ArchiMate-namespace type is kept for review, like the exchange path.
    expect(r.model!.elements.find((e) => e.identifier === 'id-x1')?.type).toBe('Hologram');
    expect(planMigration(r.model!).elements.find((e) => e.id === 'id-x1')).toMatchObject({ mapping: 'unknown', needsDecision: true });
  });
});
