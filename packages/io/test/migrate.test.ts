// @vitest-environment jsdom
import { ARCHIMATE_32_TYPES, MAPPING_32_TO_4, ProjectSchema, elementType } from '@enterarch/archimate-core';
import { describe, expect, it } from 'vitest';
import {
  applyMigration,
  planMigration,
  type ExchangeElement,
  type ExchangeModel,
  type ExchangeRelationship,
  type ExchangeView,
  type MigrationDecisions,
} from '../src/index.ts';
import { EXCHANGE_ELEMENT_TYPES, kebabToPascal, pascalToKebab } from '../src/vocabulary.ts';
import { fixture, parse, parseOk } from './helpers.ts';

const NOW = '2026-12-04T10:00:00.000Z';
const OPTS = { projectId: 'prj-test', now: NOW };

function el(identifier: string, type: string, name = identifier): ExchangeElement {
  return { identifier, type, names: name ? [{ value: name, lang: 'en' }] : [], documentation: [], properties: [] };
}

function rel(identifier: string, type: string, source: string, target: string, extra: Partial<ExchangeRelationship> = {}): ExchangeRelationship {
  return { identifier, type, source, target, names: [], documentation: [], properties: [], ...extra };
}

function staging(elements: ExchangeElement[], relationships: ExchangeRelationship[] = [], views: ExchangeView[] = []): ExchangeModel {
  return {
    identifier: 'm',
    names: [{ value: 'Test model' }],
    documentation: [],
    properties: [],
    propertyDefinitions: [],
    elements,
    relationships,
    organizations: [],
    views,
    preserved: [],
  };
}

const errors = (o: { diagnostics: { severity: string; code: string }[] }) => o.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);

describe('vocabulary', () => {
  it('every exchange element type (except junctions) is a 3.2 inventory type, and back', () => {
    const ids = EXCHANGE_ELEMENT_TYPES.filter((t) => !t.endsWith('Junction')).map(pascalToKebab);
    expect(new Set(ids)).toEqual(new Set(ARCHIMATE_32_TYPES.map((t) => t.id)));
    for (const t of ARCHIMATE_32_TYPES) expect(kebabToPascal(t.id)).toBe(EXCHANGE_ELEMENT_TYPES.find((x) => pascalToKebab(x) === t.id));
  });
});

