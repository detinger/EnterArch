// @vitest-environment jsdom
import { createProject, type Element, type Project, type Relationship } from '@enterarch/archimate-core';
import { describe, expect, it } from 'vitest';
import { ARCHI_MODEL_VERSION, ARCHI_NAMESPACE, exportArchimate3, parseArchiModel, parseExchangeXml, serializeArchiModel, type ExchangeModel, type ExchangeNode } from '../src/index.ts';
import { fixture } from './helpers.ts';

const NOW = '2026-12-04T10:00:00.000Z';
const XSI = 'http://www.w3.org/2001/XMLSchema-instance';

/** An ArchiMate 4 project written for these tests: every attribute Archi stores, and a nested-free view with bendpoints. */
function project(): Project {
  const p = createProject({ id: 'prj-archi', name: 'Library & lending <desk>', description: 'Lending desk model\nsecond line', now: NOW });
  const el = (id: string, type: string, name: string, extra: Partial<Element> = {}): [string, Element] => [id, { id, type, name, documentation: '', properties: [], ...extra }];
  const rel = (id: string, type: Relationship['type'], source: string, target: string, extra: Partial<Relationship> = {}): [string, Relationship] => [
    id,
    { id, type, source, target, name: '', documentation: '', properties: [], provenance: { origin: 'user', createdAt: NOW }, ...extra },
  ];
  return {
    ...p,
    elements: Object.fromEntries([
      el('actor', 'business-actor', 'Librarian "head"', { documentation: 'Runs the desk.\nTwo lines.', properties: [{ key: 'Team', value: 'Front & back' }] }),
      el('lend', 'process', 'Lend a book', { domainContext: 'business' }),
      el('catalogue', 'service', 'Catalogue search', { domainContext: 'application' }),
      el('terms', 'business-object', 'Lending terms', { specialization: 'Contract' }),
      el('rules', 'business-object', 'House rules', { specialization: 'Contract' }),
      el('card', 'business-object', 'Library card', { specialization: 'Membership' }),
      el('j1', 'junction', '', { junctionType: 'or' }),
      el('j2', 'junction', ''),
      el('goal', 'goal', 'Fast loans'),
      el('server', 'node', 'Loan server'),
      el('plan', 'work-package', 'Self-service kiosks'),
    ]),
    relationships: Object.fromEntries([
      rel('r-assign', 'assignment', 'actor', 'lend'),
      rel('r-serve', 'serving', 'catalogue', 'lend', { name: 'helps' }),
      rel('r-read', 'access', 'lend', 'terms', { accessMode: 'read' }),
      rel('r-write', 'access', 'lend', 'card', { accessMode: 'write' }),
      rel('r-rw', 'access', 'lend', 'rules', { accessMode: 'readwrite' }),
      rel('r-plain', 'access', 'lend', 'card'),
      rel('r-infl', 'influence', 'lend', 'goal', { influenceStrength: '++' }),
      rel('r-assoc', 'association', 'goal', 'r-serve', { directed: true }),
      rel('r-j1', 'triggering', 'lend', 'j1'),
      rel('r-j2', 'triggering', 'j1', 'j2'),
    ]),
    views: [
      {
        id: p.views[0].id,
        name: 'Lending',
        kind: 'manual',
        documentation: 'The desk.',
        nodes: [
          { id: 'n-actor', conceptId: 'actor', x: 40, y: 40, w: 120, h: 55, variant: 'box', locked: false },
          { id: 'n-lend', conceptId: 'lend', x: 300, y: 40, w: 121, h: 55, variant: 'box', locked: false },
          { id: 'n-cat', conceptId: 'catalogue', x: 300, y: 200, w: 120, h: 55, variant: 'box', locked: false },
        ],
        connections: [
          { id: 'c-assign', relationshipId: 'r-assign', sourceNodeId: 'n-actor', targetNodeId: 'n-lend', bendpoints: [{ x: 230, y: 20 }] },
          { id: 'c-serve', relationshipId: 'r-serve', sourceNodeId: 'n-cat', targetNodeId: 'n-lend', bendpoints: [] },
        ],
      },
    ],
  };
}

