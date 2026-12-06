import {
  addConnectionToView,
  addElement,
  addNodeToView,
  addRelationship,
  addView,
  createProject,
  GeneratedViewSchema,
  JUNCTION_NODE_SIZE,
  JUNCTION_TYPE,
  moveNodes,
  setConnectionRoutes,
  updateNode,
  type DomainId,
  type GeneratedViewQueryInput,
  type LayoutOptionsInput,
  type Project,
  type RelationshipType,
  type View,
} from '@hexarch/archimate-core';
import { labelFits, textWidth, WRAP_SAFETY } from '@hexarch/archimate-renderer';
import { RELATIONSHIP_LETTERS } from '@hexarch/archimate-rules';
import { layoutView, routeViewConnections, snap } from '@hexarch/archimate-views';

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
  /**
   * Nested (box-in-box) notation: each child is drawn inside its parent instead of being joined to
   * it by a line. The model must hold a composition, aggregation, assignment or realization from
   * the parent to each child; that relationship is then shown by the nesting, not drawn. A child
   * may itself be a parent. Parents and children need not be listed in `show`.
   */
  nest?: NestDef[];
  /**
   * Explicit arrangement of the top-level elements (those not nested): rows from top to bottom,
   * each listed left to right and centred under the widest row. Overrides `layout`; every
   * top-level element must appear exactly once. An empty string leaves a cell empty.
   */
  rows?: string[][];
  /** With `rows`: line the cells up in columns (each as wide as its widest cell) instead of centring each row. */
  columns?: boolean;
  /** With `rows`: put each element at the top of its row instead of its middle (for containers of different heights). */
  valign?: 'top' | 'middle';
  /**
   * With `rows`: centre an element horizontally on another element (often a nested one), keeping
   * its row: a role straight above the step it performs, a service straight below. A nested
   * element moves its whole top-level container with it; each container is aligned once, in the
   * order given. `[id, dx]` shifts it dx pixels from there, to put it beside the other element.
   */
  align?: Record<string, string | [string, number]>;
  layout?: LayoutOptionsInput;
}

/** One container of a nested view: `children` in rows of `columns` (default: up to 3); '' leaves a cell empty. */
export interface NestDef {
  parent: string;
  children: string[];
  columns?: number;
}

/** Relationships that nesting can stand for, from the container (source) to the nested element (target). */
export const NESTING_TYPES: ReadonlySet<RelationshipType> = new Set<RelationshipType>(['composition', 'aggregation', 'assignment', 'realization']);

/**
 * Inside a container: padding, room for its label at the top, and the gap between children (one
 * routing lane). A container whose children have lines to the outside gets a lane all round.
 */
const NEST_PAD = 16;
const NEST_HEADER = 32;
const NEST_GAP = 32;
const NEST_LANE = 16;
/** Room a container's one-line header label needs besides the text: padding and the type glyph. */
const NEST_LABEL_ROOM = 48;
/** Gaps between the boxes of an explicit `rows` arrangement. */
const ROWS_GAP_X = 64;
const ROWS_GAP_Y = 64;
const ROWS_MARGIN = 48;

/**
 * Element box sizes, smallest first (16px grid). A view uses the smallest size that shows every
 * label in it in full, up to BASE_SIZE_LIMIT; an element whose label needs more gets the
 * smallest larger size that fits it.
 */
const NODE_SIZES: { w: number; h: number }[] = [
  { w: 128, h: 56 },
  { w: 144, h: 56 },
  { w: 160, h: 56 },
  { w: 160, h: 64 },
  { w: 176, h: 64 },
  { w: 192, h: 64 },
  { w: 192, h: 80 },
  { w: 224, h: 80 },
  { w: 256, h: 96 },
];
const BASE_SIZE_LIMIT = 4;