describe('planMigration: element mapping for every 3.2 type', () => {
  const model = staging(ARCHIMATE_32_TYPES.map((t) => el(`e-${t.id}`, kebabToPascal(t.id), t.name)));
  const plan = planMigration(model);
  const item = (id: string) => plan.elements.find((e) => e.id === `e-${id}`)!;

  it('follows MAPPING_32_TO_4 for all 60 types', () => {
    expect(plan.elements).toHaveLength(60);
    for (const m of MAPPING_32_TO_4) {
      const it = item(m.from);
      expect(it.from).toBe(m.from);
      expect(it.mapping).toBe(m.kind);
      if (m.kind === 'removed') {
        expect(it.needsDecision).toBe(true);
        expect(it.reason).toContain(m.suggestion!);
      } else {
        expect(it.needsDecision).toBe(false);
        expect(it.proposed).toEqual(m.domainContext ? { action: 'convert', to: m.to, domainContext: m.domainContext } : { action: 'convert', to: m.to });
      }
    }
    expect(plan.summary).toEqual({ same: 35, merged: 17, moved: 1, removed: 7, unknown: 0, needsDecision: 7 });
  });

  it('proposes the first suggested replacement for removed types and offers the others', () => {
    expect(item('contract').proposed).toEqual({ action: 'convert', to: 'business-object' });
    expect(item('representation').proposed).toEqual({ action: 'convert', to: 'material' });
    expect(item('representation').alternatives).toEqual([
      { action: 'convert', to: 'data-object' },
      { action: 'convert', to: 'artifact' },
      { action: 'drop' },
    ]);
    expect(item('constraint').proposed).toEqual({ action: 'convert', to: 'requirement' });
    expect(item('gap').proposed).toEqual({ action: 'convert', to: 'assessment' });
    expect(item('gap').alternatives).toContainEqual({ action: 'drop' });
    for (const d of ['business', 'application', 'technology'] as const) {
      const it = item(`${d}-interaction`);
      expect(it.proposed).toEqual({ action: 'convert', to: 'process', domainContext: d });
      expect(it.alternatives[0]).toEqual({ action: 'convert', to: 'function', domainContext: d });
      expect(it.reason).toContain('Collaboration');
    }
  });

  it('every proposed or alternative conversion targets an ArchiMate 4 type', () => {
    for (const e of plan.elements) {
      for (const a of [e.proposed, ...e.alternatives]) if (a.action === 'convert') expect(elementType('archimate-4', a.to), a.to).toBeDefined();
    }
  });

  it('applies: merged and moved types carry their domain context; removed types keep their 3.x name as specialization', () => {
    const out = applyMigration(model, plan, {}, OPTS);
    const p = out.project;
    expect(p.elements['e-business-role']).toMatchObject({ type: 'role', domainContext: 'business' });
    expect(p.elements['e-application-service']).toMatchObject({ type: 'service', domainContext: 'application' });
    expect(p.elements['e-technology-collaboration']).toMatchObject({ type: 'collaboration', domainContext: 'technology' });
    expect(p.elements['e-implementation-event']).toMatchObject({ type: 'event', domainContext: 'implementation-migration' });
    expect(p.elements['e-path']).toMatchObject({ type: 'path', domainContext: 'technology' });
    expect(p.elements['e-business-actor']).toEqual({ id: 'e-business-actor', type: 'business-actor', name: 'Business Actor', documentation: '', properties: [] });
    expect(p.elements['e-contract']).toMatchObject({ type: 'business-object', specialization: 'Contract' });
    expect(p.elements['e-technology-interaction']).toMatchObject({ type: 'process', domainContext: 'technology', specialization: 'Technology Interaction' });
    expect(errors(out)).toEqual([]);
  });
});

describe('planMigration: junctions and unknown types', () => {
  it('maps And/Or junctions to ArchiMate 4 junctions with their kind', () => {
    const model = staging([el('a', 'BusinessProcess'), el('j1', 'AndJunction', ''), el('j2', 'OrJunction', ''), el('b', 'BusinessProcess'), el('c', 'BusinessProcess')], [
      rel('r1', 'Triggering', 'a', 'j1'),
      rel('r2', 'Triggering', 'j1', 'j2'),
      rel('r3', 'Triggering', 'j2', 'b'),
      rel('r4', 'Triggering', 'j2', 'c'),
    ]);
    const plan = planMigration(model);
    expect(plan.elements.find((e) => e.id === 'j1')).toMatchObject({ from: 'and-junction', mapping: 'same', proposed: { action: 'convert', to: 'junction' } });
    const out = applyMigration(model, plan, {}, OPTS);
    expect(out.project.elements.j1).toMatchObject({ type: 'junction', junctionType: 'and' });
    expect(out.project.elements.j2).toMatchObject({ type: 'junction', junctionType: 'or' });
    expect(plan.relationships.every((r) => r.status === 'kept')).toBe(true);
    expect(errors(out)).toEqual([]);
  });

  it('flags relationships through a junction when the ends are not allowed after migration', () => {
    const model = staging([el('actor', 'BusinessActor'), el('j', 'AndJunction', ''), el('p1', 'BusinessProcess'), el('p2', 'BusinessProcess')], [
      rel('in', 'Triggering', 'actor', 'j'),
      rel('out1', 'Triggering', 'j', 'p1'),
      rel('out2', 'Triggering', 'j', 'p2'),
    ]);
    const plan = planMigration(model);
    expect(plan.relationships.map((r) => r.status)).toEqual(['invalid-after-migration', 'invalid-after-migration', 'invalid-after-migration']);
    expect(plan.relationships[0].reason).toContain('Through the junction');
    const out = applyMigration(model, plan, {}, OPTS);
    expect(Object.values(out.project.relationships).map((r) => r.type)).toEqual(['association', 'association', 'association']);
    expect(errors(out)).toEqual([]);
    const kept = applyMigration(model, plan, { in: { action: 'keep' }, out1: { action: 'keep' }, out2: { action: 'keep' } }, OPTS);
    expect(errors(kept)).toContain('E-JCT-002');
  });

  it('unknown element types are dropped unless a type is chosen; unknown relationship types likewise', () => {
    const model = parseOk('invalid-unknown-type.xml');
    const plan = planMigration(model);
    expect(plan.elements.find((e) => e.id === 'u-widget')).toMatchObject({ mapping: 'unknown', from: 'BusinessWidget', proposed: { action: 'drop' }, needsDecision: true });
    expect(plan.relationships.find((r) => r.id === 'u-odd')).toMatchObject({ status: 'unknown-type', proposed: { action: 'drop' }, needsDecision: true });
    expect(plan.relationships.find((r) => r.id === 'u-uses')).toMatchObject({ status: 'end-dropped', needsDecision: false });
    expect(plan.summary.unknown).toBe(1);

    const byDefault = applyMigration(model, plan, {}, OPTS);
    expect(Object.keys(byDefault.project.elements)).toEqual(['u-actor', 'u-process']);
    expect(Object.keys(byDefault.project.relationships)).toEqual(['u-assign']);
    expect(byDefault.project.views[0].nodes.map((n) => n.id)).toEqual(['u-n1', 'u-n3']);
    expect(byDefault.project.views[0].connections.map((c) => c.id)).toEqual(['u-c2']);
    expect(errors(byDefault)).toEqual([]);

    const decided = applyMigration(model, plan, { 'u-widget': { action: 'convert', to: 'equipment' }, 'u-odd': { action: 'convert', to: 'serving' } }, OPTS);
    expect(decided.project.elements['u-widget']).toMatchObject({ type: 'equipment', name: 'Tide Gauge Widget' });
    expect(decided.project.relationships['u-uses']).toMatchObject({ type: 'association' });
    expect(decided.project.relationships['u-odd']).toMatchObject({ type: 'serving' });
    expect(decided.decisionsApplied).toBe(2);
  });
});

