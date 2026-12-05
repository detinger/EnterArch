import { ARCHIMATE_4 } from './editions/archimate4.ts';
import { JUNCTION_TYPE } from './editions/index.ts';
import {
  PROJECT_SCHEMA_VERSION,
  type Element,
  type Point,
  type Project,
  type Relationship,
  type View,
  type ViewConnection,
  type ViewNode,
} from './model.ts';

/**
 * Pure model and view operations. Each returns a new Project and never mutates input,
 * so a transaction is a pure function and history can keep structural snapshots.
 */

export const RULES_REVISION = 'rules-4.0.0-provisional.1';
export const NOTATION_REVISION = 'notation-4.0.0-unresolved.1';

export const DEFAULT_NODE_SIZE = { w: 120, h: 55 } as const;
export const JUNCTION_NODE_SIZE = { w: 15, h: 15 } as const;

export function createId(prefix: string): string {
  const raw =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${raw.replace(/-/g, '').slice(0, 16)}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function createProject(init: { name: string; description?: string; id?: string; now?: string }): Project {
  const now = init.now ?? nowIso();
  const viewId = createId('view');
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: init.id ?? createId('prj'),
    name: init.name,
    description: init.description ?? '',
    edition: 'archimate-4',
    rulesRevision: RULES_REVISION,
    notationRevision: NOTATION_REVISION,
    inventoryRevision: ARCHIMATE_4.revision,
    createdAt: now,
    updatedAt: now,
    revision: 0,
    elements: {},
    relationships: {},
    views: [{ id: viewId, name: 'Main view', kind: 'manual', documentation: '', nodes: [], connections: [] }],
    generatedViews: [],
    scenarios: [],
    workspace: { lastViewId: viewId, guidanceMode: 'guided' },
  };
}

// ── Elements ──────────────────────────────────────────────────────────────

export function addElement(
  project: Project,
  init: Partial<Element> & { type: string; name?: string },
): { project: Project; element: Element } {
  const element: Element = {
    id: init.id ?? createId('el'),
    type: init.type,
    name: init.name ?? '',
    documentation: init.documentation ?? '',
    properties: init.properties ?? [],
    ...(init.domainContext ? { domainContext: init.domainContext } : {}),
    ...(init.type === JUNCTION_TYPE ? { junctionType: init.junctionType ?? 'and' } : {}),
    ...(init.specialization ? { specialization: init.specialization } : {}),
  };
  if (project.elements[element.id] || project.relationships[element.id]) {
    throw new Error(`Concept id ${element.id} already exists.`);
  }
  return { project: { ...project, elements: { ...project.elements, [element.id]: element } }, element };
}

export function updateElement(project: Project, id: string, patch: Partial<Omit<Element, 'id'>>): Project {
  const current = project.elements[id];
  if (!current) throw new Error(`Element ${id} not found.`);
  const next: Element = { ...current, ...patch };
  for (const key of Object.keys(next) as (keyof Element)[]) {
    if (next[key] === undefined) delete next[key];
  }
  return { ...project, elements: { ...project.elements, [id]: next } };
}

// ── Relationships ─────────────────────────────────────────────────────────

export function addRelationship(
  project: Project,
  init: Partial<Relationship> & Pick<Relationship, 'type' | 'source' | 'target'>,
): { project: Project; relationship: Relationship } {
  if (!conceptExists(project, init.source)) throw new Error(`Source ${init.source} not found.`);
  if (!conceptExists(project, init.target)) throw new Error(`Target ${init.target} not found.`);
  const relationship: Relationship = {
    id: init.id ?? createId('rel'),
    type: init.type,
    source: init.source,
    target: init.target,
    name: init.name ?? '',
    documentation: init.documentation ?? '',
    properties: init.properties ?? [],
    provenance: init.provenance ?? { origin: 'user', createdAt: nowIso() },
    ...(init.type === 'access' ? { accessMode: init.accessMode ?? 'write' } : {}),
    ...(init.influenceStrength ? { influenceStrength: init.influenceStrength } : {}),
    ...(init.type === 'association' && init.directed ? { directed: true } : {}),
    ...(init.sourceMultiplicity ? { sourceMultiplicity: init.sourceMultiplicity } : {}),
    ...(init.targetMultiplicity ? { targetMultiplicity: init.targetMultiplicity } : {}),
  };
  if (project.elements[relationship.id] || project.relationships[relationship.id]) {
    throw new Error(`Concept id ${relationship.id} already exists.`);
  }
  return {
    project: { ...project, relationships: { ...project.relationships, [relationship.id]: relationship } },
    relationship,
  };
}

