import { describe, expect, it } from 'vitest';
import { getEdition, parseProject } from '@enterarch/archimate-core';
import { validateProject } from '@enterarch/archimate-rules';
import { OFFICIAL_VIEWPOINTS_NOTE, VIEW_CATALOGUE, catalogueEntry, instantiate, materializeView, routeViewConnections } from '../src/index.ts';
import { library } from './fixture.ts';

const EXPECTED_IDS = [
  'domain-overview',
  'network-graph',
  'capability-map',
  'motivation',
  'application-landscape',
  'technology-landscape',
  'service-providers-consumers',
  'organization',
  'information',
  'migration',
  'dependency-tree',
  'impact-tree',
  'architecture-state',
];

describe('view catalogue', () => {
  it('has the fixed ids, EnterArch source, provisional status, purpose and note', () => {
    expect(VIEW_CATALOGUE.map((e) => e.id)).toEqual(EXPECTED_IDS);
    for (const e of VIEW_CATALOGUE) {
      expect(e.source).toBe('enterarch-generated');
      expect(e.status).toBe('provisional');
      expect(e.purpose.length).toBeGreaterThan(20);
      expect(e.note?.length ?? 0).toBeGreaterThan(20);
    }
    expect(OFFICIAL_VIEWPOINTS_NOTE).toMatch(/licensed/);
    expect(catalogueEntry('motivation')?.family).toBe('intent');
    expect(catalogueEntry('nope')).toBeUndefined();
  });

  it('uses only element types of the ArchiMate 4 inventory', () => {
    const known = new Set(getEdition('archimate-4').elementTypes.map((t) => t.id));
    const used = VIEW_CATALOGUE.flatMap((e) => [...(e.query.elementTypes ?? []), ...(e.query.expand ?? []).flatMap((x) => x.elementTypes ?? [])]);
    expect(used.length).toBeGreaterThan(10);
    for (const t of used) expect(known.has(t), t).toBe(true);
  });

  it('instantiate fills focus (and tree roots) or state, and never mutates the catalogue', () => {
    const before = JSON.stringify(VIEW_CATALOGUE);
    const dep = instantiate(catalogueEntry('dependency-tree')!, { focusIds: ['app-ils', 'app-ils', 'fn-loans'] });
    expect(dep.query.focus).toEqual({ elementIds: ['app-ils', 'fn-loans'], direction: 'upstream', depth: 3, policyId: 'enterarch-structural-v1' });
    expect(dep.layout).toEqual({ kind: 'tree', rootIds: ['app-ils', 'fn-loans'] });
    const state = instantiate(catalogueEntry('architecture-state')!, { stateId: 'plat-base' });
    expect(state.query.architectureState).toBe('plat-base');
    const plain = instantiate(catalogueEntry('domain-overview')!, { focusIds: ['x'], stateId: 'y' });
    expect(plain).toEqual({ query: {}, layout: { kind: 'domain-bands' } });
    dep.query.focus!.elementIds.push('mutated');
    expect(JSON.stringify(VIEW_CATALOGUE)).toBe(before);
  });

  it('instantiate throws a clear error when a required input is missing', () => {
    expect(() => instantiate(catalogueEntry('impact-tree')!)).toThrow(/Impact tree.*needs at least one focus element/);
    expect(() => instantiate(catalogueEntry('impact-tree')!, { focusIds: [' '] })).toThrow(Error);
    expect(() => instantiate(catalogueEntry('architecture-state')!, { stateId: '' })).toThrow(/needs a plateau/);
  });
});

describe('materializeView', () => {
  const p = library();

  it('every catalogue entry materializes into a view with no validation errors', () => {
    for (const entry of VIEW_CATALOGUE) {
      const def = instantiate(entry, { focusIds: ['app-ils'], stateId: 'plat-target' });
      const { view, query, layout } = materializeView(p, { name: entry.name, catalogueId: entry.id, ...def }, `gv-${entry.id}`);
      expect(view.nodes.length, entry.id).toBeGreaterThan(1);
      expect(view.viewpoint).toBe(entry.id);
      expect(view.nodes.map((n) => n.conceptId)).toEqual(query.elementIds.filter((id) => layout.boxes[id]));
      const project = { ...p, views: [...p.views, view] };
      expect(validateProject(project).filter((d) => d.severity === 'error'), entry.id).toEqual([]);
      expect(parseProject(JSON.parse(JSON.stringify(project))).ok).toBe(true);
    }
  });

  it('uses stable occurrence and connection ids and is deterministic', () => {
    const def = { name: 'Services', ...instantiate(catalogueEntry('service-providers-consumers')!) };
    const a = materializeView(p, def, 'gv');
    expect(a.view.nodes.every((n) => n.id === `gv~${n.conceptId}`)).toBe(true);
    expect(a.view.connections.every((c) => c.id === `gv~${c.relationshipId}`)).toBe(true);
    // Connections that would run through an element come with bends around it; none is left blocked.
    expect(routeViewConnections(p, a.view, 'blocked')).toEqual({});
    const r = p.relationships['r-serve-api-lend'];
    expect(a.view.connections.find((c) => c.relationshipId === r.id)).toMatchObject({ sourceNodeId: `gv~${r.source}`, targetNodeId: `gv~${r.target}` });
    expect(JSON.stringify(materializeView(library(99), def, 'gv'))).toBe(JSON.stringify(a));
  });
});