function write(p = project()) {
  const out = exportArchimate3(p, { now: NOW, appVersion: 'test' });
  const xml = serializeArchiModel(out.model!);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  return { out, xml, doc };
}

const type = (el: Element | globalThis.Element) => (el as globalThis.Element).getAttributeNS(XSI, 'type');

describe('Archi .archimate writer', () => {
  it('writes Archi’s model root and the nine typed top-level folders in Archi’s order', () => {
    const { doc } = write();
    const root = doc.documentElement;
    expect(root.namespaceURI).toBe(ARCHI_NAMESPACE);
    expect(root.localName).toBe('model');
    expect(root.prefix).toBe('archimate');
    expect(root.getAttribute('version')).toBe(ARCHI_MODEL_VERSION);
    expect(root.getAttribute('name')).toBe('Library & lending <desk>');
    const folders = Array.from(root.children).filter((c) => c.localName === 'folder');
    expect(folders.map((f) => f.getAttribute('type'))).toEqual(['strategy', 'business', 'application', 'technology', 'motivation', 'implementation_migration', 'other', 'relations', 'diagrams']);
    expect(folders.map((f) => f.getAttribute('name'))).toEqual(['Strategy', 'Business', 'Application', 'Technology & Physical', 'Motivation', 'Implementation & Migration', 'Other', 'Relations', 'Views']);
    expect(root.querySelector(':scope > purpose')?.textContent).toBe('Lending desk model\nsecond line');
    expect(Array.from(root.querySelectorAll(':scope > property')).map((p) => p.getAttribute('key'))).toEqual(['Exported from', 'Exported at']);
  });

  it('puts each element in its layer folder with Archi’s class name; ids are unique', () => {
    const { doc, out } = write();
    const folderOf = (name: string) => doc.querySelector(`element[name="${name}"]`)?.parentElement?.getAttribute('type');
    expect(folderOf('Lend a book')).toBe('business');
    expect(folderOf('Catalogue search')).toBe('application');
    expect(folderOf('Loan server')).toBe('technology');
    expect(folderOf('Fast loans')).toBe('motivation');
    expect(folderOf('Self-service kiosks')).toBe('implementation_migration');
    expect(type(doc.querySelector('element[name="Lend a book"]')!)).toBe('archimate:BusinessProcess');
    expect(type(doc.querySelector('element[name="Catalogue search"]')!)).toBe('archimate:ApplicationService');
    const ids = Array.from(doc.querySelectorAll('[id]')).map((e) => e.getAttribute('id'));
    expect(new Set(ids).size).toBe(ids.length);
    expect(doc.querySelectorAll('folder[type="relations"] > element')).toHaveLength(out.summary.relationships);
  });

  it('writes access types, influence strength, directed association and junction types as Archi stores them', () => {
    const { doc } = write();
    const rel = (src: string) => doc.querySelector(`[id="${src}"]`)!;
    expect(type(rel('r-read'))).toBe('archimate:AccessRelationship');
    expect(rel('r-read').getAttribute('accessType')).toBe('1');
    expect(rel('r-write').getAttribute('accessType')).toBe('0');
    expect(rel('r-rw').getAttribute('accessType')).toBe('3');
    expect(rel('r-plain').getAttribute('accessType')).toBe('2');
    expect(rel('r-infl').getAttribute('strength')).toBe('++');
    expect(rel('r-assoc').getAttribute('directed')).toBe('true');
    expect(rel('r-assoc').getAttribute('target')).toBe('r-serve');
    expect(type(rel('j1'))).toBe('archimate:Junction');
    expect(rel('j1').getAttribute('type')).toBe('or');
    expect(rel('j2').hasAttribute('type')).toBe(false);
    expect(rel('j1').parentElement!.getAttribute('type')).toBe('other');
  });

  it('turns specializations into Archi profiles, one per name and concept type; removed 3.2 types come back as types', () => {
    const { doc } = write();
    const profiles = Array.from(doc.documentElement.querySelectorAll(':scope > profile'));
    expect(profiles.map((p) => [p.getAttribute('name'), p.getAttribute('conceptType')])).toEqual([['Membership', 'BusinessObject']]);
    expect(doc.querySelector('[id="card"]')!.getAttribute('profiles')).toBe(profiles[0].getAttribute('id'));
    // "Contract" names a 3.2 type, so the element is a Contract rather than a business object with a profile.
    for (const id of ['terms', 'rules']) {
      expect(type(doc.querySelector(`[id="${id}"]`)!)).toBe('archimate:Contract');
      expect(doc.querySelector(`[id="${id}"]`)!.hasAttribute('profiles')).toBe(false);
    }
    // The specialization is a profile, not a property.
    expect(doc.querySelector('[id="card"] > property')).toBeNull();
    expect(doc.querySelector('[id="actor"] > property')!.getAttribute('key')).toBe('Team');
    expect(doc.querySelector('[id="actor"] > documentation')!.textContent).toBe('Runs the desk.\nTwo lines.');
  });

  it('one profile serves every element with the same specialization and type', () => {
    const p = project();
    p.elements.server = { ...p.elements.server, specialization: 'Cloud host' };
    p.elements.extra = { id: 'extra', type: 'node', name: 'Backup server', documentation: '', properties: [], specialization: 'Cloud host' };
    const { doc } = write(p);
    const cloud = Array.from(doc.documentElement.querySelectorAll(':scope > profile')).filter((x) => x.getAttribute('name') === 'Cloud host');
    expect(cloud).toHaveLength(1);
    expect(cloud[0].getAttribute('conceptType')).toBe('Node');
    expect(doc.querySelector('[id="server"]')!.getAttribute('profiles')).toBe(cloud[0].getAttribute('id'));
    expect(doc.querySelector('[id="extra"]')!.getAttribute('profiles')).toBe(cloud[0].getAttribute('id'));
  });

  it('views: diagram objects reference elements, connections reference relationships with matching ends, bendpoints are offsets from the centres', () => {
    const { doc, out } = write();
    const view = doc.querySelector('folder[type="diagrams"] > element')!;
    expect(type(view)).toBe('archimate:ArchimateDiagramModel');
    expect(view.getAttribute('name')).toBe('Lending');
    expect(view.querySelector(':scope > documentation')!.textContent).toBe('The desk.');
    const objects = Array.from(view.querySelectorAll('child'));
    expect(objects).toHaveLength(3);
    const elementOf = new Map(objects.map((o) => [o.getAttribute('id')!, o.getAttribute('archimateElement')!]));
    for (const o of objects) {
      expect(type(o)).toBe('archimate:DiagramObject');
      expect(doc.querySelector(`folder:not([type="relations"]):not([type="diagrams"]) element[id="${o.getAttribute('archimateElement')}"]`)).not.toBeNull();
    }
    const connections = Array.from(view.querySelectorAll('sourceConnection'));
    expect(connections).toHaveLength(2);
    for (const c of connections) {
      expect(type(c)).toBe('archimate:Connection');
      expect(c.getAttribute('source')).toBe(c.parentElement!.getAttribute('id'));
      const rel = doc.querySelector(`folder[type="relations"] > element[id="${c.getAttribute('archimateRelationship')}"]`)!;
      expect(rel.getAttribute('source')).toBe(elementOf.get(c.getAttribute('source')!));
      expect(rel.getAttribute('target')).toBe(elementOf.get(c.getAttribute('target')!));
      const target = view.querySelector(`child[id="${c.getAttribute('target')}"]`)!;
      expect(target.getAttribute('targetConnections')!.split(' ')).toContain(c.getAttribute('id'));
    }

    // The exchange model has absolute bounds and bendpoints; Archi stores offsets from the centres.
    const xv = out.model!.views[0];
    const node = (conceptId: string) => xv.nodes.find((n) => n.elementRef === conceptId)!;
    const actor = node('actor');
    const lend = node('lend');
    const bounds = view.querySelector(`child[archimateElement="actor"] > bounds`)!;
    expect([bounds.getAttribute('x'), bounds.getAttribute('y'), bounds.getAttribute('width'), bounds.getAttribute('height')].map(Number)).toEqual([actor.x, actor.y, actor.w, actor.h]);
    const bp = xv.connections.find((c) => c.relationshipRef === 'r-assign')!.bendpoints[0];
    const b = view.querySelector('sourceConnection[archimateRelationship="r-assign"] > bendpoint')!;
    expect(Number(b.getAttribute('startX'))).toBe(bp.x - (actor.x + Math.trunc(actor.w / 2)));
    expect(Number(b.getAttribute('startY'))).toBe(bp.y - (actor.y + Math.trunc(actor.h / 2)));
    expect(Number(b.getAttribute('endX'))).toBe(bp.x - (lend.x + Math.trunc(lend.w / 2)));
    expect(Number(b.getAttribute('endY'))).toBe(bp.y - (lend.y + Math.trunc(lend.h / 2)));
  });

  it('escapes names and text so Archi reads them back unchanged', () => {
    const { doc, xml } = write();
    expect(doc.querySelector('[id="actor"]')!.getAttribute('name')).toBe('Librarian "head"');
    expect(xml).toContain('name="Librarian &quot;head&quot;"');
    expect(xml).toContain('Lending desk model\nsecond line</purpose>');
  });

  it('round trip: what the writer emits, Archi’s format reader reads back unchanged', () => {
    const { out, xml } = write();
    const back = parseArchiModel(xml);
    expect(back.issues.filter((i) => i.severity !== 'info')).toEqual([]);
    expect(back.ok).toBe(true);
    const a = out.model!;
    const b = back.model!;
    const els = (m: ExchangeModel) => m.elements.map((e) => [e.identifier, e.type, e.names[0]?.value ?? '', e.documentation[0]?.value ?? '']).sort();
    expect(els(b)).toEqual(els(a));
    const rels = (m: ExchangeModel) => m.relationships.map((r) => [r.identifier, r.type, r.source, r.target, r.accessType ?? '', r.modifier ?? '', String(r.isDirected ?? false)]).sort();
    expect(rels(b)).toEqual(rels(a));
    const shapes = (m: ExchangeModel) => m.views.flatMap((v) => v.nodes.map((n) => [n.identifier, n.elementRef, n.x, n.y, n.w, n.h])).sort();
    expect(shapes(b)).toEqual(shapes(a));
    const lines = (m: ExchangeModel) => m.views.flatMap((v) => v.connections.map((c) => [c.identifier, c.relationshipRef, c.source, c.target, JSON.stringify(c.bendpoints)])).sort();
    expect(lines(b)).toEqual(lines(a));
  });

  it('groups, notes and nested shapes from an exchange file survive; connections to shapes that are not written are dropped', () => {
    const parsed = parseExchangeXml(fixture('ferry-cooperative.xml'));
    expect(parsed.ok).toBe(true);
    const xml = serializeArchiModel(parsed.model!);
    const back = parseArchiModel(xml);
    expect(back.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(back.issues.filter((i) => i.code === 'dangling-reference')).toEqual([]);
    const flat = (nodes: ExchangeNode[]): ExchangeNode[] => nodes.flatMap((n) => [n, ...flat(n.nodes)]);
    for (const [i, v] of back.model!.views.entries()) {
      const before = new Map(flat(parsed.model!.views[i].nodes).map((n) => [n.identifier, n]));
      const after = flat(v.nodes);
      const ids = new Set(after.map((n) => n.identifier));
      for (const n of after) {
        const src = before.get(n.identifier)!;
        expect([n.type, n.x, n.y, n.w, n.h], n.identifier).toEqual([src.type, src.x, src.y, src.w, src.h]);
      }
      for (const c of v.connections) expect(ids.has(c.source) && ids.has(c.target), c.identifier).toBe(true);
    }
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    expect(doc.querySelectorAll('child[*|type="archimate:Group"]').length).toBeGreaterThan(0);
  });
});
