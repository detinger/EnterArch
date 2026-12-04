import {
  addConnectionToView,
  addElement,
  addNodeToView,
  addRelationship,
  addView,
  createProject,
  GeneratedViewSchema,
  moveNodes,
  setConnectionRoutes,
  type DomainId,
  type GeneratedViewQueryInput,
  type LayoutOptionsInput,
  type Project,
  type RelationshipType,
} from '@enterarch/archimate-core';
import { RELATIONSHIP_LETTERS } from '@enterarch/archimate-rules';
import { layoutView, routeViewConnections } from '@enterarch/archimate-views';

/** Creation time of every example project, so builds are reproducible. */
export const EXAMPLE_TIME = '2026-12-04T00:00:00.000Z';

/** Property used by the Explorer heatmap; synthetic values for teaching, not benchmarks. */
export const RTO_KEY = 'recovery time objective';

/** An element property: key and value, optionally with a unit. */
export type Prop = [key: string, value: string] | [key: string, value: string, unit: string];

export type El = {
  id: string;
  type: string;
  name: string;
  ctx?: DomainId;
  doc?: string;
  /** Recovery time objective in hours (shorthand for the RTO_KEY property). */
  rto?: number;
  junction?: 'and' | 'or';
  props?: Prop[];
  /** Specialization (profile) name, as Archi's specializations. */
  spec?: string;
};

export type Rel = {
  id: string;
  type: RelationshipType;
  s: string;
  t: string;
  accessMode?: 'read' | 'write' | 'readwrite' | 'access';
  name?: string;
  doc?: string;
  /** Influence strength, e.g. "+" or "--". */
  strength?: string;
};

/** A relationship with a readable id: `r-<type letter>-<source>-<target>`. */
export function rel(type: RelationshipType, s: string, t: string, extra: Omit<Rel, 'id' | 'type' | 's' | 't'> = {}): Rel {
  return { id: `r-${RELATIONSHIP_LETTERS[type]}-${s}-${t}`, type, s, t, ...extra };
}

/** One relationship of `type` from `s` to each target. */
export function fan(type: RelationshipType, s: string, targets: string[], extra: Omit<Rel, 'id' | 'type' | 's' | 't'> = {}): Rel[] {
  return targets.map((t) => rel(type, s, t, extra));
}

/** One relationship of `type` from each source to `t`. */
export function into(type: RelationshipType, sources: string[], t: string, extra: Omit<Rel, 'id' | 'type' | 's' | 't'> = {}): Rel[] {
  return sources.map((s) => rel(type, s, t, extra));
}

/** A chain of relationships of `type` through `ids` in order. */
export function chain(type: RelationshipType, ids: string[], extra: Omit<Rel, 'id' | 'type' | 's' | 't'> = {}): Rel[] {
  return ids.slice(1).map((t, i) => rel(type, ids[i], t, extra));
}

function elementInit(e: El) {
  const properties = [
    ...(e.rto === undefined ? [] : [{ key: RTO_KEY, value: String(e.rto), unit: 'h' }]),
    ...(e.props ?? []).map(([key, value, unit]) => (unit ? { key, value, unit } : { key, value })),
  ];
  return {
    id: e.id,
    type: e.type,
    name: e.name,
    domainContext: e.ctx,
    documentation: e.doc ?? '',
    properties,
    ...(e.junction ? { junctionType: e.junction } : {}),
    ...(e.spec ? { specialization: e.spec } : {}),
  };
}

function relationshipInit(r: Rel) {
  return {
    id: r.id,
    type: r.type,
    source: r.s,
    target: r.t,
    accessMode: r.accessMode,
    name: r.name,
    documentation: r.doc ?? '',
    ...(r.strength ? { influenceStrength: r.strength } : {}),
    provenance: { origin: 'example' as const, createdAt: EXAMPLE_TIME },
  };
}

/**
 * Builds a one-view project with a domain-band layout (also used by lessons and challenges).
 * Connections that would run through an element are routed around it.
 */
