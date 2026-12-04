// @vitest-environment jsdom
import { createProject, legacy32NamesFor, legacy32TypeFor, type Element, type Project } from '@enterarch/archimate-core';
import { describe, expect, it } from 'vitest';
import { applyMigration, ARCHI_IMPORT_NOTE, exportArchimate3, parseExchangeXml, planMigration, SPECIALIZATION_PROPERTY_ID } from '../src/index.ts';
import { XSD_SKIP_REASON, parseOk, validateXsd } from './helpers.ts';

const NOW = '2026-12-04T10:00:00.000Z';

/** A small ArchiMate 4 project written for these tests. */
function smallProject(): Project {
  const p = createProject({ id: 'prj-export', name: 'Library lending', description: 'Lending desk model', now: NOW });
  const el = (id: string, type: string, name: string, extra: Partial<Element> = {}): [string, Element] => [id, { id, type, name, documentation: '', properties: [], ...extra }];
  return {
    ...p,
    elements: Object.fromEntries([
      el('actor', 'business-actor', 'Librarian'),
      el('lend', 'process', 'Lend a book', { domainContext: 'business' }),
      el('catalogue', 'service', 'Catalogue search', { domainContext: 'application' }),
      el('scan', 'role', 'Scanner operator', { domainContext: 'technology' }),
      el('review', 'process', 'Review loans'),
      el('terms', 'business-object', 'Lending terms', { specialization: 'Contract' }),
      el('card', 'business-object', 'Library card', { specialization: 'Membership', properties: [{ key: 'Cost', value: '12', unit: 'EUR' }] }),
      el('j1', 'junction', '', { junctionType: 'or' }),
      el('due', 'event', 'Go-live', { domainContext: 'implementation-migration' }),
    ]),
    relationships: {
      r1: { id: 'r1', type: 'assignment', source: 'actor', target: 'lend', name: '', documentation: '', properties: [], provenance: { origin: 'user', createdAt: NOW } },
      r2: { id: 'r2', type: 'serving', source: 'catalogue', target: 'lend', name: 'helps', documentation: '', properties: [], provenance: { origin: 'user', createdAt: NOW } },
      r3: { id: 'r3', type: 'access', source: 'lend', target: 'terms', name: '', documentation: '', properties: [], accessMode: 'read', provenance: { origin: 'user', createdAt: NOW } },
      r4: { id: 'r4', type: 'association', source: 'review', target: 'r3', name: '', documentation: '', properties: [], directed: true, provenance: { origin: 'user', createdAt: NOW } },
    },
    views: [
      {
        id: p.views[0].id,
        name: 'Lending',
        kind: 'manual',
        documentation: '',
        nodes: [
          { id: 'n-actor', conceptId: 'actor', x: -80.4, y: -30, w: 120, h: 55.5, variant: 'box', locked: false },
          { id: 'n-lend', conceptId: 'lend', x: 200, y: 40, w: 120, h: 55, variant: 'box', locked: false },
        ],
        connections: [{ id: 'c-1', relationshipId: 'r1', sourceNodeId: 'n-actor', targetNodeId: 'n-lend', bendpoints: [{ x: 60.6, y: -40 }] }],
      },
    ],
  };
}

describe('ArchiMate 4 → 3.2 type mapping', () => {
  it('splits Common Domain types by domain context and restores removed 3.2 types from the specialization', () => {
    expect(legacy32TypeFor({ type: 'process', domainContext: 'application' })).toMatchObject({ id: 'application-process', kind: 'split' });
    expect(legacy32TypeFor({ type: 'event', domainContext: 'implementation-migration' })).toMatchObject({ id: 'implementation-event', kind: 'split' });
    expect(legacy32TypeFor({ type: 'business-object', specialization: 'contract ' })).toMatchObject({ id: 'contract', kind: 'restored', usesSpecialization: true });
    expect(legacy32TypeFor({ type: 'data-object', specialization: 'Contract' })).toMatchObject({ id: 'data-object', kind: 'same' });
    expect(legacy32TypeFor({ type: 'process', domainContext: 'technology', specialization: 'Technology Interaction' })).toMatchObject({ id: 'technology-interaction', kind: 'restored' });
    expect(legacy32TypeFor({ type: 'service' })).toMatchObject({ id: 'business-service', kind: 'defaulted' });
    expect(legacy32TypeFor({ type: 'role', domainContext: 'application' })).toMatchObject({ id: 'business-role', kind: 'approximated' });
    expect(legacy32TypeFor({ type: 'junction', junctionType: 'or' })).toMatchObject({ id: 'or-junction', kind: 'same' });
    expect(legacy32TypeFor({ type: 'no-such-type' })).toBeNull();
  });

  it('names the 3.2 options for palette hints', () => {
    expect(legacy32NamesFor('process')).toBe('Business Process, Application Process or Technology Process, by domain context');
    expect(legacy32NamesFor('role')).toBe('Business Role');
    expect(legacy32NamesFor('event')).toContain('Implementation Event');
    expect(legacy32NamesFor('goal')).toBe('Goal');
  });
});

