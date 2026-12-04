import {
  ARCHIMATE_4,
  DEFAULT_NODE_SIZE,
  JUNCTION_NODE_SIZE,
  JUNCTION_TYPE,
  NOTATION_REVISION,
  PROJECT_SCHEMA_VERSION,
  RULES_REVISION,
  getEdition,
  typeLabel,
  type DomainId,
  type EditionId,
  type Element,
  type GeneratedView,
  type Project,
  type Property,
  type Relationship,
  type RelationshipTypeId,
  type Scenario,
  type View,
  type ViewConnection,
  type ViewNode,
} from '@enterarch/archimate-core';
import { RELATIONSHIP_ORDER, checkRelationship } from '@enterarch/archimate-rules';
import { DEFAULT_FIXTURE_SEED, FIXTURE_PROFILES, type FixtureProfile, type FixtureProfileId } from './profiles.ts';
import { createRng, type Rng } from './random.ts';
import {
  CLASSIFICATIONS,
  LIFECYCLES,
  LONG_TAILS,
  OWNERS,
  RELATIONSHIP_LABELS,
  SITES,
  TOPICS,
  VERY_LONG_LABEL,
  documentationText,
} from './vocabulary.ts';

/**
 * Deterministic generator for larger original fixture projects. Conventions:
 * - The model is a sequence of clusters ("functional areas") built from one blueprint of
 *   element types across every domain, plus model-wide plateaus and locations.
 * - Every relationship triple is chosen from what @enterarch/archimate-rules permits with a
 *   direct, non-unresolved rule (checkRelationship); association and specialization are not
 *   generated. Most relationships stay inside a cluster; the rest link to neighbouring areas
 *   and to area 0, so propagation crosses areas.
 * - Each complete cluster has a grouping (drawn as a container around the area's nodes: nested
 *   nodes), an and/or junction legal on both sides, and a triggering cycle of three processes.
 * - Views show whole clusters; context rows reuse elements of other areas (cross-view reuse)
 *   and repeat one element inside the same view.
 * - Same profile and seed give the same project, byte for byte; nothing reads the clock.
 */

const EDITION: EditionId = 'archimate-4';
const FIXED_TIME = '2026-01-01T00:00:00.000Z';

type Slice = 'business' | 'application' | 'technology' | 'motivation';
export const FIXTURE_SLICES: readonly Slice[] = ['application', 'motivation', 'technology', 'business'];

/** One functional area. Order is interleaved so a truncated last cluster still spans domains. */
const BLUEPRINT: readonly [type: string, ctx?: DomainId][] = [
  ['grouping'],
  ['business-actor'],
  ['process', 'business'],
  ['service', 'business'],
  ['application-component'],
  ['service', 'application'],
  ['node'],
  ['service', 'technology'],
  ['capability'],
  ['goal'],
  ['role', 'business'],
  ['process', 'business'],
  ['business-object'],
  ['process', 'application'],
  ['data-object'],
  ['system-software'],
  ['artifact'],
  ['requirement'],
  ['work-package'],
  ['event', 'business'],
  ['process', 'business'],
  ['service', 'business'],
  ['business-interface'],
  ['application-component'],
  ['application-interface'],
  ['service', 'application'],
  ['data-object'],
  ['device'],
  ['technology-interface'],
  ['function', 'technology'],
  ['communication-network'],
  ['resource'],
  ['value-stream'],
  ['stakeholder'],
  ['driver'],
  ['outcome'],
  ['principle'],
  ['deliverable'],
  ['role', 'business'],
  ['function', 'business'],
  ['business-object'],
  ['product'],
  ['function', 'application'],
];

/** Elements per complete cluster: the blueprint plus one junction. */
export const CLUSTER_SIZE = BLUEPRINT.length + 1;