function sizeFor(project: Project, ids: string[]): (id: string) => { w: number; h: number } {
  const label = (id: string) => [project.elements[id].type, project.elements[id].name] as const;
  const fits = (id: string, size: { w: number; h: number }) => labelFits(...label(id), size.w, size.h);
  const plain = ids.filter((id) => project.elements[id].type !== JUNCTION_TYPE);
  const baseIndex = NODE_SIZES.slice(0, BASE_SIZE_LIMIT + 1).findIndex((size) => plain.every((id) => fits(id, size)));
  const base = NODE_SIZES[baseIndex < 0 ? BASE_SIZE_LIMIT : baseIndex];
  return (id) => {
    if (project.elements[id].type === JUNCTION_TYPE) return { ...JUNCTION_NODE_SIZE };
    if (fits(id, base)) return base;
    return NODE_SIZES.find((size) => size.w >= base.w && size.h >= base.h && fits(id, size)) ?? NODE_SIZES[NODE_SIZES.length - 1];
  };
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
 * the view says otherwise) with every connection routed in right angles around elements, plus
 * saved generated views. Boxes are sized so labels show in full.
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
  for (const v of views) p = addExampleView(p, rels, v);
  return { ...p, generatedViews: generatedViews.map((g) => GeneratedViewSchema.parse(g)), workspace: { ...p.workspace, lastViewId: p.views[0]?.id } };
}