export function updateRelationship(
  project: Project,
  id: string,
  patch: Partial<Omit<Relationship, 'id' | 'source' | 'target'>>,
): Project {
  const current = project.relationships[id];
  if (!current) throw new Error(`Relationship ${id} not found.`);
  const next = { ...current, ...patch } as Relationship;
  for (const key of Object.keys(next) as (keyof Relationship)[]) {
    if (next[key] === undefined) delete next[key];
  }
  return { ...project, relationships: { ...project.relationships, [id]: next } };
}

/** Swap source and target, including every view connection that shows the relationship. */
export function reverseRelationship(project: Project, id: string): Project {
  const r = project.relationships[id];
  if (!r) throw new Error(`Relationship ${id} not found.`);
  const swappedMult = { sourceMultiplicity: r.targetMultiplicity, targetMultiplicity: r.sourceMultiplicity };
  const next = { ...r, source: r.target, target: r.source, ...swappedMult } as Relationship;
  for (const key of Object.keys(next) as (keyof Relationship)[]) if (next[key] === undefined) delete next[key];
  return {
    ...project,
    relationships: { ...project.relationships, [id]: next },
    views: project.views.map((v) =>
      v.connections.some((c) => c.relationshipId === id)
        ? {
            ...v,
            connections: v.connections.map((c) =>
              c.relationshipId === id ? { ...c, sourceNodeId: c.targetNodeId, targetNodeId: c.sourceNodeId, bendpoints: [...c.bendpoints].reverse() } : c,
            ),
          }
        : v,
    ),
  };
}

export function conceptExists(project: Project, id: string): boolean {
  return Object.hasOwn(project.elements, id) || Object.hasOwn(project.relationships, id);
}

// ── Views ─────────────────────────────────────────────────────────────────

export function getView(project: Project, viewId: string): View {
  const view = project.views.find((v) => v.id === viewId);
  if (!view) throw new Error(`View ${viewId} not found.`);
  return view;
}

function replaceView(project: Project, viewId: string, fn: (view: View) => View): Project {
  let found = false;
  const views = project.views.map((v) => {
    if (v.id !== viewId) return v;
    found = true;
    return fn(v);
  });
  if (!found) throw new Error(`View ${viewId} not found.`);
  return { ...project, views };
}

export function addView(project: Project, init: { name: string; id?: string; viewpoint?: string }): { project: Project; view: View } {
  const view: View = {
    id: init.id ?? createId('view'),
    name: init.name,
    kind: 'manual',
    documentation: '',
    nodes: [],
    connections: [],
    ...(init.viewpoint ? { viewpoint: init.viewpoint } : {}),
  };
  return { project: { ...project, views: [...project.views, view] }, view };
}

export function renameView(project: Project, viewId: string, name: string): Project {
  return replaceView(project, viewId, (v) => ({ ...v, name }));
}

export function updateView(project: Project, viewId: string, patch: Partial<Pick<View, 'name' | 'documentation' | 'viewpoint'>>): Project {
  return replaceView(project, viewId, (v) => ({ ...v, ...patch }));
}

export function deleteView(project: Project, viewId: string): Project {
  const views = project.views.filter((v) => v.id !== viewId);
  const lastViewId = project.workspace.lastViewId === viewId ? views[0]?.id : project.workspace.lastViewId;
  return { ...project, views, workspace: { ...project.workspace, lastViewId } };
}