/** Relationship types used for random edges, with relative weights. */
const REL_WEIGHT: Partial<Record<RelationshipTypeId, number>> = {
  serving: 6,
  realization: 6,
  assignment: 5,
  access: 4,
  triggering: 3,
  flow: 3,
  influence: 3,
  composition: 1,
  aggregation: 1,
};
/** Junction relationship types in order of preference (all junction-eligible in the rules package). */
const JUNCTION_RELATIONSHIPS: RelationshipTypeId[] = ['serving', 'triggering', 'realization', 'flow', 'assignment'];
const ACCESS_MODES = ['read', 'write', 'readwrite', 'access'] as const;
const INFLUENCE_STRENGTHS = ['+', '++', '-', '--'];

/** Share of relationships kept inside a cluster; the rest link areas. */
const INTRA_SHARE = 0.85;

/* ── Layout constants (16px grid) ───────────────────────────────────────── */
const ORIGIN = 48;
const COLS = 6;
const CELL_W = 160;
const CELL_H = 96;
const PAD = 16;
const HEADER = 32;
const BOX_GAP = 48;
const BOX_W = 2 * PAD + (COLS - 1) * CELL_W + DEFAULT_NODE_SIZE.w;
const CONTEXT_LIMIT = 8;

interface Triple {
  source: string;
  relationship: RelationshipTypeId;
  target: string;
  weight: number;
}

interface Cluster {
  index: number;
  topic: string;
  /** Member element ids in blueprint order (grouping excluded, junctions last). */
  members: string[];
  grouping?: string;
  /** Element ids by type, for random relationships (grouping and junctions excluded). */
  pool: Map<string, string[]>;
  slice: Map<string, Slice>;
  complete: boolean;
}

let tripleIndex: { from: Map<string, Triple[]>; to: Map<string, Triple[]> } | undefined;

/** Legal (source, relationship, target) triples among blueprint types, from the rules package. */
function triples(): { from: Map<string, Triple[]>; to: Map<string, Triple[]> } {
  if (tripleIndex) return tripleIndex;
  const types = [...new Set(BLUEPRINT.map(([t]) => t))].filter((t) => t !== 'grouping');
  const from = new Map<string, Triple[]>();
  const to = new Map<string, Triple[]>();
  for (const source of types) {
    for (const relationship of RELATIONSHIP_ORDER) {
      const base = REL_WEIGHT[relationship];
      if (!base) continue;
      for (const target of types) {
        if (!isDirect(source, relationship, target)) continue;
        const structural = relationship === 'composition' || relationship === 'aggregation';
        const triple = { source, relationship, target, weight: structural && source === target ? base * 0.3 : base };
        (from.get(source) ?? from.set(source, []).get(source)!).push(triple);
        (to.get(target) ?? to.set(target, []).get(target)!).push(triple);
      }
    }
  }
  tripleIndex = { from, to };
  return tripleIndex;
}

function isDirect(source: string, relationship: RelationshipTypeId, target: string): boolean {
  const check = checkRelationship(EDITION, source, relationship, target);
  return check.allowed && check.basis === 'direct' && check.status !== 'unresolved';
}

const pad = (n: number, width: number) => String(n).padStart(width, '0');

function sliceOf(type: string, ctx: DomainId | undefined): Slice {
  if (ctx === 'business' || ctx === 'application' || ctx === 'technology') return ctx;
  const domain = getEdition(EDITION).elementTypes.find((t) => t.id === type)?.domain;
  if (domain === 'business' || domain === 'application' || domain === 'technology') return domain;
  return 'motivation';
}

function nounFor(type: string, ctx: DomainId | undefined): string {
  const label = typeLabel(EDITION, type);
  if (!ctx) return label;
  const domainName = getEdition(EDITION).domains.find((d) => d.id === ctx)?.name ?? ctx;
  return `${domainName} ${label.toLowerCase()}`;
}