describe('the full fixture', () => {
  const model = parseOk('ferry-cooperative.xml');
  const plan = planMigration(model);

  it('lists the decisions it needs: seven removed types and two relationships', () => {
    expect(plan.elements.filter((e) => e.needsDecision).map((e) => e.id)).toEqual(['bx-boarding', 'ct-season', 'rp-stub', 'ax-settle', 'tx-handshake', 'cs-eu', 'gp-ticketing']);
    expect(plan.relationships.filter((r) => r.needsDecision).map((r) => [r.id, r.status])).toEqual([
      ['r-arrival-boarding', 'invalid-after-migration'],
      ['r-stub-ticket', 'invalid-after-migration'],
    ]);
    expect(plan.summary).toEqual({ same: 41, merged: 18, moved: 1, removed: 7, unknown: 0, needsDecision: 9 });
    expect(plan.conventions.length).toBeGreaterThan(5);
    expect(plan.sourceEdition).toBe('archimate-3.x');
  });

  it('migrates with every decision defaulted and has no error diagnostics', () => {
    const out = applyMigration(model, plan, {}, OPTS);
    expect(errors(out)).toEqual([]);
    expect(ProjectSchema.safeParse(out.project).success).toBe(true);
    expect(out.project.relationships['r-arrival-boarding'].type).toBe('association');
    expect(out.project.relationships['r-stub-ticket'].type).toBe('association');
    expect(out.decisionsApplied).toBe(0);
  });

  it('accepting each proposal explicitly gives the same project', () => {
    const decisions: MigrationDecisions = {};
    for (const e of plan.elements.filter((x) => x.needsDecision)) decisions[e.id] = e.proposed;
    for (const r of plan.relationships.filter((x) => x.needsDecision)) decisions[r.id] = r.proposed;
    const explicit = applyMigration(model, plan, decisions, OPTS);
    const byDefault = applyMigration(model, plan, {}, OPTS);
    expect(explicit.decisionsApplied).toBe(9);
    expect({ ...explicit.project, origin: undefined }).toEqual({ ...byDefault.project, origin: undefined });
    expect(errors(explicit)).toEqual([]);
  });

  it('preserves identifiers from the file', () => {
    const p = applyMigration(model, plan, {}, OPTS).project;
    expect(Object.keys(p.elements)).toEqual(model.elements.map((e) => e.identifier));
    expect(Object.keys(p.relationships)).toEqual(model.relationships.map((r) => r.identifier));
    expect(p.views.map((v) => v.id)).toEqual(['view-quay', 'view-tech']);
    expect(p.views[1].connections.map((c) => c.id)).toEqual(['c-war-booking', 'c-backup-or', 'c-hosting-or', 'c-or-storage', 'c-storage-booking', 'c-wifi-quay', 'c-quay-scanner']);
    expect(p.relationships['r-quay-trigger']).toMatchObject({ source: 'gr-quay', target: 'r-arrival-sell', type: 'aggregation' });
  });

  it('is deterministic', () => {
    const a = applyMigration(model, planMigration(model), { 'rp-stub': { action: 'convert', to: 'artifact' } }, OPTS);
    const b = applyMigration(parseOk('ferry-cooperative.xml'), planMigration(parseOk('ferry-cooperative.xml')), { 'rp-stub': { action: 'convert', to: 'artifact' } }, OPTS);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(planMigration(model))).toBe(JSON.stringify(plan));
  });

  it('carries names (English preferred), documentation, properties and relationship attributes', () => {
    const p = applyMigration(model, plan, {}, { ...OPTS, source: { fileName: 'ferry-cooperative.xml', sha256: 'a'.repeat(64) } }).project;
    expect(p.name).toBe('Harbour Ferry Cooperative');
    expect(p.description).toBe('A small ferry cooperative moving from paper tickets to e-tickets.');
    expect(p.elements['ba-coop']).toMatchObject({
      name: 'Ferry Cooperative',
      documentation: 'Member-owned operator of three ferries.',
      properties: [{ key: 'Owner', value: 'Harbour board' }, { key: 'Since', value: '1987-05-01' }],
    });
    const r = p.relationships;
    expect([r['r-sell-ticket'].accessMode, r['r-boarding-ticket'].accessMode, r['r-sell-season'].accessMode, r['r-fleet-ticket'].accessMode, r['r-fleet-season'].accessMode]).toEqual(['write', 'read', 'readwrite', 'access', 'access']);
    expect(r['r-fuel-terminal']).toMatchObject({ type: 'association', directed: true, name: 'supplies' });
    expect(r['r-quay-scanner'].directed).toBeUndefined();
    expect([r['r-demand-queues'].influenceStrength, r['r-queues-punctual'].influenceStrength, r['r-time-punctual'].influenceStrength]).toEqual(['+', '--', '5']);
    expect(r['r-crossing-commuter']).toMatchObject({ documentation: 'Every weekday, about 600 commuters.', properties: [{ key: 'Capacity', value: '600' }], provenance: { origin: 'migration', createdAt: NOW } });
    expect(p.origin).toEqual({
      kind: 'exchange-xml',
      fileName: 'ferry-cooperative.xml',
      sha256: 'a'.repeat(64),
      sourceFormat: 'Open Group Model Exchange File Format 3.1',
      sourceEdition: 'archimate-3.x',
      importedAt: NOW,
      losses: expect.any(Number),
      decisions: 0,
    });
    expect(p.createdAt).toBe(NOW);
    expect(p.id).toBe('prj-test');
    expect(p.edition).toBe('archimate-4');
  });

  it('flattens nested nodes at their absolute coordinates and drops labels, containers and lines', () => {
    const p = applyMigration(model, plan, {}, OPTS).project;
    const quay = p.views[0];
    expect(quay.nodes.map((n) => n.id)).toEqual(['n-quay', 'n-coop', 'n-sell', 'n-arrival', 'n-and', 'n-crossing', 'n-season', 'n-stub', 'n-ticket', 'n-boarding']);
    expect(quay.nodes.find((n) => n.id === 'n-coop')).toMatchObject({ conceptId: 'ba-coop', x: 40, y: 60, w: 140, h: 60 });
    expect(quay.nodes.find((n) => n.id === 'n-season')).toMatchObject({ x: 620, y: 60 });
    expect(p.views[1].nodes.find((n) => n.id === 'n-backup')).toMatchObject({ x: 70, y: 100, w: 130, h: 30 });
    expect(quay.nodes.find((n) => n.id === 'n-and')).toMatchObject({ w: 15, h: 15 });
    // Line, relationship-on-relationship and mismatched connections are dropped.
    expect(quay.connections.map((c) => c.id)).not.toContain('c-note');
    expect(quay.connections.map((c) => c.id)).not.toContain('c-quay-trigger');
    expect(quay.connections.map((c) => c.id)).not.toContain('c-crossing-coop');
    expect(quay.connections.find((c) => c.id === 'c-and-boarding')!.bendpoints).toEqual([{ x: 560, y: 92 }, { x: 560, y: 410 }]);
    const viewPlan = plan.views[0];
    expect(viewPlan).toMatchObject({ nodesKept: 10, nodesDropped: 2, nestedFlattened: 7, connectionsDropped: 3 });
    expect(viewPlan.notes.join(' ')).toMatch(/absolute position/);
    expect(plan.views[1]).toMatchObject({ nodesKept: 11, nodesDropped: 0, nestedFlattened: 4, connectionsDropped: 0 });
  });

  it('lists the losses', () => {
    const out = applyMigration(model, plan, {}, OPTS);
    expect(out.losses.map((l) => l.code)).toEqual([
      'other-languages',
      'type-replaced',
      'relationship-retyped',
      'labels-dropped',
      'containers-dropped',
      'nesting-flattened',
      'lines-dropped',
      'connections-dropped',
      'styles-not-carried',
      'viewpoint-not-carried',
      'view-properties-not-carried',
      'organizations-not-carried',
      'model-properties-not-carried',
      'property-types-not-carried',
      'preserved-not-carried',
    ]);
    expect(out.losses.find((l) => l.code === 'relationship-retyped')!.ids).toEqual(['r-arrival-boarding', 'r-stub-ticket']);
    expect(out.project.origin!.losses).toBe(out.losses.length);
  });
});