export function addNodeToView(
  project: Project,
  viewId: string,
  init: { conceptId: string; x: number; y: number; w?: number; h?: number; id?: string },
): { project: Project; node: ViewNode } {
  const element = project.elements[init.conceptId];
  if (!element) throw new Error(`Element ${init.conceptId} not found.`);
  const size = element.type === JUNCTION_TYPE ? JUNCTION_NODE_SIZE : DEFAULT_NODE_SIZE;
  const node: ViewNode = {
    id: init.id ?? createId('occ'),
    conceptId: init.conceptId,
    x: init.x,
    y: init.y,
    w: init.w ?? size.w,
    h: init.h ?? size.h,
    variant: 'box',
    locked: false,
  };
  return { project: replaceView(project, viewId, (v) => ({ ...v, nodes: [...v.nodes, node] })), node };
}

export function addConnectionToView(
  project: Project,
  viewId: string,
  init: { relationshipId: string; sourceNodeId: string; targetNodeId: string; id?: string; bendpoints?: Point[] },
): { project: Project; connection: ViewConnection } {
  const relationship = project.relationships[init.relationshipId];
  if (!relationship) throw new Error(`Relationship ${init.relationshipId} not found.`);
  const view = getView(project, viewId);
  const s = view.nodes.find((n) => n.id === init.sourceNodeId);
  const t = view.nodes.find((n) => n.id === init.targetNodeId);
  if (!s || !t) throw new Error('Connection endpoints must be occurrences in the same view.');
  if (s.conceptId !== relationship.source || t.conceptId !== relationship.target) {
    throw new Error('Connection endpoints must show the relationship’s source and target.');
  }
  const connection: ViewConnection = {
    id: init.id ?? createId('con'),
    relationshipId: init.relationshipId,
    sourceNodeId: init.sourceNodeId,
    targetNodeId: init.targetNodeId,
    bendpoints: init.bendpoints ?? [],
  };
  return {
    project: replaceView(project, viewId, (v) => ({ ...v, connections: [...v.connections, connection] })),
    connection,
  };
}

export function moveNodes(project: Project, viewId: string, positions: Record<string, Point>): Project {
  return replaceView(project, viewId, (v) => ({
    ...v,
    nodes: v.nodes.map((n) => (positions[n.id] && !n.locked ? { ...n, x: positions[n.id].x, y: positions[n.id].y } : n)),
  }));
}

export function updateNode(project: Project, viewId: string, nodeId: string, patch: Partial<Omit<ViewNode, 'id' | 'conceptId'>>): Project {
  return replaceView(project, viewId, (v) => ({
    ...v,
    nodes: v.nodes.map((n) => {
      if (n.id !== nodeId) return n;
      const next = { ...n, ...patch } as ViewNode;
      for (const key of Object.keys(next) as (keyof ViewNode)[]) if (next[key] === undefined) delete next[key];
      return next;
    }),
  }));
}

/** Occurrence ids nested under `nodeId` in `view`, at any depth (excludes `nodeId` itself). */
export function descendantNodeIds(view: View, nodeId: string): string[] {
  const out: string[] = [];
  const stack = [nodeId];
  while (stack.length) {
    const parent = stack.pop()!;
    for (const n of view.nodes) {
      if (n.parentId === parent && !out.includes(n.id)) {
        out.push(n.id);
        stack.push(n.id);
      }
    }
  }
  return out;
}

/** Space a container keeps around its children; the top inset leaves room for the label header. */
export const CONTAINER_PAD = 12;
export const CONTAINER_HEADER = 30;

/**
 * Grow every container among `seedNodeIds` (and their ancestors) so it encloses its direct
 * children, with {@link CONTAINER_PAD} around them and {@link CONTAINER_HEADER} on top. This only
 * ever grows a container (it unions the current box with the children's), so a size the user set
 * by hand is kept and leaves room to drop more constructs in — it just can never end up too small
 * to hold its children. Deepest containers fit first, so a parent wraps its children at their
 * already-fitted sizes. Children keep their absolute positions; nodes with no children are left
 * alone.
 */