describe('exportArchimate3', () => {
  it('writes 3.2 types, attributes, specializations and properties', () => {
    const out = exportArchimate3(smallProject(), { now: NOW, appVersion: '0.1.0-pre' });
    expect(out.xml).not.toBeNull();
    const parsed = parseExchangeXml(out.xml!);
    expect(parsed.ok).toBe(true);
    const types = Object.fromEntries(parsed.model!.elements.map((e) => [e.identifier, e.type]));
    expect(types).toMatchObject({
      actor: 'BusinessActor',
      lend: 'BusinessProcess',
      catalogue: 'ApplicationService',
      scan: 'BusinessRole',
      review: 'BusinessProcess',
      terms: 'Contract',
      card: 'BusinessObject',
      j1: 'OrJunction',
      due: 'ImplementationEvent',
    });
    expect(out.summary).toMatchObject({ elements: 9, relationships: 4, views: 1, restored: 1, defaulted: 1, approximated: 1 });

    const rel = Object.fromEntries(parsed.model!.relationships.map((r) => [r.identifier, r]));
    expect(rel.r3).toMatchObject({ type: 'Access', accessType: 'Read' });
    expect(rel.r4).toMatchObject({ type: 'Association', isDirected: true, target: 'r3' });

    // Specialization uses Archi's property definition; the restored Contract does not repeat it.
    const card = parsed.model!.elements.find((e) => e.identifier === 'card')!;
    expect(card.properties.find((p) => p.definitionRef === SPECIALIZATION_PROPERTY_ID)?.values[0].value).toBe('Membership');
    const defs = new Map(parsed.model!.propertyDefinitions.map((d) => [d.identifier, d.names[0].value]));
    expect(card.properties.map((p) => defs.get(p.definitionRef))).toEqual(['Specialization', 'Cost (EUR)']);
    expect(parsed.model!.elements.find((e) => e.identifier === 'terms')!.properties).toEqual([]);

    const codes = out.issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['context-defaulted', 'type-approximated', 'units-in-name', 'view-shifted', 'rules-not-checked']));
    expect(out.issues.find((i) => i.code === 'context-defaulted')!.ids).toEqual(['review']);
  });

  it('meets the structure Archi’s importer requires: elements present, integer non-negative coordinates, resolvable references', () => {
    const out = exportArchimate3(smallProject(), { now: NOW });
    const doc = new DOMParser().parseFromString(out.xml!, 'application/xml');
    const NS = 'http://www.opengroup.org/xsd/archimate/3.0/';
    const all = (tag: string) => Array.from(doc.getElementsByTagNameNS(NS, tag));
    expect(all('elements')).toHaveLength(1);
    const ids = new Set(Array.from(doc.querySelectorAll('[identifier]')).map((e) => e.getAttribute('identifier')!));
    expect(ids.size).toBe(doc.querySelectorAll('[identifier]').length); // unique in the whole file
    for (const id of ids) expect(id).toMatch(/^[A-Za-z_][\w.-]*$/);
    const elementIds = new Set(all('element').map((e) => e.getAttribute('identifier')));
    const nodeIds = new Set(all('node').map((e) => e.getAttribute('identifier')));
    for (const n of all('node')) {
      expect(elementIds.has(n.getAttribute('elementRef'))).toBe(true);
      for (const a of ['x', 'y', 'w', 'h']) expect(n.getAttribute(a)).toMatch(/^\d+$/);
    }
    for (const c of all('connection')) {
      expect(nodeIds.has(c.getAttribute('source'))).toBe(true);
      expect(nodeIds.has(c.getAttribute('target'))).toBe(true);
    }
    for (const b of all('bendpoint')) {
      expect(b.getAttribute('x')).toMatch(/^\d+$/);
      expect(b.getAttribute('y')).toMatch(/^\d+$/);
    }
    // The view was shifted by the same amount for shapes and bendpoints.
    const actor = all('node').find((n) => n.getAttribute('elementRef') === 'actor')!;
    expect([actor.getAttribute('x'), actor.getAttribute('y')]).toEqual(['24', '34']);
    expect([all('bendpoint')[0].getAttribute('x'), all('bendpoint')[0].getAttribute('y')]).toEqual(['165', '24']);
  });

  it('changes invalid or repeated identifiers and leaves out what cannot be written', () => {
    const p = smallProject();
    p.elements['1bad id'] = { id: '1bad id', type: 'goal', name: 'Lend more', documentation: '', properties: [] };
    p.elements.ghost = { id: 'ghost', type: 'no-such-type', name: 'Ghost', documentation: '', properties: [] };
    p.relationships.r5 = { id: 'r5', type: 'association', source: 'ghost', target: 'actor', name: '', documentation: '', properties: [], provenance: { origin: 'user', createdAt: NOW } };
    p.relationships.r6 = { id: 'r6', type: 'association', source: 'r5', target: 'actor', name: '', documentation: '', properties: [], provenance: { origin: 'user', createdAt: NOW } };
    const out = exportArchimate3(p);
    const parsed = parseExchangeXml(out.xml!);
    expect(parsed.ok).toBe(true);
    expect(parsed.model!.elements.map((e) => e.identifier)).toContain('id-1bad_id');
    expect(parsed.model!.relationships.map((r) => r.identifier)).not.toEqual(expect.arrayContaining(['r5']));
    expect(parsed.model!.relationships.map((r) => r.identifier)).not.toContain('r6');
    expect(out.issues.find((i) => i.code === 'relationship-not-exported')!.ids.sort()).toEqual(['r5', 'r6']);
    expect(out.issues.find((i) => i.code === 'element-not-exported')!.ids).toEqual(['ghost']);
  });

  it('says in a comment after the XML declaration how to open the file in Archi', () => {
    const out = exportArchimate3(smallProject(), { now: NOW });
    const [decl, comment, root] = out.xml!.split('\n');
    expect(decl).toBe('<?xml version="1.0" encoding="UTF-8"?>');
    expect(comment).toBe(`<!-- ${ARCHI_IMPORT_NOTE} -->`);
    expect(ARCHI_IMPORT_NOTE).toContain('File > Import > Model From Open Exchange File...');
    expect(ARCHI_IMPORT_NOTE).not.toContain('--');
    expect(root.startsWith('<model ')).toBe(true);
    const doc = new DOMParser().parseFromString(out.xml!, 'application/xml');
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(doc.documentElement.localName).toBe('model');
  });

  it('refuses a project without elements (Archi rejects such files)', () => {
    const out = exportArchimate3(createProject({ name: 'Empty', now: NOW }));
    expect(out.xml).toBeNull();
    expect(out.issues[0]).toMatchObject({ severity: 'error', code: 'no-elements' });
  });

  it('round trip: a 3.x file imported with the proposed mappings exports every element as its original 3.x type', () => {
    const source = parseOk('ferry-cooperative.xml');
    const plan = planMigration(source);
    const imported = applyMigration(source, plan, {}, { projectId: 'prj-ferry', now: NOW }).project;
    const out = exportArchimate3(imported, { now: NOW });
    const back = parseExchangeXml(out.xml!);
    expect(back.ok).toBe(true);
    const original = new Map(source.elements.map((e) => [e.identifier, e.type]));
    const exported = new Map(back.model!.elements.map((e) => [e.identifier, e.type]));
    const kept = plan.elements.filter((e) => e.proposed.action !== 'drop');
    expect(kept.length).toBeGreaterThan(55);
    for (const e of kept) expect([e.id, exported.get(e.id)]).toEqual([e.id, original.get(e.id)]);
    // Relationships the migration kept unchanged come back with their type.
    const rels = new Map(back.model!.relationships.map((r) => [r.identifier, r.type]));
    for (const r of plan.relationships.filter((x) => x.status === 'kept')) expect(rels.get(r.id)).toBe(source.relationships.find((s) => s.identifier === r.id)!.type);
  });

  it('import maps Archi’s specialization property back to the specialization', () => {
    const out = exportArchimate3(smallProject(), { now: NOW });
    const model = parseExchangeXml(out.xml!).model!;
    const p = applyMigration(model, planMigration(model), {}, { projectId: 'prj-back', now: NOW }).project;
    expect(p.elements.card).toMatchObject({ type: 'business-object', specialization: 'Membership' });
    expect(p.elements.card.properties.map((x) => x.key)).toEqual(['Cost (EUR)']);
    expect(p.elements.terms).toMatchObject({ type: 'business-object', specialization: 'Contract' });
    expect(p.elements.lend).toMatchObject({ type: 'process', domainContext: 'business' });
  });

  it.skipIf(XSD_SKIP_REASON !== null)(`validates against the pinned 3.1 exchange schemas${XSD_SKIP_REASON ? ` [SKIPPED: ${XSD_SKIP_REASON}]` : ''}`, () => {
    for (const [name, project] of [
      ['small', smallProject()],
      ['ferry', (() => {
        const m = parseOk('ferry-cooperative.xml');
        return applyMigration(m, planMigration(m), {}, { projectId: 'prj-ferry', now: NOW }).project;
      })()],
    ] as const) {
      const out = exportArchimate3(project, { now: NOW, appVersion: '0.1.0-pre' });
      const r = validateXsd({ text: out.xml!, name: `export3-${name}.xml` });
      expect(r.output).toContain('validates');
      expect(r.valid).toBe(true);
    }
  });
});
