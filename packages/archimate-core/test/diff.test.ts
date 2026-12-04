import { describe, expect, it } from 'vitest';
import {
  addConnectionToView,
  addElement,
  addNodeToView,
  addRelationship,
  addView,
  createProject,
  deleteFromModel,
  diffProjects,
  moveNodes,
  setBendpoints,
  updateElement,
  updateNode,
  updateRelationship,
  updateView,
  type Project,
} from '../src/index.ts';

const NOW = '2026-12-04T00:00:00.000Z';

function base(): { p: Project; viewId: string } {
  let p = createProject({ name: 'Diff', id: 'prj-d', now: NOW });
  const viewId = p.views[0].id;
  p = addElement(p, { id: 'a', type: 'business-actor', name: 'Clerk' }).project;
  p = addElement(p, { id: 'b', type: 'process', name: 'Handle claim', domainContext: 'business' }).project;
  p = addRelationship(p, { id: 'r1', type: 'assignment', source: 'a', target: 'b', provenance: { origin: 'user', createdAt: NOW } }).project;
  p = addNodeToView(p, viewId, { id: 'n1', conceptId: 'a', x: 0, y: 0 }).project;
  p = addNodeToView(p, viewId, { id: 'n2', conceptId: 'b', x: 200, y: 0 }).project;
  p = addConnectionToView(p, viewId, { id: 'c1', relationshipId: 'r1', sourceNodeId: 'n1', targetNodeId: 'n2' }).project;
  return { p, viewId };
}

describe('diffProjects', () => {
  it('reports identical snapshots as identical, ignoring provenance and revision counters', () => {
    const { p } = base();
    const q: Project = {
      ...p,
      revision: p.revision + 3,
      relationships: { r1: { ...p.relationships.r1, provenance: { origin: 'user', createdAt: '2027-01-01T00:00:00.000Z' } } },
    };
    const d = diffProjects(p, q);
    expect(d.identical).toBe(true);
    expect(d.counts).toEqual({ added: 0, removed: 0, changed: 0, views: 0, scenarios: 0 });
    expect(d.fromRevision).toBe(p.revision);
    expect(d.toRevision).toBe(p.revision + 3);
  });

  it('lists added, removed and changed concepts with field-level before/after', () => {
    const { p } = base();
    let q = addElement(p, { id: 'c', type: 'business-object', name: 'Claim' }).project;
    q = addRelationship(q, { id: 'r2', type: 'access', source: 'b', target: 'c', accessMode: 'read' }).project;
    q = updateElement(q, 'a', { name: 'Claims clerk', documentation: 'Front office' });
    q = updateRelationship(q, 'r1', { name: 'performs' });
    const d = diffProjects(p, q);
    expect(d.identical).toBe(false);
    expect(d.counts).toMatchObject({ added: 2, removed: 0, changed: 2 });
    const a = d.concepts.find((c) => c.id === 'a')!;
    expect(a).toMatchObject({ kind: 'element', change: 'changed', type: 'business-actor', label: 'Claims clerk' });
    expect(a.fields).toEqual([
      { field: 'name', before: 'Clerk', after: 'Claims clerk' },
      { field: 'documentation', before: '', after: 'Front office' },
    ]);
    const r2 = d.concepts.find((c) => c.id === 'r2')!;
    expect(r2).toMatchObject({ kind: 'relationship', change: 'added', type: 'access', label: 'Handle claim → Claim' });
    expect(d.concepts.find((c) => c.id === 'r1')!.fields).toEqual([{ field: 'name', before: '', after: 'performs' }]);
  });

  it('labels removed concepts from the older snapshot, so names survive deletion', () => {
    const { p } = base();
    const q = deleteFromModel(p, ['a']);
    const d = diffProjects(p, q);
    expect(d.concepts.map((c) => [c.id, c.change, c.label])).toEqual([
      ['a', 'removed', 'Clerk'],
      ['r1', 'removed', 'Clerk → Handle claim'],
    ]);
    // Deleting from the model also removes the occurrence and its connection.
    expect(d.views[0]).toMatchObject({ change: 'changed', nodesRemoved: 1, connectionsRemoved: 1 });
  });

  it('detects type, specialization and domain-context changes', () => {
    const { p } = base();
    const q = updateElement(p, 'b', { type: 'function', domainContext: 'application', specialization: 'Batch' });
    const fields = diffProjects(p, q).concepts[0].fields.map((f) => f.field);
    expect(fields).toEqual(['type', 'domainContext', 'specialization']);
  });

  it('summarises view changes: moves, restyles, reroutes, added views and field changes', () => {
    const { p, viewId } = base();
    let q = moveNodes(p, viewId, { n1: { x: 16, y: 32 } });
    q = updateNode(q, viewId, 'n2', { variant: 'icon' });
    q = setBendpoints(q, viewId, 'c1', [{ x: 100, y: 80 }]);
    q = updateView(q, viewId, { documentation: 'As-is' });
    q = addView(q, { id: 'v2', name: 'Second' }).project;
    const d = diffProjects(p, q);
    expect(d.concepts).toEqual([]);
    expect(d.counts.views).toBe(2);
    expect(d.views.find((v) => v.id === viewId)).toMatchObject({
      change: 'changed',
      nodesMoved: 1,
      nodesRestyled: 1,
      connectionsRerouted: 1,
      fields: [{ field: 'documentation', before: '', after: 'As-is' }],
    });
    expect(d.views.find((v) => v.id === 'v2')).toMatchObject({ change: 'added', nodesAdded: 0 });
  });

  it('compares scenarios without their creation time and reports project-level fields', () => {
    const { p } = base();
    const s = { id: 's1', name: 'Outage', type: 'impact-propagation' as const, createdAt: NOW, parameters: { starts: ['a'] } };
    const withScenario: Project = { ...p, scenarios: [s] };
    const later: Project = { ...withScenario, name: 'Diff v2', scenarios: [{ ...s, createdAt: '2027-01-01T00:00:00.000Z' }] };
    const d = diffProjects(withScenario, later);
    expect(d.scenarios).toEqual([]);
    expect(d.project).toEqual([{ field: 'name', before: 'Diff', after: 'Diff v2' }]);
    const changed: Project = { ...withScenario, scenarios: [{ ...s, parameters: { starts: ['b'] } }] };
    expect(diffProjects(withScenario, changed).scenarios).toEqual([{ id: 's1', name: 'Outage', change: 'changed' }]);
    expect(diffProjects(p, withScenario).scenarios).toEqual([{ id: 's1', name: 'Outage', change: 'added' }]);
  });

  it('orders results deterministically by id regardless of insertion order', () => {
    const { p } = base();
    let q1 = addElement(p, { id: 'z', type: 'node', name: 'Z' }).project;
    q1 = addElement(q1, { id: 'm', type: 'node', name: 'M' }).project;
    let q2 = addElement(p, { id: 'm', type: 'node', name: 'M' }).project;
    q2 = addElement(q2, { id: 'z', type: 'node', name: 'Z' }).project;
    expect(diffProjects(p, q1)).toEqual(diffProjects(p, q2));
    expect(diffProjects(p, q1).concepts.map((c) => c.id)).toEqual(['m', 'z']);
  });
});