function propertiesFor(type: string, rng: Rng): Property[] {
  if (rng.chance(0.1)) return [];
  const cost = (): Property => ({ key: 'cost', value: String(rng.between(5, 250) * 1000), unit: 'EUR' });
  const availability = (): Property => ({ key: 'availability', value: rng.chance(0.05) ? 'n/a' : (99 + rng.int(100) / 100).toFixed(2), unit: '%' });
  switch (type) {
    case 'application-component':
      return [cost(), availability(), { key: 'owner', value: rng.pick(OWNERS) }, { key: 'lifecycle', value: rng.pick(LIFECYCLES) }];
    case 'node':
    case 'device':
    case 'system-software':
      return [cost(), availability()];
    case 'process':
      return [{ key: 'duration', value: String(rng.between(1, 48)), unit: 'h' }, { key: 'criticality', value: String(rng.between(1, 5)) }];
    case 'service':
      return [availability(), { key: 'users', value: String(rng.between(10, 50_000)), unit: 'users' }];
    case 'business-object':
    case 'data-object':
      return [{ key: 'classification', value: rng.pick(CLASSIFICATIONS) }];
    case 'work-package':
      return [cost(), { key: 'duration', value: String(rng.between(5, 120)), unit: 'd' }];
    case 'business-actor':
    case 'role':
      return [{ key: 'owner', value: rng.pick(OWNERS) }];
    default:
      return [];
  }
}

class Builder {
  readonly elements: Element[] = [];
  readonly relationships: Relationship[] = [];
  readonly clusters: Cluster[] = [];
  readonly clusterOf = new Map<string, number>();
  private readonly typeOf = new Map<string, string>();
  private readonly keys = new Set<string>();
  readonly degree = new Map<string, number>();

  constructor(readonly rng: Rng) {}

  addElement(element: Element, cluster?: number): string {
    this.elements.push(element);
    this.typeOf.set(element.id, element.type);
    if (cluster !== undefined) this.clusterOf.set(element.id, cluster);
    return element.id;
  }

  type(id: string): string {
    return this.typeOf.get(id)!;
  }

  /** Adds a relationship if it is new and legal; junction ends are checked by the caller. */
  relate(type: RelationshipTypeId, source: string, target: string): boolean {
    if (source === target) return false;
    const key = `${source}|${type}|${target}`;
    if (this.keys.has(key)) return false;
    const st = this.type(source);
    const tt = this.type(target);
    if (st !== JUNCTION_TYPE && tt !== JUNCTION_TYPE && !isDirect(st, type, tt)) return false;
    this.keys.add(key);
    const n = this.relationships.length + 1;
    const rng = this.rng;
    const labels = RELATIONSHIP_LABELS[type];
    const rel: Relationship = {
      id: `rel-${pad(n, 6)}`,
      type,
      source,
      target,
      name: labels && n % 7 === 0 ? rng.pick(labels) : '',
      documentation: n % 19 === 0 ? documentationText(`Relationship ${n}`, n) : '',
      properties: type === 'flow' && n % 3 === 0 ? [{ key: 'volume', value: String(rng.between(10, 90_000)), unit: 'msg/day' }] : [],
      provenance: { origin: 'example', createdAt: FIXED_TIME },
    };
    if (type === 'access') rel.accessMode = rng.pick(ACCESS_MODES);
    if (type === 'influence' && rng.chance(0.6)) rel.influenceStrength = rng.pick(INFLUENCE_STRENGTHS);
    this.relationships.push(rel);
    this.degree.set(source, (this.degree.get(source) ?? 0) + 1);
    this.degree.set(target, (this.degree.get(target) ?? 0) + 1);
    return true;
  }

