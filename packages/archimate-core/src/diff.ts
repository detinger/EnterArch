import type { Element, Project, Relationship, View } from './model.ts';

/**
 * Revision comparison (PLAN.md 2.7, 2.13): what changed between two snapshots of a project,
 * concept by concept and field by field, so results from different revisions can be compared
 * with the model differences in view. Provenance timestamps are ignored. Deterministic order.
 */

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

export interface ConceptChange {
  id: string;
  kind: 'element' | 'relationship';
  change: 'added' | 'removed' | 'changed';
  /** Type id in the newer snapshot (older one when removed). */
  type: string;
  /** Element name, or "source → target" names for relationships, from the newer snapshot when present. */
  label: string;
  fields: FieldChange[];
}

export interface ViewChange {
  id: string;
  name: string;
  change: 'added' | 'removed' | 'changed';
  nodesAdded: number;
  nodesRemoved: number;
  /** Occurrences whose position or size changed. */
  nodesMoved: number;
  /** Occurrences whose representation variant or lock changed. */
  nodesRestyled: number;
  connectionsAdded: number;
  connectionsRemoved: number;
  /** Connections whose bendpoints changed. */
  connectionsRerouted: number;
  fields: FieldChange[];
}

export interface ProjectDiff {
  fromRevision: number;
  toRevision: number;
  /** Project-level fields: name, description, edition, rules/notation/inventory revisions. */
  project: FieldChange[];
  concepts: ConceptChange[];
  views: ViewChange[];
  scenarios: { id: string; name: string; change: 'added' | 'removed' | 'changed' }[];
  counts: { added: number; removed: number; changed: number; views: number; scenarios: number };
  /** True when nothing semantic, visual or scenario-related differs. */
  identical: boolean;
}

const ELEMENT_FIELDS: (keyof Element)[] = ['type', 'name', 'documentation', 'properties', 'domainContext', 'junctionType', 'specialization'];
const RELATIONSHIP_FIELDS: (keyof Relationship)[] = ['type', 'source', 'target', 'name', 'documentation', 'properties', 'accessMode', 'influenceStrength', 'directed', 'sourceMultiplicity', 'targetMultiplicity'];
const PROJECT_FIELDS = ['name', 'description', 'edition', 'rulesRevision', 'notationRevision', 'inventoryRevision'] as const;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function fieldChanges<T extends object>(before: T, after: T, fields: (keyof T)[]): FieldChange[] {
  return fields.filter((f) => !same(before[f], after[f])).map((f) => ({ field: String(f), before: before[f], after: after[f] }));
}

function elementLabel(p: Project, id: string): string {
  const e = p.elements[id];
  return e ? e.name || `(unnamed ${e.type})` : id;
}

function relationshipLabel(p: Project, r: Relationship): string {
  return `${elementLabel(p, r.source)} → ${elementLabel(p, r.target)}`;
}

function viewChange(a: View | undefined, b: View | undefined): ViewChange | null {
  const v = (b ?? a)!;
  if (!a || !b) {
    const nodes = v.nodes.length;
    const cons = v.connections.length;
    return {
      id: v.id,
      name: v.name,
      change: a ? 'removed' : 'added',
      nodesAdded: a ? 0 : nodes,
      nodesRemoved: a ? nodes : 0,
      nodesMoved: 0,
      nodesRestyled: 0,
      connectionsAdded: a ? 0 : cons,
      connectionsRemoved: a ? cons : 0,
      connectionsRerouted: 0,
      fields: [],
    };
  }
  const aNodes = new Map(a.nodes.map((n) => [n.id, n]));
  const bNodes = new Map(b.nodes.map((n) => [n.id, n]));
  const aCons = new Set(a.connections.map((c) => c.id));
  const bCons = new Set(b.connections.map((c) => c.id));
  const nodesAdded = b.nodes.filter((n) => !aNodes.has(n.id)).length;
  const nodesRemoved = a.nodes.filter((n) => !bNodes.has(n.id)).length;
  const nodesMoved = b.nodes.filter((n) => {
    const o = aNodes.get(n.id);
    return o && (o.x !== n.x || o.y !== n.y || o.w !== n.w || o.h !== n.h);
  }).length;
  const nodesRestyled = b.nodes.filter((n) => {
    const o = aNodes.get(n.id);
    return o && (o.variant !== n.variant || o.locked !== n.locked);
  }).length;
  const aConMap = new Map(a.connections.map((c) => [c.id, c]));
  const connectionsAdded = b.connections.filter((c) => !aCons.has(c.id)).length;
  const connectionsRemoved = a.connections.filter((c) => !bCons.has(c.id)).length;
  const connectionsRerouted = b.connections.filter((c) => {
    const o = aConMap.get(c.id);
    return o && !same(o.bendpoints, c.bendpoints);
  }).length;
  const fields = fieldChanges(a, b, ['name', 'viewpoint', 'documentation'] as (keyof View)[]);
  if (!nodesAdded && !nodesRemoved && !nodesMoved && !nodesRestyled && !connectionsAdded && !connectionsRemoved && !connectionsRerouted && !fields.length) return null;
  return { id: b.id, name: b.name, change: 'changed', nodesAdded, nodesRemoved, nodesMoved, nodesRestyled, connectionsAdded, connectionsRemoved, connectionsRerouted, fields };
}

