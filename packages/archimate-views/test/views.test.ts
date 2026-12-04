import { describe, expect, it } from 'vitest';
import { addConnectionToView, addElement, addNodeToView, addRelationship, createProject, getEdition, type Project } from '@enterarch/archimate-core';
import { applyViewFilter, domainAspectMatrix, domainBandLayout, relationshipMatrix, typeCoverage } from '../src/index.ts';

function sample(): { p: Project; viewId: string } {
  let p = createProject({ name: 'V', id: 'prj', now: '2026-12-04T00:00:00.000Z' });
  const viewId = p.views[0].id;
  p = addElement(p, { id: 'actor', type: 'business-actor', name: 'Clerk' }).project;
  p = addElement(p, { id: 'proc', type: 'process', name: 'Handle claim', domainContext: 'business' }).project;
  p = addElement(p, { id: 'svc', type: 'service', name: 'Claims API', domainContext: 'application' }).project;
  p = addElement(p, { id: 'comp', type: 'application-component', name: 'Claims system' }).project;
  p = addRelationship(p, { id: 'r1', type: 'assignment', source: 'actor', target: 'proc' }).project;
  p = addRelationship(p, { id: 'r2', type: 'serving', source: 'svc', target: 'proc' }).project;
  p = addRelationship(p, { id: 'r3', type: 'realization', source: 'comp', target: 'svc' }).project;
  for (const [i, id] of ['actor', 'proc', 'svc', 'comp'].entries()) p = addNodeToView(p, viewId, { id: `n-${id}`, conceptId: id, x: i * 200, y: 0 }).project;
  p = addConnectionToView(p, viewId, { id: 'c1', relationshipId: 'r1', sourceNodeId: 'n-actor', targetNodeId: 'n-proc' }).project;
  p = addConnectionToView(p, viewId, { id: 'c2', relationshipId: 'r2', sourceNodeId: 'n-svc', targetNodeId: 'n-proc' }).project;
  p = addConnectionToView(p, viewId, { id: 'c3', relationshipId: 'r3', sourceNodeId: 'n-comp', targetNodeId: 'n-svc' }).project;
  return { p, viewId };
}

describe('domain × aspect projection', () => {
  it('places each element in exactly one cell, using declared context for Common Domain instances', () => {
    const { p } = sample();
    const m = domainAspectMatrix(p, { useDomainContext: true });
    const placed = m.cells.flatMap((c) => c.elementIds);
    expect(placed.sort()).toEqual(['actor', 'comp', 'proc', 'svc']);
    const cellOf = (id: string) => m.cells.find((c) => c.elementIds.includes(id))!;
    expect(cellOf('proc').domain).toBe('business');
    expect(cellOf('svc').domain).toBe('application');
    expect(cellOf('proc').contextualIds).toContain('proc');
    expect(m.distinctElements).toBe(4);
  });
  it('without context, Common Domain instances stay in the Common row', () => {
    const { p } = sample();
    const m = domainAspectMatrix(p, { useDomainContext: false });
    expect(m.cells.find((c) => c.elementIds.includes('proc'))!.domain).toBe('common');
  });
});

describe('coverage, relationship matrix and filters', () => {
  it('reports type coverage against the edition inventory', () => {
    const { p } = sample();
    const c = typeCoverage(p);
    expect(c.totalTypes).toBe(getEdition('archimate-4').elementTypes.length);
    expect(c.usedTypes).toBe(4);
  });
  it('builds a directed adjacency matrix', () => {
    const { p } = sample();
    const m = relationshipMatrix(p, ['actor', 'proc', 'svc', 'comp']);
    expect(m.cells.get('actor|proc')?.map((r) => r.id)).toEqual(['r1']);
    expect(m.cells.get('proc|actor')).toBeUndefined();
    expect(relationshipMatrix(p, ['actor', 'proc', 'svc', 'comp'], ['serving']).cells.size).toBe(1);
  });
  it('explains why each connection is hidden', () => {
    const { p, viewId } = sample();
    const view = p.views.find((v) => v.id === viewId)!;
    const r = applyViewFilter(p, view, { domains: ['business'], relationshipTypes: ['assignment', 'serving'] });
    expect([...r.visibleNodeIds].sort()).toEqual(['n-actor', 'n-proc']);
    expect(r.visibleConnectionIds.has('c1')).toBe(true);
    expect(r.hiddenConnections).toEqual(
      expect.arrayContaining([
        { id: 'c2', reason: 'endpoint-hidden' },
        { id: 'c3', reason: 'relationship-type' },
      ]),
    );
  });
});

describe('domain band layout', () => {
  it('is deterministic and keeps locked nodes in place', () => {
    const { p, viewId } = sample();
    const view = p.views.find((v) => v.id === viewId)!;
    const a = domainBandLayout(p, view);
    expect(domainBandLayout(p, view)).toEqual(a);
    expect(a['n-actor'].y).toBe(a['n-proc'].y);
    expect(a['n-comp'].y).toBeGreaterThan(a['n-actor'].y);
    const locked = { ...view, nodes: view.nodes.map((n) => (n.id === 'n-actor' ? { ...n, locked: true } : n)) };
    expect(domainBandLayout(p, locked)['n-actor']).toBeUndefined();
  });
});