function addExampleView(project: Project, rels: Rel[], v: ViewDef): Project {
  let p = project;
  const viewId = `v-${v.key}`;
  p = addView(p, { id: viewId, name: v.name, viewpoint: v.viewpoint }).project;
  p = { ...p, views: p.views.map((x) => (x.id === viewId ? { ...x, documentation: v.doc } : x)) };

  // Nesting: who sits in which container, checked against the model. An element nested in
  // several containers (a tool in each plateau that keeps it) gets an occurrence in each: its
  // first occurrence is keyed by its id, later ones by `id@container`.
  const concept = (key: string) => key.split('@')[0];
  const nests = new Map<string, NestDef>();
  const parentOf = new Map<string, string>();
  const childKeys = new Map<string, string[]>();
  for (const n of v.nest ?? []) {
    if (n.parent.includes('@') || nests.has(n.parent)) throw new Error(`View ${v.key}: ${n.parent} is a container twice.`);
    nests.set(n.parent, n);
    childKeys.set(n.parent, n.children.map((child) => {
      if (child === '') return '';
      if (!rels.some((r) => r.s === n.parent && r.t === child && NESTING_TYPES.has(r.type))) {
        throw new Error(`View ${v.key}: nesting ${child} in ${n.parent} needs a composition, aggregation, assignment or realization from ${n.parent} to ${child}.`);
      }
      const key = parentOf.has(child) ? `${child}@${n.parent}` : child;
      if (parentOf.has(key)) throw new Error(`View ${v.key}: ${child} is nested twice in ${n.parent}.`);
      parentOf.set(key, n.parent);
      return key;
    }));
  }
  const ids = [...new Set([...v.show, ...(v.nest ?? []).map((n) => n.parent), ...[...childKeys.values()].flat().filter((id) => id !== '')])];
  for (const id of ids) if (!p.elements[concept(id)]) throw new Error(`View ${v.key}: unknown element ${concept(id)}.`);
  const top = (id: string): string => (parentOf.has(id) ? top(parentOf.get(id)!) : id);
  const ancestors = (id: string): string[] => (parentOf.has(id) ? [parentOf.get(id)!, ...ancestors(parentOf.get(id)!)] : []);
  const occurrences = new Map<string, string[]>();
  for (const id of ids) occurrences.set(concept(id), [...(occurrences.get(concept(id)) ?? []), id]);
  const hidden = new Set(v.hide ?? []);
  for (const id of hidden) if (!rels.some((r) => r.id === id)) throw new Error(`View ${v.key}: hides ${id}, which is not a relationship of the model.`);
  const node = (id: string) => `n-${v.key}-${id.replace('@', '-in-')}`;

  const drawn = rels.filter((r) => {
    if (!occurrences.has(r.s) || !occurrences.has(r.t) || hidden.has(r.id) || (v.only && !v.only.includes(r.type))) return false;
    // A line between an element and its own container would run inside the container: the nesting says it.
    const nested = occurrences.get(r.t)!.some((t) => ancestors(t).includes(r.s)) || occurrences.get(r.s)!.some((s) => ancestors(s).includes(r.t));
    if (nested) return false;
    for (const end of [r.s, r.t]) if (occurrences.get(end)!.length > 1) throw new Error(`View ${v.key}: ${r.id} would need a line to ${end}, which the view shows more than once.`);
    return true;
  });
  // Containers whose children have lines leaving the container.
  const roomy = new Set<string>();
  for (const r of drawn) {
    for (const [end, other] of [[r.s, r.t], [r.t, r.s]]) {
      for (const a of ancestors(end)) if (a !== other && !ancestors(other).includes(a)) roomy.add(a);
    }
  }
  const pad = (id: string) => NEST_PAD + (roomy.has(id) ? NEST_LANE : 0);
  const header = (id: string) => NEST_HEADER + (roomy.has(id) ? NEST_LANE : 0);

  // Sizes: leaves fit their labels; a container fits its children.
  const leafSize = sizeFor(p, [...new Set(ids.filter((id) => !nests.has(id)).map(concept))]);
  const sizes = new Map<string, { w: number; h: number }>();
  /** Children in rows of `columns`: each column as wide as its widest child, each row as tall as its tallest. */
  const gridOf = (parent: string) => {
    const children = childKeys.get(parent)!;
    const cols = Math.max(1, Math.min(nests.get(parent)!.columns ?? 3, children.length));
    const rows = Math.ceil(children.length / cols);
    // An empty cell keeps the room of a sibling, so the columns of several containers line up.
    const filled = children.filter((ch) => ch !== '').map((ch) => sizeOf(ch));
    const blank = { w: Math.max(...filled.map((f) => f.w)), h: Math.min(...filled.map((f) => f.h)) };
    const cell = (ch: string) => (ch === '' ? blank : sizeOf(ch));
    const colW = Array.from({ length: cols }, (_, c) => Math.max(...children.filter((_, i) => i % cols === c).map((ch) => cell(ch).w)));
    const rowH = Array.from({ length: rows }, (_, r) => Math.max(...children.slice(r * cols, (r + 1) * cols).map((ch) => cell(ch).h)));
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    return { children, cols, colW, rowH, width: sum(colW) + (cols - 1) * NEST_GAP, height: sum(rowH) + (rows - 1) * NEST_GAP, before: (list: number[], k: number) => sum(list.slice(0, k)) + k * NEST_GAP };
  };
  const sizeOf = (id: string): { w: number; h: number } => {
    const known = sizes.get(id);
    if (known) return known;
    let size = leafSize(concept(id));
    if (nests.has(id)) {
      const g = gridOf(id);
      const labelW = snap(textWidth(p.elements[id].name) * WRAP_SAFETY + NEST_LABEL_ROOM + 8);
      size = { w: Math.max(size.w, labelW, 2 * pad(id) + g.width), h: header(id) + g.height + pad(id) };
    }
    sizes.set(id, size);
    return size;
  };

  // Containers before what they contain, so they draw underneath.
  const ordered = [...ids].sort((a, b) => ancestors(a).length - ancestors(b).length);
  for (const id of ordered) p = addNodeToView(p, viewId, { id: node(id), conceptId: concept(id), x: 0, y: 0, ...sizeOf(id) }).project;
  for (const [child, parent] of parentOf) p = updateNode(p, viewId, node(child), { parentId: node(parent) });

  for (const r of drawn) p = addConnectionToView(p, viewId, { id: `c-${v.key}-${r.id}`, relationshipId: r.id, sourceNodeId: node(r.s), targetNodeId: node(r.t) }).project;

  // Lay out the top-level boxes, with connections lifted to them, then place nested children.
  const view = () => p.views.find((x) => x.id === viewId)!;
  const lifted = new Map<string, View['connections'][number]>();
  for (const r of drawn) {
    const s = top(r.s);
    const t = top(r.t);
    if (s === t || lifted.has(`${s}>${t}`)) continue;
    lifted.set(`${s}>${t}`, { id: `lift-${r.id}`, relationshipId: r.id, sourceNodeId: node(s), targetNodeId: node(t), bendpoints: [] });
  }
  const topView: View = { ...view(), nodes: view().nodes.filter((n) => !n.parentId), connections: [...lifted.values()] };
  const positions: Record<string, { x: number; y: number }> = v.rows
    ? arrangeRows(v, ids.filter((id) => !parentOf.has(id)), sizeOf, node)
    : { ...layoutView(p, topView, v.layout ?? { kind: 'domain-bands', maxPerRow: 6 }) };
  const place = (parent: string) => {
    if (!nests.has(parent)) return;
    const at = positions[node(parent)];
    const g = gridOf(parent);
    const left = at.x + Math.max(pad(parent), snap((sizeOf(parent).w - g.width) / 2));
    g.children.forEach((c, i) => {
      if (c === '') return;
      const col = i % g.cols;
      const row = Math.floor(i / g.cols);
      // Centred in its column, at the top of its row.
      positions[node(c)] = {
        x: left + g.before(g.colW, col) + snap((g.colW[col] - sizeOf(c).w) / 2),
        y: at.y + header(parent) + g.before(g.rowH, row),
      };
      place(c);
    });
  };
  for (const id of ids) if (!parentOf.has(id)) place(id);
  const aligned = new Set<string>();
  for (const [id, to] of Object.entries(v.align ?? {})) {
    const [on, dx] = typeof to === 'string' ? [to, 0] : to;
    const root = positions[node(id)] && top(id);
    if (!v.rows || !root || !positions[node(on)] || top(on) === root || aligned.has(root)) throw new Error(`View ${v.key}: cannot align ${id} on ${on}.`);
    aligned.add(root);
    const delta = positions[node(on)].x + Math.floor(sizeOf(on).w / 2) - Math.floor(sizeOf(id).w / 2) + dx - positions[node(id)].x;
    for (const k of ids) if (top(k) === root) positions[node(k)] = { ...positions[node(k)], x: positions[node(k)].x + delta };
  }
  if (v.align) {
    // Aligned elements may reach past the left margin or leave it empty: start the view at the margin again.
    const shift = ROWS_MARGIN - Math.min(...Object.values(positions).map((q) => q.x));
    if (shift !== 0) for (const q of Object.values(positions)) q.x += shift;
  }
  p = moveNodes(p, viewId, positions);
  return setConnectionRoutes(p, viewId, routeViewConnections(p, view(), 'orthogonal'));
}