export function diffProjects(from: Project, to: Project): ProjectDiff {
  const concepts: ConceptChange[] = [];
  const elementIds = [...new Set([...Object.keys(from.elements), ...Object.keys(to.elements)])].sort(cmp);
  for (const id of elementIds) {
    const a = Object.hasOwn(from.elements, id) ? from.elements[id] : undefined;
    const b = Object.hasOwn(to.elements, id) ? to.elements[id] : undefined;
    if (a && b) {
      const fields = fieldChanges(a, b, ELEMENT_FIELDS);
      if (fields.length) concepts.push({ id, kind: 'element', change: 'changed', type: b.type, label: elementLabel(to, id), fields });
    } else if (b) concepts.push({ id, kind: 'element', change: 'added', type: b.type, label: elementLabel(to, id), fields: [] });
    else if (a) concepts.push({ id, kind: 'element', change: 'removed', type: a.type, label: elementLabel(from, id), fields: [] });
  }
  const relIds = [...new Set([...Object.keys(from.relationships), ...Object.keys(to.relationships)])].sort(cmp);
  for (const id of relIds) {
    const a = Object.hasOwn(from.relationships, id) ? from.relationships[id] : undefined;
    const b = Object.hasOwn(to.relationships, id) ? to.relationships[id] : undefined;
    if (a && b) {
      const fields = fieldChanges(a, b, RELATIONSHIP_FIELDS);
      if (fields.length) concepts.push({ id, kind: 'relationship', change: 'changed', type: b.type, label: relationshipLabel(to, b), fields });
    } else if (b) concepts.push({ id, kind: 'relationship', change: 'added', type: b.type, label: relationshipLabel(to, b), fields: [] });
    else if (a) concepts.push({ id, kind: 'relationship', change: 'removed', type: a.type, label: relationshipLabel(from, a), fields: [] });
  }

  const views: ViewChange[] = [];
  const viewIds = [...new Set([...from.views.map((v) => v.id), ...to.views.map((v) => v.id)])].sort(cmp);
  for (const id of viewIds) {
    const c = viewChange(
      from.views.find((v) => v.id === id),
      to.views.find((v) => v.id === id),
    );
    if (c) views.push(c);
  }

  const scenarios: ProjectDiff['scenarios'] = [];
  const scenarioIds = [...new Set([...from.scenarios.map((s) => s.id), ...to.scenarios.map((s) => s.id)])].sort(cmp);
  for (const id of scenarioIds) {
    const a = from.scenarios.find((s) => s.id === id);
    const b = to.scenarios.find((s) => s.id === id);
    if (a && b) {
      if (!same({ ...a, createdAt: '' }, { ...b, createdAt: '' })) scenarios.push({ id, name: b.name, change: 'changed' });
    } else scenarios.push({ id, name: (b ?? a)!.name, change: b ? 'added' : 'removed' });
  }

  const project = PROJECT_FIELDS.filter((f) => !same(from[f], to[f])).map((f) => ({ field: f, before: from[f], after: to[f] }));
  const counts = {
    added: concepts.filter((c) => c.change === 'added').length,
    removed: concepts.filter((c) => c.change === 'removed').length,
    changed: concepts.filter((c) => c.change === 'changed').length,
    views: views.length,
    scenarios: scenarios.length,
  };
  return {
    fromRevision: from.revision,
    toRevision: to.revision,
    project,
    concepts,
    views,
    scenarios,
    counts,
    identical: !project.length && !concepts.length && !views.length && !scenarios.length,
  };
}