  /** One random legal relationship from `source` to an element of `pool`. */
  relateFrom(source: string, pool: Map<string, string[]>): boolean {
    const options = (triples().from.get(this.type(source)) ?? []).filter((t) => pool.has(t.target));
    if (!options.length) return false;
    const t = this.rng.weighted(options, (o) => o.weight);
    const targets = pool.get(t.target)!;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.relate(t.relationship, source, this.rng.pick(targets))) return true;
    }
    return false;
  }

  /** One random legal relationship from an element of `pool` to `target`. */
  relateTo(target: string, pool: Map<string, string[]>): boolean {
    const options = (triples().to.get(this.type(target)) ?? []).filter((t) => pool.has(t.source));
    if (!options.length) return false;
    const t = this.rng.weighted(options, (o) => o.weight);
    const sources = pool.get(t.source)!;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.relate(t.relationship, this.rng.pick(sources), target)) return true;
    }
    return false;
  }
}

function topicOf(index: number): string {
  const base = TOPICS[index % TOPICS.length];
  return index < TOPICS.length ? base : `${base} ${Math.floor(index / TOPICS.length) + 1}`;
}

function buildElements(b: Builder, profile: FixtureProfile): { plateaus: string[]; locations: string[] } {
  const approxClusters = Math.max(1, Math.ceil((profile.elements - 3) / CLUSTER_SIZE));
  const locationCount = Math.max(1, Math.ceil(approxClusters / 10));
  let remaining = profile.elements - 2 - locationCount;
  const rng = b.rng;
  let global = 0;
  const describe = (e: Element, subject: string) => {
    global += 1;
    if (global % 97 === 5) e.documentation = documentationText(subject, global, 12);
    else if (global % 3 === 0) e.documentation = documentationText(subject, global);
  };

  const totals = new Map<string, number>();
  for (const [type, ctx] of BLUEPRINT) totals.set(nounFor(type, ctx), (totals.get(nounFor(type, ctx)) ?? 0) + 1);

  for (let c = 0; remaining > 0; c++) {
    const topic = topicOf(c);
    const cluster: Cluster = { index: c, topic, members: [], pool: new Map(), slice: new Map(), complete: false };
    b.clusters.push(cluster);
    const seen = new Map<string, number>();
    for (const [type, ctx] of BLUEPRINT) {
      if (remaining === 0) break;
      remaining -= 1;
      const id = `el-${pad(b.elements.length + 1, 5)}`;
      if (type === 'grouping') {
        cluster.grouping = b.addElement({ id, type, name: `${topic} · Area`, documentation: documentationText(`${topic} area`, c), properties: [] }, c);
        continue;
      }
      const noun = nounFor(type, ctx);
      const k = (seen.get(noun) ?? 0) + 1;
      seen.set(noun, k);
      let name = `${topic} · ${noun}${(totals.get(noun) ?? 0) > 1 ? ` ${k}` : ''}`;
      const n = b.elements.length + 1;
      if (n === 17) name = `${name} — ${VERY_LONG_LABEL}`.slice(0, 500);
      else if (n % 29 === 13) name = `${name} — ${LONG_TAILS[n % LONG_TAILS.length]}`;
      const element: Element = { id, type, name, documentation: '', properties: propertiesFor(type, rng), ...(ctx ? { domainContext: ctx } : {}) };
      describe(element, name);
      b.addElement(element, c);
      cluster.members.push(id);
      cluster.slice.set(id, sliceOf(type, ctx));
      (cluster.pool.get(type) ?? cluster.pool.set(type, []).get(type)!).push(id);
    }
    cluster.complete = cluster.members.length === BLUEPRINT.length - 1;
    if (cluster.complete && remaining > 0 && addJunction(b, cluster)) remaining -= 1;
  }

  const plateaus = [
    b.addElement({ id: 'el-plateau-baseline', type: 'plateau', name: 'Baseline 2026', documentation: documentationText('Baseline', 1), properties: [] }),
    b.addElement({ id: 'el-plateau-target', type: 'plateau', name: 'Target 2028 — 目標アーキテクチャ', documentation: documentationText('Target', 2), properties: [] }),
  ];
  const locations: string[] = [];
  for (let i = 0; i < locationCount; i++) {
    const site = SITES[i % SITES.length];
    locations.push(b.addElement({ id: `el-location-${pad(i + 1, 3)}`, type: 'location', name: i < SITES.length ? site : `${site} ${Math.floor(i / SITES.length) + 1}`, documentation: '', properties: [] }));
  }
  return { plateaus, locations };
}