/** Positions of the top-level boxes for an explicit `rows` arrangement (see ViewDef.rows). */
function arrangeRows(v: ViewDef, topIds: string[], sizeOf: (id: string) => { w: number; h: number }, node: (id: string) => string): Record<string, { x: number; y: number }> {
  const listed = v.rows!.flat().filter((id) => id !== '');
  const missing = topIds.filter((id) => !listed.includes(id));
  const extra = listed.filter((id, i) => !topIds.includes(id) || listed.indexOf(id) !== i);
  if (missing.length || extra.length) throw new Error(`View ${v.key}: rows must list each top-level element once (missing: ${missing.join(', ') || 'none'}; unexpected or repeated: ${extra.join(', ') || 'none'}).`);
  const size = (id: string) => (id === '' ? { w: 0, h: 0 } : sizeOf(id));
  // Column mode: each column as wide as its widest cell; otherwise each cell as wide as itself.
  const columnWidth: number[] = [];
  if (v.columns) for (const row of v.rows!) row.forEach((id, i) => (columnWidth[i] = Math.max(columnWidth[i] ?? 0, size(id).w)));
  const cellWidth = (row: string[], i: number) => (v.columns ? columnWidth[i] : size(row[i]).w);
  const widthOf = (row: string[]) => row.reduce((w, _, i) => w + cellWidth(row, i), 0) + (row.length - 1) * ROWS_GAP_X;
  const widest = Math.max(...v.rows!.map(widthOf));
  const positions: Record<string, { x: number; y: number }> = {};
  let y = ROWS_MARGIN;
  // Centre each element in its cell the way Archi finds a centre (x + ⌊w / 2⌋), so that a small
  // junction lines up exactly with the elements beside it and the line between them stays straight.
  const middle = (start: number, room: number, own: number) => start + Math.floor(room / 2) - Math.floor(own / 2);
  for (const row of v.rows!) {
    const height = Math.max(0, ...row.map((id) => size(id).h));
    let x = ROWS_MARGIN + (v.columns ? 0 : snap((widest - widthOf(row)) / 2));
    row.forEach((id, i) => {
      if (id !== '') positions[node(id)] = { x: middle(x, cellWidth(row, i), size(id).w), y: v.valign === 'top' ? y : middle(y, height, size(id).h) };
      x = snap(x + cellWidth(row, i) + ROWS_GAP_X);
    });
    y = snap(y + height + ROWS_GAP_Y);
  }
  return positions;
}