describe('decisions', () => {
  const model = parseOk('ferry-cooperative.xml');
  const plan = planMigration(model);

  it('honours conversions and drops for removed types', () => {
    const out = applyMigration(model, plan, { 'rp-stub': { action: 'convert', to: 'artifact' }, 'gp-ticketing': { action: 'drop' }, 'bx-boarding': { action: 'convert', to: 'function', domainContext: 'business' } }, OPTS);
    expect(out.project.elements['rp-stub']).toMatchObject({ type: 'artifact', specialization: 'Representation' });
    expect(out.project.elements['gp-ticketing']).toBeUndefined();
    expect(out.project.elements['bx-boarding']).toMatchObject({ type: 'function', domainContext: 'business' });
    // Artifact realizes Business Object is allowed, so the relationship keeps its type.
    expect(out.project.relationships['r-stub-ticket'].type).toBe('realization');
    // The gap's associations are dropped with it.
    expect(out.project.relationships['r-gap-paper']).toBeUndefined();
    expect(out.decisionsApplied).toBe(3);
    expect(errors(out)).toEqual([]);
  });

  it('honours association, other type and drop for invalid relationships', () => {
    const it = plan.relationships.find((r) => r.id === 'r-arrival-boarding')!;
    expect(it.proposed).toEqual({ action: 'convert', to: 'association' });
    expect(it.alternatives).toContainEqual({ action: 'drop' });
    expect(it.alternatives).toContainEqual({ action: 'convert', to: 'triggering' });
    const triggering = applyMigration(model, plan, { 'r-arrival-boarding': { action: 'convert', to: 'triggering' } }, OPTS);
    expect(triggering.project.relationships['r-arrival-boarding'].type).toBe('triggering');
    expect(errors(triggering)).toEqual([]);
    const dropped = applyMigration(model, plan, { 'r-arrival-boarding': { action: 'drop' } }, OPTS);
    expect(dropped.project.relationships['r-arrival-boarding']).toBeUndefined();
    expect(dropped.project.views[0].connections.map((c) => c.id)).not.toContain('c-arrival-boarding');
    expect(errors(dropped)).toEqual([]);
    const kept = applyMigration(model, plan, { 'r-arrival-boarding': { action: 'keep' } }, OPTS);
    expect(kept.project.relationships['r-arrival-boarding'].type).toBe('flow');
    expect(errors(kept)).toEqual(['E-REL-001']);
  });

  it('drops dangling relationships and connections after an element is dropped, through relationship chains', () => {
    const out = applyMigration(model, plan, { 'bp-sell': { action: 'drop' } }, OPTS);
    const rels = out.project.relationships;
    for (const id of ['r-clerk-sell', 'r-sell-crossing', 'r-arrival-sell', 'r-sell-and', 'r-quay-sell']) expect(rels[id]).toBeUndefined();
    // r-quay-trigger targets r-arrival-sell, which was dropped with bp-sell.
    expect(rels['r-quay-trigger']).toBeUndefined();
    expect(out.project.views[0].nodes.map((n) => n.id)).not.toContain('n-sell');
    expect(out.project.views[0].connections.map((c) => c.id)).not.toContain('c-sell-crossing');
    expect(errors(out)).toEqual([]);
    const replan = planMigration(model);
    expect(replan.relationships.find((r) => r.id === 'r-sell-and')!.status).toBe('kept');
  });

  it('reports invalid, unused and inapplicable decisions without failing', () => {
    const out = applyMigration(
      model,
      plan,
      {
        'ct-season': { action: 'convert', to: 'contract' },
        'r-sell-ticket': { action: 'convert', to: 'uses' } as never,
        'no-such-id': { action: 'drop' },
        'gp-ticketing': { action: 'drop' },
        'r-gap-paper': { action: 'keep' },
      },
      OPTS,
    );
    const codes = out.losses.map((l) => l.code);
    expect(codes).toContain('invalid-decision');
    expect(codes).toContain('decision-unused');
    expect(codes).toContain('decision-not-applied');
    expect(out.project.elements['ct-season'].type).toBe('business-object');
    expect(out.project.relationships['r-sell-ticket'].type).toBe('access');
    expect(out.decisionsApplied).toBe(1);
  });
});