/**
 * Adds an and/or junction with two sources and two targets of one relationship type, legal
 * across the junction for every source-target pair (checked with the rules package).
 */
function addJunction(b: Builder, cluster: Cluster): boolean {
  const types = [...cluster.pool.keys()].sort();
  const offset = b.rng.int(types.length);
  for (const rel of JUNCTION_RELATIONSHIPS) {
    for (let i = 0; i < types.length; i++) {
      const st = types[(i + offset) % types.length];
      const sources = cluster.pool.get(st)!;
      if (sources.length < 2 || !checkRelationship(EDITION, st, rel, JUNCTION_TYPE).allowed) continue;
      for (const tt of types) {
        if (tt === st || !isDirect(st, rel, tt) || !checkRelationship(EDITION, JUNCTION_TYPE, rel, tt).allowed) continue;
        const targets = cluster.pool.get(tt)!.slice(0, 2);
        const id = `el-${pad(b.elements.length + 1, 5)}`;
        b.addElement({ id, type: JUNCTION_TYPE, name: '', documentation: '', properties: [], junctionType: cluster.index % 2 === 0 ? 'and' : 'or' }, cluster.index);
        cluster.members.push(id);
        cluster.slice.set(id, cluster.slice.get(sources[0])!);
        for (const s of sources.slice(0, 2)) b.relate(rel, s, id);
        for (const t of targets) b.relate(rel, id, t);
        return true;
      }
    }
  }
  return false;
}

function buildRelationships(b: Builder, profile: FixtureProfile, plateaus: string[], locations: string[]): void {
  const rng = b.rng;
  const target = profile.relationships;
  const complete = b.clusters.filter((c) => c.complete);

  for (const c of complete) {
    // Nesting: the area grouping aggregates its key elements (drawn as a container in views).
    for (const type of ['business-actor', 'application-component', 'node', 'capability']) {
      const id = c.pool.get(type)?.[0];
      if (id && c.grouping) b.relate('aggregation', c.grouping, id);
    }
    // A triggering cycle of three business processes.
    const procs = (c.pool.get('process') ?? []).filter((id) => c.slice.get(id) === 'business');
    if (procs.length >= 3) for (let i = 0; i < 3; i++) b.relate('triggering', procs[i], procs[(i + 1) % 3]);
  }

  // Architecture states: plateaus compose a sample of core and strategy elements; Baseline precedes Target.
  const members = Math.min(150, Math.max(3, Math.round(profile.elements * 0.03)));
  const eligible = b.elements.filter((e) => b.clusterOf.has(e.id) && e.type !== JUNCTION_TYPE && isDirect('plateau', 'composition', e.type));
  const baseline: string[] = [];
  for (let i = 0; i < members && eligible.length; i++) {
    const id = rng.pick(eligible).id;
    if (b.relate('composition', plateaus[0], id)) baseline.push(id);
  }
  for (let i = 0; i < members && eligible.length; i++) {
    const id = i % 2 === 0 && baseline.length ? rng.pick(baseline) : rng.pick(eligible).id;
    b.relate('composition', plateaus[1], id);
  }
  b.relate('triggering', plateaus[0], plateaus[1]);

  // Locations aggregate the actors and nodes of ten areas each.
  locations.forEach((loc, i) => {
    for (const c of b.clusters.slice(i * 10, i * 10 + 10)) {
      for (const type of ['business-actor', 'node']) {
        const id = c.pool.get(type)?.[0];
        if (id) b.relate('aggregation', loc, id);
      }
    }
  });

  // Every area element takes part in at least one relationship.
  for (const c of b.clusters) {
    for (const id of c.members) {
      if (b.degree.get(id) || b.type(id) === JUNCTION_TYPE) continue;
      if (!b.relateFrom(id, c.pool) && !b.relateTo(id, c.pool)) {
        const other = b.clusters[(c.index + 1) % b.clusters.length].pool;
        if (!b.relateFrom(id, other)) b.relateTo(id, other);
      }
    }
  }

  const areaElements = b.clusters.flatMap((c) => c.members.filter((id) => b.type(id) !== JUNCTION_TYPE));
  const intraTarget = Math.round(target * INTRA_SHARE);
  let attempts = target * 30;
  while (b.relationships.length < intraTarget && attempts-- > 0) {
    const id = rng.pick(areaElements);
    b.relateFrom(id, b.clusters[b.clusterOf.get(id)!].pool);
  }
  const n = b.clusters.length;
  while (b.relationships.length < target && attempts-- > 0) {
    const id = rng.pick(areaElements);
    const c = b.clusterOf.get(id)!;
    const roll = rng.next();
    const other = roll < 0.5 ? (c + (rng.chance(0.5) ? 1 : n - 1)) % n : roll < 0.75 ? 0 : rng.int(n);
    b.relateFrom(id, b.clusters[other].pool);
  }
}