export function assemble(name: string, description: string, viewName: string, els: El[], rels: Rel[]): Project {
  let p = createProject({ name, description, id: `prj-example-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, now: EXAMPLE_TIME });
  const viewId = p.views[0].id;
  p = { ...p, views: [{ ...p.views[0], name: viewName }] };
  for (const e of els) {
    p = addElement(p, elementInit(e)).project;
    p = addNodeToView(p, viewId, { id: `occ-${e.id}`, conceptId: e.id, x: 0, y: 0 }).project;
  }
  for (const r of rels) {
    p = addRelationship(p, relationshipInit(r)).project;
    p = addConnectionToView(p, viewId, { id: `con-${r.id}`, relationshipId: r.id, sourceNodeId: `occ-${r.s}`, targetNodeId: `occ-${r.t}` }).project;
  }
  p = moveNodes(p, viewId, layoutView(p, p.views[0], { kind: 'domain-bands', maxPerRow: 5 }));
  return setConnectionRoutes(p, viewId, routeViewConnections(p, p.views[0], 'reset'));
}

/** A view of a larger example: the elements it shows and how they are laid out. */
export interface ViewDef {
  /** Short key, unique in the project; the view id is `v-${key}`. */
  key: string;
  name: string;
  /** What the view is for, shown in the Inspector and published files. */
  doc: string;
  /** Free-text viewpoint or concern. */
  viewpoint?: string;
  /** Element ids shown. Every relationship between two shown elements is drawn unless listed in `hide` or left out by `only`. */
  show: string[];
  /** Relationship ids not drawn. */
  hide?: string[];
  /** When given, only relationships of these types are drawn. */
  only?: RelationshipType[];
  layout?: LayoutOptionsInput;
}

/** A saved generated view (query plus layout), resolved against the model when shown. */
export interface GeneratedViewDef {
  id: string;
  name: string;
  documentation?: string;
  catalogueId?: string;
  query: GeneratedViewQueryInput;
  layout: LayoutOptionsInput;
}

/**
 * Builds a multi-view example: the model once, then each view laid out (domain bands unless
 * the view says otherwise) with connections routed around elements, plus saved generated views.
 */
export function assembleModel(
  meta: { id: string; name: string; description: string },
  els: El[],
  rels: Rel[],
  views: ViewDef[],
  generatedViews: GeneratedViewDef[] = [],
): Project {
  let p = createProject({ name: meta.name, description: meta.description, id: `prj-example-${meta.id}`, now: EXAMPLE_TIME });
  p = { ...p, views: [] };
  for (const e of els) p = addElement(p, elementInit(e)).project;
  for (const r of rels) p = addRelationship(p, relationshipInit(r)).project;
  for (const v of views) {
    const viewId = `v-${v.key}`;
    p = addView(p, { id: viewId, name: v.name, viewpoint: v.viewpoint }).project;
    p = { ...p, views: p.views.map((x) => (x.id === viewId ? { ...x, documentation: v.doc } : x)) };
    const shown = new Set(v.show);
    const hidden = new Set(v.hide ?? []);
    const node = (id: string) => `n-${v.key}-${id}`;
    for (const id of v.show) p = addNodeToView(p, viewId, { id: node(id), conceptId: id, x: 0, y: 0 }).project;
    for (const r of rels) {
      if (!shown.has(r.s) || !shown.has(r.t) || hidden.has(r.id) || (v.only && !v.only.includes(r.type))) continue;
      p = addConnectionToView(p, viewId, { id: `c-${v.key}-${r.id}`, relationshipId: r.id, sourceNodeId: node(r.s), targetNodeId: node(r.t) }).project;
    }
    const view = () => p.views.find((x) => x.id === viewId)!;
    p = moveNodes(p, viewId, layoutView(p, view(), v.layout ?? { kind: 'domain-bands', maxPerRow: 6 }));
    p = setConnectionRoutes(p, viewId, routeViewConnections(p, view(), 'reset'));
  }
  return { ...p, generatedViews: generatedViews.map((g) => GeneratedViewSchema.parse(g)), workspace: { ...p.workspace, lastViewId: p.views[0]?.id } };
}