export function fitContainersToChildren(project: Project, viewId: string, seedNodeIds: string[]): Project {
  return replaceView(project, viewId, (v) => {
    const byId = new Map(v.nodes.map((n) => [n.id, n]));
    const depth = (id: string) => {
      let d = 0;
      let cur = byId.get(id);
      const seen = new Set<string>();
      while (cur?.parentId && !seen.has(cur.id)) {
        seen.add(cur.id);
        cur = byId.get(cur.parentId);
        d += 1;
      }
      return d;
    };
    // Seeds plus every ancestor, since re-fitting a child shifts what its parent must wrap.
    const affected = new Set<string>();
    for (const id of seedNodeIds) {
      let cur = byId.get(id);
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        affected.add(cur.id);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
    }
    const targets = [...affected].filter((id) => v.nodes.some((n) => n.parentId === id)).sort((a, b) => depth(b) - depth(a));
    if (!targets.length) return v;
    let nodes = v.nodes;
    for (const id of targets) {
      const self = nodes.find((n) => n.id === id)!;
      const kids = nodes.filter((n) => n.parentId === id);
      if (!kids.length) continue;
      // Union the current box with the children's bounding box (plus padding and header), so the
      // container only ever grows — never below the room its children need.
      const x = Math.min(self.x, Math.min(...kids.map((k) => k.x)) - CONTAINER_PAD);
      const y = Math.min(self.y, Math.min(...kids.map((k) => k.y)) - CONTAINER_HEADER);
      const right = Math.max(self.x + self.w, Math.max(...kids.map((k) => k.x + k.w)) + CONTAINER_PAD);
      const bottom = Math.max(self.y + self.h, Math.max(...kids.map((k) => k.y + k.h)) + CONTAINER_PAD);
      nodes = nodes.map((n) => (n.id === id ? { ...n, x, y, w: right - x, h: bottom - y } : n));
    }
    return { ...v, nodes };
  });
}

/**
 * Nest `nodeId` inside `parentId` (visual containment in this view), or un-nest when `parentId`
 * is null. Rejects nesting a node inside itself or one of its own descendants (that would make a
 * cycle). The node keeps its absolute position; the caller decides where it lands.
 */
export function setNodeParent(project: Project, viewId: string, nodeId: string, parentId: string | null): Project {
  const view = getView(project, viewId);
  if (parentId) {
    if (parentId === nodeId) throw new Error('A node cannot be nested inside itself.');
    if (!view.nodes.some((n) => n.id === parentId)) throw new Error(`Parent node ${parentId} not found in view.`);
    if (descendantNodeIds(view, nodeId).includes(parentId)) throw new Error('A node cannot be nested inside its own descendant.');
  }
  return updateNode(project, viewId, nodeId, { parentId: parentId ?? undefined });
}

export function setBendpoints(project: Project, viewId: string, connectionId: string, bendpoints: Point[]): Project {
  return replaceView(project, viewId, (v) => ({
    ...v,
    connections: v.connections.map((c) => (c.id === connectionId ? { ...c, bendpoints } : c)),
  }));
}

/** Set the bendpoints of several connections of one view at once (connection id → bendpoints). */
export function setConnectionRoutes(project: Project, viewId: string, routes: Record<string, Point[]>): Project {
  if (!Object.keys(routes).length) return project;
  return replaceView(project, viewId, (v) => ({
    ...v,
    connections: v.connections.map((c) => (Object.hasOwn(routes, c.id) ? { ...c, bendpoints: routes[c.id] } : c)),
  }));
}