interface ViewPlan {
  name: string;
  clusters: Cluster[];
  slice?: Slice;
}

const SLICE_NAMES: Record<Slice, string> = {
  application: 'application cooperation',
  motivation: 'motivation and strategy',
  technology: 'technology usage',
  business: 'business processes',
};

function planViews(b: Builder, profile: FixtureProfile): ViewPlan[] {
  const areas = b.clusters.filter((c) => c.members.length >= 10);
  const plans: ViewPlan[] = [];
  let next = 0;
  if (profile.largeViewNodes && areas.length > 1) {
    let nodes = 0;
    const taken: Cluster[] = [];
    while (nodes < profile.largeViewNodes && next < areas.length) {
      taken.push(areas[next]);
      nodes += areas[next].members.length + 1;
      next += 1;
    }
    plans.push({ name: `Landscape — ${taken.length} areas`, clusters: taken });
  }
  for (; next < areas.length && plans.length < profile.views; next++) plans.push({ name: `${areas[next].topic} — overview`, clusters: [areas[next]] });
  for (let s = 0; plans.length < profile.views && areas.length; s++) {
    const slice = FIXTURE_SLICES[s % FIXTURE_SLICES.length];
    const area = areas[Math.floor(s / FIXTURE_SLICES.length) % areas.length];
    plans.push({ name: `${area.topic} — ${SLICE_NAMES[slice]}`, clusters: [area], slice });
  }
  return plans;
}