describe('identifiers, text and edge cases', () => {
  it('replaces duplicated, missing and unsafe identifiers deterministically', () => {
    const model = staging(
      [el('__proto__', 'BusinessActor', 'Unsafe'), el('a', 'BusinessRole', 'Role'), el('', 'BusinessActor', 'No id')],
      [rel('r', 'Assignment', '__proto__', 'a')],
      [
        {
          identifier: 'a',
          type: 'Diagram',
          names: [{ value: 'View' }],
          documentation: [],
          properties: [],
          nodes: [
            { identifier: 'r', type: 'Element', elementRef: '__proto__', x: 0, y: 0, w: 100, h: 50, labels: [], nodes: [] },
            { identifier: 'n2', type: 'Element', elementRef: 'a', x: 200, y: 0, w: 100, h: 50, labels: [], nodes: [] },
          ],
          connections: [{ identifier: 'c', type: 'Relationship', relationshipRef: 'r', source: 'r', target: 'n2', bendpoints: [] }],
        },
      ],
    );
    const out = applyMigration(model, planMigration(model), {}, OPTS);
    const p = out.project;
    expect(Object.keys(p.elements)).toEqual(['imported-element~2', 'a', 'imported-element~3']);
    expect(Object.getPrototypeOf(p.elements)).toBe(Object.prototype);
    expect(p.relationships.r).toMatchObject({ source: 'imported-element~2', target: 'a' });
    expect(p.views[0].id).toBe('a~2');
    expect(p.views[0].nodes.map((n) => n.id)).toEqual(['r~2', 'n2']);
    expect(p.views[0].connections[0]).toMatchObject({ relationshipId: 'r', sourceNodeId: 'r~2', targetNodeId: 'n2' });
    expect(out.losses.find((l) => l.code === 'id-replaced')!.ids).toEqual(['imported-element~2', 'imported-element~3', 'a~2', 'r~2']);
    expect(errors(out)).toEqual([]);
  });

  it('migrates only the first of duplicated identifiers', () => {
    const model = parse(fixture('invalid-duplicate-ids.xml')).model!;
    const out = applyMigration(model, planMigration(model), {}, OPTS);
    expect(out.project.elements['dup-1']).toMatchObject({ type: 'business-actor', name: 'First Pilot' });
    expect(Object.keys(out.project.elements)).toEqual(['dup-1', 'dup-2']);
    expect(out.project.views[0].nodes[0].id).toBe('dup-2~2');
    expect(out.losses.map((l) => l.code)).toEqual(expect.arrayContaining(['duplicate-dropped', 'id-replaced']));
    expect(errors(out)).toEqual([]);
  });

  it('dangling references in the file are dropped, with losses', () => {
    const model = parse(fixture('invalid-dangling-refs.xml')).model!;
    const plan = planMigration(model);
    expect(plan.relationships.find((r) => r.id === 'd-broken')).toMatchObject({ status: 'end-dropped' });
    expect(plan.relationships.find((r) => r.id === 'd-broken')!.reason).toContain('not in the file');
    const out = applyMigration(model, plan, {}, OPTS);
    expect(Object.keys(out.project.relationships)).toEqual(['d-assign']);
    expect(out.project.views[0].nodes.map((n) => n.id)).toEqual(['d-n1', 'd-n3']);
    expect(out.project.views[0].connections).toEqual([]);
    expect(out.project.elements['d-actor'].properties).toEqual([{ key: 'pd-missing', value: 'orphan value' }]);
    expect(errors(out)).toEqual([]);
  });

  it('prefers English text, truncates over-long names and keeps Unicode', () => {
    const model = parseOk('unicode-long-names.xml');
    const out = applyMigration(model, planMigration(model), {}, OPTS);
    const p = out.project;
    expect(p.name).toBe('Multilingual test model');
    expect(p.elements['el-long'].name).toHaveLength(500);
    expect(p.elements['el-long'].name.endsWith('…')).toBe(true);
    expect(p.elements['el-emoji'].name).toBe('予約システム 🚢✨');
    expect(p.elements['el-combining'].name).toContain('𝔘𝔫𝔦𝔠𝔬𝔡𝔢');
    expect(p.elements['el-escape'].properties).toEqual([{ key: 'Note', value: `Quotes " and apostrophes ' and <tags>` }]);
    expect(p.elements['el-empty-name']).toMatchObject({ type: 'grouping', name: '' });
    expect(p.description).toContain('Carriage return here:\rdone.');
    expect(out.losses.map((l) => l.code)).toEqual(expect.arrayContaining(['text-truncated', 'other-languages', 'node-labels-not-carried', 'viewpoint-not-carried']));
    expect(errors(out)).toEqual([]);
  });

  it('creates one empty view when the file has none, and respects opts.name', () => {
    const model = staging([el('a', 'BusinessActor')]);
    const out = applyMigration(model, planMigration(model), {}, { ...OPTS, name: '  Renamed  ' });
    expect(out.project.name).toBe('Renamed');
    expect(out.project.views).toEqual([{ id: 'view-main', name: 'Main view', kind: 'manual', documentation: '', nodes: [], connections: [] }]);
    expect(out.project.workspace.lastViewId).toBe('view-main');
    expect(out.project.origin).toMatchObject({ fileName: '', sha256: '' });
  });

  it('handles a large model in reasonable time', () => {
    const n = 3000;
    const elements = Array.from({ length: n }, (_, i) => el(`e${i}`, i % 2 ? 'BusinessProcess' : 'BusinessRole'));
    const relationships = Array.from({ length: n - 1 }, (_, i) => rel(`r${i}`, i % 2 ? 'Triggering' : 'Assignment', `e${i}`, `e${i + 1}`));
    const model = staging(elements, relationships);
    const t0 = performance.now();
    const out = applyMigration(model, planMigration(model), {}, OPTS);
    expect(Object.keys(out.project.relationships)).toHaveLength(n - 1);
    expect(performance.now() - t0).toBeLessThan(10_000);
  });
});