/** Remove occurrences from one view. Never touches the semantic graph. */
export function removeFromView(project: Project, viewId: string, occurrenceIds: string[]): Project {
  const ids = new Set(occurrenceIds);
  return replaceView(project, viewId, (v) => {
    const nodes = v.nodes.filter((n) => !ids.has(n.id));
    const kept = new Set(nodes.map((n) => n.id));
    const connections = v.connections.filter(
      (c) => !ids.has(c.id) && kept.has(c.sourceNodeId) && kept.has(c.targetNodeId),
    );
    return { ...v, nodes, connections };
  });
}

// ── Global deletion with impact preview ──────────────────────────────────

export interface DeleteImpact {
  elementIds: string[];
  relationshipIds: string[];
  views: { viewId: string; viewName: string; nodeCount: number; connectionCount: number }[];
}

/** Everything that deleting `conceptIds` from the model would remove, including cascades. */
export function deleteImpact(project: Project, conceptIds: string[]): DeleteImpact {
  const elements = new Set(conceptIds.filter((id) => project.elements[id]));
  const relationships = new Set(conceptIds.filter((id) => project.relationships[id]));
  // Cascade: relationships whose endpoints are removed (including relationship-on-relationship).
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of Object.values(project.relationships)) {
      if (relationships.has(r.id)) continue;
      const gone = (id: string) => elements.has(id) || relationships.has(id);
      if (gone(r.source) || gone(r.target)) {
        relationships.add(r.id);
        changed = true;
      }
    }
  }
  const views = project.views
    .map((v) => ({
      viewId: v.id,
      viewName: v.name,
      nodeCount: v.nodes.filter((n) => elements.has(n.conceptId)).length,
      connectionCount: v.connections.filter((c) => relationships.has(c.relationshipId)).length,
    }))
    .filter((v) => v.nodeCount + v.connectionCount > 0);
  return { elementIds: [...elements].sort(), relationshipIds: [...relationships].sort(), views };
}

export function deleteFromModel(project: Project, conceptIds: string[]): Project {
  const impact = deleteImpact(project, conceptIds);
  const els = new Set(impact.elementIds);
  const rels = new Set(impact.relationshipIds);
  const elements = Object.fromEntries(Object.entries(project.elements).filter(([id]) => !els.has(id)));
  const relationships = Object.fromEntries(Object.entries(project.relationships).filter(([id]) => !rels.has(id)));
  const views = project.views.map((v) => {
    const nodes = v.nodes.filter((n) => !els.has(n.conceptId));
    const kept = new Set(nodes.map((n) => n.id));
    return {
      ...v,
      nodes,
      connections: v.connections.filter(
        (c) => !rels.has(c.relationshipId) && kept.has(c.sourceNodeId) && kept.has(c.targetNodeId),
      ),
    };
  });
  return { ...project, elements, relationships, views };
}

/** Relationships incident to a concept (as source or target). */
export function incidentRelationships(project: Project, conceptId: string): Relationship[] {
  return Object.values(project.relationships).filter((r) => r.source === conceptId || r.target === conceptId);
}

/** Views and occurrence counts where a concept appears. */
export function occurrencesOf(project: Project, conceptId: string): { viewId: string; viewName: string; count: number }[] {
  return project.views
    .map((v) => ({
      viewId: v.id,
      viewName: v.name,
      count:
        v.nodes.filter((n) => n.conceptId === conceptId).length +
        v.connections.filter((c) => c.relationshipId === conceptId).length,
    }))
    .filter((o) => o.count > 0);
}

/** Copy a project with new ids for project and views (concept ids are preserved). */
export function duplicateProject(project: Project, name: string): Project {
  const now = nowIso();
  const viewIdMap = new Map(project.views.map((v) => [v.id, createId('view')]));
  return {
    ...structuredClone(project),
    id: createId('prj'),
    name,
    createdAt: now,
    updatedAt: now,
    revision: 0,
    views: project.views.map((v) => ({ ...structuredClone(v), id: viewIdMap.get(v.id)! })),
    workspace: {
      ...project.workspace,
      lastViewId: project.workspace.lastViewId ? viewIdMap.get(project.workspace.lastViewId) : undefined,
    },
  };
}