function buildViews(b: Builder, plans: ViewPlan[]): View[] {
  const byId = new Map(b.elements.map((e) => [e.id, e]));
  const adjacent = new Map<string, Relationship[]>();
  for (const r of b.relationships) {
    for (const end of [r.source, r.target]) (adjacent.get(end) ?? adjacent.set(end, []).get(end)!).push(r);
  }

  return plans.map((plan, v) => {
    const viewId = `view-${pad(v + 1, 3)}`;
    const nodes: ViewNode[] = [];
    const first = new Map<string, ViewNode>();
    const container = new Map<string, string>();
    const boxOf = new Map<string, number>();
    const add = (conceptId: string, x: number, y: number, w: number, h: number, box: number): ViewNode => {
      const node: ViewNode = { id: `${viewId}-n${pad(nodes.length + 1, 4)}`, conceptId, x, y, w, h, variant: 'box', locked: false };
      nodes.push(node);
      if (!first.has(conceptId)) first.set(conceptId, node);
      boxOf.set(node.id, box);
      return node;
    };

    // Area boxes in rows; the grouping is the container of the area's nodes.
    const perRow = Math.max(1, Math.ceil(Math.sqrt(plan.clusters.length)));
    let y = ORIGIN;
    let rowBottom = ORIGIN;
    plan.clusters.forEach((c, i) => {
      if (i > 0 && i % perRow === 0) y = rowBottom + BOX_GAP;
      const x = ORIGIN + (i % perRow) * (BOX_W + BOX_GAP);
      const shown = c.members.filter((id) => !plan.slice || c.slice.get(id) === plan.slice);
      const rows = Math.max(1, Math.ceil(shown.length / COLS));
      const h = HEADER + (rows - 1) * CELL_H + DEFAULT_NODE_SIZE.h + PAD;
      if (c.grouping) {
        add(c.grouping, x, y, BOX_W, h, i);
        for (const id of shown) container.set(id, c.grouping);
      }
      shown.forEach((id, k) => {
        const cx = x + PAD + (k % COLS) * CELL_W;
        const cy = y + HEADER + Math.floor(k / COLS) * CELL_H;
        if (b.type(id) === JUNCTION_TYPE) {
          add(id, cx + (DEFAULT_NODE_SIZE.w - JUNCTION_NODE_SIZE.w) / 2, cy + 20, JUNCTION_NODE_SIZE.w, JUNCTION_NODE_SIZE.h, i);
        } else add(id, cx, cy, DEFAULT_NODE_SIZE.w, DEFAULT_NODE_SIZE.h, i);
      });
      rowBottom = Math.max(rowBottom, y + h);
    });

    // Context row: related elements from elsewhere (cross-view reuse) and a repeated occurrence.
    const context: string[] = [];
    for (const id of [...first.keys()]) {
      for (const r of adjacent.get(id) ?? []) {
        const other = r.source === id ? r.target : r.source;
        if (context.length >= CONTEXT_LIMIT) break;
        if (!first.has(other) && !context.includes(other) && byId.get(other)?.type !== 'grouping' && byId.get(other)?.type !== JUNCTION_TYPE) context.push(other);
      }
    }
    const repeated = plan.clusters[0].pool.get('business-actor')?.[0];
    if (repeated && first.has(repeated)) context.push(repeated);
    const contextY = rowBottom + BOX_GAP;
    context.forEach((id, k) => add(id, ORIGIN + PAD + k * CELL_W, contextY, DEFAULT_NODE_SIZE.w, DEFAULT_NODE_SIZE.h, -1));

    const connections: ViewConnection[] = [];
    for (const r of b.relationships) {
      const s = first.get(r.source);
      const t = first.get(r.target);
      if (!s || !t || container.get(r.target) === r.source) continue;
      const bendpoints = boxOf.get(s.id) !== boxOf.get(t.id) && connections.length % 3 === 0 ? [{ x: s.x + s.w / 2, y: t.y + t.h / 2 }] : [];
      connections.push({ id: `${viewId}-c${pad(connections.length + 1, 5)}`, relationshipId: r.id, sourceNodeId: s.id, targetNodeId: t.id, bendpoints });
    }

    return {
      id: viewId,
      name: plan.name,
      kind: 'manual',
      documentation: v % 2 === 0 ? documentationText(plan.name, v) : '',
      nodes,
      connections,
    };
  });
}

export interface GenerateOptions {
  seed?: number;
}

/** Generate a fixture project. The result is already in canonical form (parseProject returns an equal project). */
export function generateFixture(profile: FixtureProfileId | FixtureProfile, opts: GenerateOptions = {}): Project {
  const p = typeof profile === 'string' ? FIXTURE_PROFILES[profile] : profile;
  if (!p) throw new Error(`Unknown fixture profile ${String(profile)}.`);
  const seed = opts.seed ?? DEFAULT_FIXTURE_SEED;
  const b = new Builder(createRng(seed));
  const { plateaus, locations } = buildElements(b, p);
  buildRelationships(b, p, plateaus, locations);
  const views = buildViews(b, planViews(b, p));

  const first = b.clusters[0];
  const second = b.clusters[Math.min(1, b.clusters.length - 1)];
  const seeds = [first.pool.get('node')?.[0], second.pool.get('application-component')?.[0]].filter((id): id is string => Boolean(id));
  const scenarios: Scenario[] = [
    {
      id: 'scn-fixture-outage',
      name: 'Core platform outage',
      type: 'impact-propagation',
      parameters: {
        seeds: seeds.map((elementId) => ({ elementId, time: 0 })),
        policyId: 'enterarch-impact-v1',
        delays: { serving: { kind: 'uniform', min: 0.5, max: 2 }, realization: { kind: 'fixed', value: 0.5 } },
        resilient: first.pool.get('device')?.slice(0, 1) ?? [],
        maxTime: 10_000,
        maxEvents: 200_000,
        seed: 7,
        timeUnit: 'h',
      },
      createdAt: FIXED_TIME,
    },
  ];
  const generatedViews: GeneratedView[] = seeds.length
    ? [
        {
          id: 'gv-fixture-impact',
          name: 'Downstream of the core node',
          documentation: '',
          query: { useDomainContext: true, focus: { elementIds: [seeds[0]], direction: 'downstream', depth: 3 } },
          layout: { kind: 'domain-bands', orientation: 'vertical', gapX: 40, gapY: 60, maxPerRow: 6 },
        },
      ]
    : [];

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: `fixture-${p.id.toLowerCase()}-${seed}`,
    name: `EnterArch fixture ${p.id} (seed ${seed})`,
    description: `Generated ${p.id} fixture: ${p.description} Original synthetic content; deterministic for the seed.`,
    edition: EDITION,
    rulesRevision: RULES_REVISION,
    notationRevision: NOTATION_REVISION,
    inventoryRevision: ARCHIMATE_4.revision,
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    revision: 1,
    elements: Object.fromEntries(b.elements.map((e) => [e.id, e])),
    relationships: Object.fromEntries(b.relationships.map((r) => [r.id, r])),
    views,
    generatedViews,
    scenarios,
    workspace: { lastViewId: views[0]?.id, guidanceMode: 'standard' },
  };
}

export interface FixtureStats {
  elements: number;
  relationships: number;
  junctions: number;
  views: number;
  nodes: number;
  connections: number;
  largestView: { id: string; name: string; nodes: number; connections: number } | null;
  /** Elements shown in more than one view. */
  reusedAcrossViews: number;
}

/** Counts for reports and tests. */
export function fixtureStats(project: Project): FixtureStats {
  const viewsOf = new Map<string, Set<string>>();
  let largest: View | null = null;
  for (const v of project.views) {
    if (!largest || v.nodes.length > largest.nodes.length) largest = v;
    for (const n of v.nodes) (viewsOf.get(n.conceptId) ?? viewsOf.set(n.conceptId, new Set()).get(n.conceptId)!).add(v.id);
  }
  return {
    elements: Object.keys(project.elements).length,
    relationships: Object.keys(project.relationships).length,
    junctions: Object.values(project.elements).filter((e) => e.type === JUNCTION_TYPE).length,
    views: project.views.length,
    nodes: project.views.reduce((n, v) => n + v.nodes.length, 0),
    connections: project.views.reduce((n, v) => n + v.connections.length, 0),
    largestView: largest ? { id: largest.id, name: largest.name, nodes: largest.nodes.length, connections: largest.connections.length } : null,
    reusedAcrossViews: [...viewsOf.values()].filter((s) => s.size > 1).length,
  };
}

/** The view with the most nodes (first on ties). */
export function largestView(project: Project): View {
  let best = project.views[0];
  for (const v of project.views) if (v.nodes.length > best.nodes.length) best = v;
  return best;
}
