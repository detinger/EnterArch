import {
  ARCHIMATE_32_TYPES,
  DEFAULT_NODE_SIZE,
  DomainIdSchema,
  JUNCTION_TYPE,
  MAPPING_32_TO_4,
  ProjectSchema,
  RelationshipTypeIdSchema,
  createProject,
  elementType,
  typeLabel,
  type DomainId,
  type Element,
  type EditionMappingEntry,
  type Project,
  type Property,
  type Relationship,
  type RelationshipTypeId,
  type View,
  type ViewConnection,
  type ViewNode,
} from '@enterarch/archimate-core';
import { allowedRelationships, checkRelationship, validateProject } from '@enterarch/archimate-rules';
import { EXCHANGE_FORMAT_NAME } from './exchange.ts';
import { SPECIALIZATION_PROPERTY_ID } from './export3.ts';
import type {
  ElementAction,
  ElementPlanItem,
  ExchangeElement,
  ExchangeModel,
  ExchangeNode,
  ExchangeRelationship,
  ExchangeView,
  ImportIssue,
  LangString,
  MigrationDecisions,
  MigrationOutcome,
  MigrationPlan,
  RelationshipAction,
  RelationshipPlanItem,
  ViewPlanItem,
} from './types.ts';
import { EXCHANGE_RELATIONSHIP_CONNECTION_TYPES, isExchangeElementType, isExchangeRelationshipType, pascalToKebab } from './vocabulary.ts';

/**
 * ArchiMate 3.x → 4 migration (PLAN.md 2.2): preview (planMigration), review (decisions keyed
 * by element or relationship id) and destination validation (applyMigration returns
 * validateProject diagnostics). Pure and deterministic: the same model, plan, decisions and
 * options always produce the same project.
 */

const EDITION = 'archimate-4' as const;

export const MIGRATION_CONVENTIONS: string[] = [
  'Element types are mapped with EnterArch’s provisional ArchiMate 3.2 → 4 table, which follows the publisher’s public change list. Merged and moved types become Common Domain types and keep their former layer as the domain context.',
  'Types removed in ArchiMate 4 (the three interactions, Contract, Representation, Constraint and Gap) need a decision. The first suggested replacement is proposed, and a converted element keeps its 3.x type name as its specialization.',
  'Element types this importer does not recognise are dropped unless you choose a type for them.',
  'A relationship keeps its type when EnterArch’s provisional ArchiMate 4 rules still allow it between the migrated types. Otherwise Association is proposed and the relationship needs a decision.',
  'A relationship whose source or target is dropped is dropped too, and so is every view connection that shows it.',
  'Identifiers from the file are kept. A missing, duplicated or unsafe identifier is replaced by a predictable one, and the replacement is listed in the losses.',
  'Names, documentation and property values use the English (xml:lang “en”) text when there is one, otherwise the first text. Other languages are listed in the losses.',
  'Properties become key/value pairs named after their property definition. Property data types are not carried over.',
  'The exchange format measures node positions from the top-left corner of the diagram, so nested nodes are moved to the top level at the same position. Nesting is not turned into relationships.',
  'Labels (notes), containers (visual groups), line connections, styles, organizations (folders), viewpoints and other preserved XML are not carried into the ArchiMate 4 project. A 3.x Grouping element stays a Grouping.',
  'Access type, association direction and influence modifier are carried over. An access relationship without an access type is read as plain access, the exchange-format default.',
  'The ArchiMate 4 project must pass validation with no errors before it can be committed. The original file is not changed.',
];

/* ── Type mapping ─────────────────────────────────────────────────────── */

const TYPE32 = new Map(ARCHIMATE_32_TYPES.map((t) => [t.id, t]));
const MAP32 = new Map<string, EditionMappingEntry>(MAPPING_32_TO_4.map((m) => [m.from, m]));

const convert = (to: string, domainContext?: DomainId): ElementAction => (domainContext ? { action: 'convert', to, domainContext } : { action: 'convert', to });
const DROP: ElementAction = { action: 'drop' };

/** Concrete replacements for types removed in ArchiMate 4 (first entry is proposed). */
const REMOVED_REPLACEMENTS: Record<string, ElementAction[]> = {
  'business-interaction': [convert('process', 'business'), convert('function', 'business'), DROP],
  'application-interaction': [convert('process', 'application'), convert('function', 'application'), DROP],
  'technology-interaction': [convert('process', 'technology'), convert('function', 'technology'), DROP],
  constraint: [convert('requirement'), DROP],
  contract: [convert('business-object'), DROP],
  representation: [convert('material'), convert('data-object'), convert('artifact'), DROP],
  gap: [convert('assessment'), convert('deliverable'), DROP],
};

const REMOVED_NOTES: Record<string, string> = {
  'business-interaction': 'Assign the process from a Collaboration that aggregates at least two participants.',
  'application-interaction': 'Assign the process from a Collaboration that aggregates at least two participants.',
  'technology-interaction': 'Assign the process from a Collaboration that aggregates at least two participants.',
  representation: 'Choose Material for a physical form, or Data Object or Artifact for a digital one.',
  gap: 'Dropping it is also reasonable when the plateaus already say enough.',
};

const REL_TYPES = new Map<string, RelationshipTypeId>(RelationshipTypeIdSchema.options.map((t) => [t.charAt(0).toUpperCase() + t.slice(1), t]));

interface SourceType {
  /** 3.x id (kebab case) or the raw xsi:type. */
  from: string;
  known: boolean;
  junction?: 'and' | 'or';
}

function sourceType(xsiType: string): SourceType {
  if (xsiType === 'AndJunction') return { from: 'and-junction', known: true, junction: 'and' };
  if (xsiType === 'OrJunction') return { from: 'or-junction', known: true, junction: 'or' };
  if (isExchangeElementType(xsiType)) {
    const id = pascalToKebab(xsiType);
    if (TYPE32.has(id)) return { from: id, known: true };
  }
  return { from: xsiType, known: false };
}

const label4 = (t: string) => (t === 'relationship' ? 'a relationship' : typeLabel(EDITION, t));
const label32 = (from: string) => TYPE32.get(from)?.name ?? from;

function actionLabel(a: ElementAction): string {
  if (a.action === 'drop') return 'drop it';
  return `${typeLabel(EDITION, a.to)}${a.domainContext ? ` (${a.domainContext} context)` : ''}`;
}

/* ── Text ─────────────────────────────────────────────────────────────── */

function pickLang(list: LangString[]): LangString | undefined {
  if (!list.length) return undefined;
  const lang = (s: LangString) => (s.lang ?? '').toLowerCase();
  return list.find((s) => lang(s) === 'en') ?? list.find((s) => lang(s).startsWith('en-')) ?? list[0];
}

const preferred = (list: LangString[]): string => pickLang(list)?.value ?? '';

/* ── Planning ─────────────────────────────────────────────────────────── */

function planElement(e: ExchangeElement): ElementPlanItem {
  const st = sourceType(e.type);
  const name = preferred(e.names);
  const base = { id: e.identifier, name, from: st.from };
  if (st.junction) {
    return {
      ...base,
      mapping: 'same',
      proposed: convert(JUNCTION_TYPE),
      alternatives: [DROP],
      needsDecision: false,
      reason: `${st.junction === 'and' ? 'And' : 'Or'} junction is kept as a junction. Junction rules are unresolved for ArchiMate 4: public sources do not describe them.`,
    };
  }
  if (!st.known) {
    return {
      ...base,
      mapping: 'unknown',
      proposed: DROP,
      alternatives: [],
      needsDecision: true,
      reason: `“${e.type}” is not an ArchiMate 3.x element type known to this importer. It is dropped unless you choose a type.`,
    };
  }
  const m = MAP32.get(st.from);
  if (!m) {
    return { ...base, mapping: 'unknown', proposed: DROP, alternatives: [], needsDecision: true, reason: `${label32(st.from)} has no ArchiMate 4 mapping in this build. It is dropped unless you choose a type.` };
  }
  switch (m.kind) {
    case 'same':
      return { ...base, mapping: 'same', proposed: convert(m.to!), alternatives: [DROP], needsDecision: false, reason: `${label32(st.from)} exists unchanged in ArchiMate 4.` };
    case 'merged':
      return {
        ...base,
        mapping: 'merged',
        proposed: convert(m.to!, m.domainContext),
        alternatives: [DROP],
        needsDecision: false,
        reason: `${label32(st.from)} is merged into the Common Domain type ${typeLabel(EDITION, m.to!)}; the element keeps the ${m.domainContext} domain context.`,
      };
    case 'moved':
      return {
        ...base,
        mapping: 'moved',
        proposed: convert(m.to!, m.domainContext),
        alternatives: [DROP],
        needsDecision: false,
        reason: `${label32(st.from)} moves to the Common Domain in ArchiMate 4; the element keeps the ${m.domainContext} domain context.`,
      };
    case 'removed': {
      const options = REMOVED_REPLACEMENTS[st.from] ?? [DROP];
      const [proposed, ...alternatives] = options;
      const note = REMOVED_NOTES[st.from];
      return {
        ...base,
        mapping: 'removed',
        proposed,
        alternatives,
        needsDecision: true,
        reason: `${label32(st.from)} is removed in ArchiMate 4. Suggested replacement: ${m.suggestion ?? 'none recorded.'} Proposed: ${actionLabel(proposed)}.${note ? ` ${note}` : ''}`,
      };
    }
  }
}

interface ElementFinal {
  type: string;
  domainContext?: DomainId;
}

const finalOf = (a: ElementAction): ElementFinal | null => (a.action === 'drop' ? null : { type: a.to, ...(a.domainContext ? { domainContext: a.domainContext } : {}) });

function isElementAction(a: unknown): a is ElementAction {
  if (!a || typeof a !== 'object') return false;
  const x = a as { action?: unknown; to?: unknown; domainContext?: unknown };
  if (x.action === 'drop') return true;
  if (x.action !== 'convert' || typeof x.to !== 'string') return false;
  if (x.to !== JUNCTION_TYPE && !elementType(EDITION, x.to)) return false;
  return x.domainContext === undefined || DomainIdSchema.safeParse(x.domainContext).success;
}

function isRelationshipAction(a: unknown): a is RelationshipAction {
  if (!a || typeof a !== 'object') return false;
  const x = a as { action?: unknown; to?: unknown };
  if (x.action === 'drop' || x.action === 'keep') return true;
  return x.action === 'convert' && RelationshipTypeIdSchema.safeParse(x.to).success;
}

interface RelationshipEvaluation {
  items: RelationshipPlanItem[];
  /** Effective outcome per relationship id (first occurrence): type, or null when dropped. */
  outcome: Map<string, { type: RelationshipTypeId | null; decided: boolean; decisionIgnored?: string }>;
}

/**
 * Classifies every relationship against the migrated element types. Shared by planning
 * (proposed element actions) and applying (decided element actions), so that the plan and
 * the result agree whenever the decisions equal the proposals.
 */
function evaluateRelationships(
  model: ExchangeModel,
  elementFinal: Map<string, ElementFinal | null>,
  decisions: MigrationDecisions = {},
): RelationshipEvaluation {
  const rels = new Map<string, ExchangeRelationship>();
  for (const r of model.relationships) if (!rels.has(r.identifier)) rels.set(r.identifier, r);
  const items = new Map<string, RelationshipPlanItem>();
  const decisionOf = (id: string): RelationshipAction | undefined => {
    const d = Object.hasOwn(decisions, id) ? decisions[id] : undefined;
    return isRelationshipAction(d) ? d : undefined;
  };

  // 1. Base status from the type.
  for (const r of rels.values()) {
    const mapped = isExchangeRelationshipType(r.type) ? REL_TYPES.get(r.type) : undefined;
    const base = { id: r.identifier, type: r.type, source: r.source, target: r.target };
    items.set(
      r.identifier,
      mapped
        ? { ...base, status: 'kept', proposed: { action: 'keep' }, alternatives: [{ action: 'drop' }], needsDecision: false, reason: '' }
        : {
            ...base,
            status: 'unknown-type',
            proposed: { action: 'drop' },
            alternatives: [{ action: 'convert', to: 'association' }],
            needsDecision: true,
            reason: `“${r.type}” is not an ArchiMate 3.x relationship type. It is dropped unless you choose a type.`,
          },
    );
  }
  const effective = (id: string): RelationshipAction => decisionOf(id) ?? items.get(id)!.proposed;

  // 2. Cascade: relationships whose ends are dropped or missing.
  const dropped = new Set<string>([...rels.keys()].filter((id) => effective(id).action === 'drop'));
  const endDropped = new Map<string, string>();
  const alive = (id: string): boolean => {
    if (elementFinal.has(id)) return elementFinal.get(id) !== null;
    if (rels.has(id)) return !dropped.has(id);
    return false;
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (const r of rels.values()) {
      if (endDropped.has(r.identifier)) continue;
      const dead = !alive(r.source) ? r.source : !alive(r.target) ? r.target : null;
      if (dead === null) continue;
      const side = dead === r.source ? 'source' : 'target';
      const why = elementFinal.has(dead) || rels.has(dead) ? `Its ${side} ${dead} is dropped` : `Its ${side} ${dead} is not in the file`;
      endDropped.set(r.identifier, `${why}, so the relationship cannot be kept.`);
      dropped.add(r.identifier);
      changed = true;
    }
  }
  for (const [id, reason] of endDropped) {
    const it = items.get(id)!;
    items.set(id, { ...it, status: 'end-dropped', proposed: { action: 'drop' }, alternatives: [], needsDecision: false, reason });
  }

  // 3. Legality of each remaining relationship between the migrated types.
  const typeOfEnd = (id: string): string => (elementFinal.has(id) ? elementFinal.get(id)!.type : 'relationship');
  const invalidate = (id: string, why: string, st: string, tt: string) => {
    const it = items.get(id)!;
    const mapped = REL_TYPES.get(it.type)!;
    const others =
      st === 'relationship' || tt === 'relationship'
        ? []
        : allowedRelationships(EDITION, st, tt).filter((t) => t !== 'association' && t !== mapped);
    items.set(id, {
      ...it,
      status: 'invalid-after-migration',
      proposed: { action: 'convert', to: 'association' },
      alternatives: [...others.map((to): RelationshipAction => ({ action: 'convert', to })), { action: 'drop' }],
      needsDecision: true,
      reason: `${why} Proposed: change it to Association, or choose another type or drop it.`,
    });
  };
  for (const r of rels.values()) {
    const it = items.get(r.identifier)!;
    if (it.status !== 'kept') continue;
    const mapped = REL_TYPES.get(r.type)!;
    const st = typeOfEnd(r.source);
    const tt = typeOfEnd(r.target);
    if (st === 'relationship' || tt === 'relationship') {
      if (mapped === 'association' || mapped === 'aggregation' || mapped === 'composition') {
        items.set(r.identifier, { ...it, reason: `${typeLabel(EDITION, mapped)} to or from a relationship is kept.` });
      } else {
        invalidate(r.identifier, `${typeLabel(EDITION, mapped)} to or from a relationship is not supported in ArchiMate 4 in this build.`, st, tt);
      }
      continue;
    }
    const check = checkRelationship(EDITION, st, mapped, tt);
    if (check.allowed) {
      items.set(r.identifier, { ...it, reason: `${typeLabel(EDITION, mapped)} from ${label4(st)} to ${label4(tt)} is still allowed after migration.` });
    } else {
      invalidate(r.identifier, check.reason, st, tt);
    }
  }

  // 4. Junctions: relationships through a junction (or chain of junctions) must share one type
  //    and be allowed between the non-junction ends.
  const isJunction = (id: string) => elementFinal.get(id)?.type === JUNCTION_TYPE;
  const live = [...rels.values()].filter((r) => !dropped.has(r.identifier));
  const group = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (group.get(root) !== root) root = group.get(root)!;
    return root;
  };
  for (const [id, f] of elementFinal) if (f?.type === JUNCTION_TYPE) group.set(id, id);
  for (const r of live) if (isJunction(r.source) && isJunction(r.target)) group.set(find(r.source), find(r.target));
  const incident = new Map<string, ExchangeRelationship[]>();
  for (const r of live) {
    const g = isJunction(r.source) ? find(r.source) : isJunction(r.target) ? find(r.target) : null;
    if (!g) continue;
    const list = incident.get(g);
    if (list) list.push(r);
    else incident.set(g, [r]);
  }
  for (const [, list] of [...incident].sort(([a], [b]) => a.localeCompare(b))) {
    const typeAfter = (r: ExchangeRelationship): RelationshipTypeId | null => {
      const d = decisionOf(r.identifier);
      if (d?.action === 'convert') return d.to;
      return REL_TYPES.get(r.type) ?? null;
    };
    const types = new Set(list.map(typeAfter));
    let problem: string | null = null;
    if (types.size > 1) problem = 'Relationships through this junction would mix types.';
    else {
      const t = [...types][0];
      const ins = list.filter((r) => !isJunction(r.source) && isJunction(r.target)).map((r) => typeOfEnd(r.source));
      const outs = list.filter((r) => isJunction(r.source) && !isJunction(r.target)).map((r) => typeOfEnd(r.target));
      outer: for (const s of ins) {
        for (const o of outs) {
          if (!t || s === 'relationship' || o === 'relationship') continue;
          const check = checkRelationship(EDITION, s, t, o);
          if (!check.allowed) {
            problem = `Through the junction, ${check.reason}`;
            break outer;
          }
        }
      }
    }
    if (!problem) continue;
    for (const r of list) {
      const it = items.get(r.identifier)!;
      if (it.status === 'kept') invalidate(r.identifier, problem, typeOfEnd(r.source), typeOfEnd(r.target));
    }
  }

  // 5. Effective outcome.
  const outcome: RelationshipEvaluation['outcome'] = new Map();
  for (const r of rels.values()) {
    const it = items.get(r.identifier)!;
    const d = decisionOf(r.identifier);
    if (it.status === 'end-dropped') {
      outcome.set(r.identifier, {
        type: null,
        decided: false,
        ...(d && d.action !== 'drop' ? { decisionIgnored: 'its source or target is dropped' } : {}),
      });
      continue;
    }
    const action = d ?? it.proposed;
    if (action.action === 'drop') outcome.set(r.identifier, { type: null, decided: Boolean(d) });
    else if (action.action === 'convert') outcome.set(r.identifier, { type: action.to, decided: Boolean(d) });
    else {
      const mapped = REL_TYPES.get(r.type);
      outcome.set(r.identifier, mapped ? { type: mapped, decided: Boolean(d) } : { type: null, decided: false, decisionIgnored: 'its type is unknown, so it cannot be kept as is' });
    }
  }
  return { items: [...items.values()], outcome };
}

/* ── Views ────────────────────────────────────────────────────────────── */

interface FlatNode {
  node: ExchangeNode;
  depth: number;
}

function flatten(nodes: ExchangeNode[], depth = 0, out: FlatNode[] = []): FlatNode[] {
  for (const n of nodes) {
    out.push({ node: n, depth });
    flatten(n.nodes, depth + 1, out);
  }
  return out;
}

interface ViewEvaluation {
  item: ViewPlanItem;
  nodes: ExchangeNode[];
  connections: ExchangeView['connections'];
  counts: { labels: number; containers: number; orphanNodes: number; styled: number; lines: number; brokenConnections: number; nodeLabels: number };
}

function evaluateView(
  v: ExchangeView,
  elementFinal: Map<string, ElementFinal | null>,
  rels: Map<string, ExchangeRelationship>,
  relOutcome: RelationshipEvaluation['outcome'],
): ViewEvaluation {
  const flat = flatten(v.nodes);
  const counts = { labels: 0, containers: 0, orphanNodes: 0, styled: 0, lines: 0, brokenConnections: 0, nodeLabels: 0 };
  const kept: ExchangeNode[] = [];
  const keptIds = new Map<string, ExchangeNode>();
  let nested = 0;
  let groupings = 0;
  for (const { node, depth } of flat) {
    if (node.styleXml) counts.styled += 1;
    const ok = node.type === 'Element' && node.elementRef !== undefined && Boolean(elementFinal.get(node.elementRef));
    if (!ok) {
      if (node.type === 'Label') counts.labels += 1;
      else if (node.type === 'Container') counts.containers += 1;
      else counts.orphanNodes += 1;
      continue;
    }
    if (keptIds.has(node.identifier)) {
      counts.orphanNodes += 1;
      continue;
    }
    kept.push(node);
    keptIds.set(node.identifier, node);
    if (depth > 0) nested += 1;
    if (node.labels.length) counts.nodeLabels += 1;
    if (elementFinal.get(node.elementRef!)?.type === 'grouping') groupings += 1;
  }
  const connections: ExchangeView['connections'] = [];
  for (const c of v.connections) {
    if (c.styleXml) counts.styled += 1;
    if (!EXCHANGE_RELATIONSHIP_CONNECTION_TYPES.includes(c.type)) {
      counts.lines += 1;
      continue;
    }
    const rel = c.relationshipRef !== undefined ? rels.get(c.relationshipRef) : undefined;
    const s = keptIds.get(c.source);
    const t = keptIds.get(c.target);
    if (!rel || !relOutcome.get(rel.identifier)?.type || !s || !t || s.elementRef !== rel.source || t.elementRef !== rel.target) {
      counts.brokenConnections += 1;
      continue;
    }
    connections.push(c);
  }
  const notes: string[] = [];
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (counts.labels || counts.containers) {
    const parts = [counts.labels ? plural(counts.labels, 'label (note)', 'labels (notes)') : '', counts.containers ? plural(counts.containers, 'container (visual group)', 'containers (visual groups)') : ''].filter(Boolean);
    notes.push(`${parts.join(' and ')} not carried: EnterArch views show model elements only.`);
  }
  if (counts.orphanNodes) notes.push(`${plural(counts.orphanNodes, 'node shows an element that is', 'nodes show elements that are')} dropped or missing; ${counts.orphanNodes === 1 ? 'it is' : 'they are'} removed from the view.`);
  if (nested) notes.push(`${plural(nested, 'nested node is', 'nested nodes are')} moved to the top level at ${nested === 1 ? 'its' : 'their'} absolute position; nesting is not turned into relationships.`);
  if (groupings) notes.push(`${plural(groupings, 'Grouping node is kept as a Grouping element', 'Grouping nodes are kept as Grouping elements')}; nodes that were inside are drawn on top at the same position.`);
  if (counts.lines) notes.push(`${plural(counts.lines, 'line connection is', 'line connections are')} not carried.`);
  if (counts.brokenConnections) notes.push(`${plural(counts.brokenConnections, 'connection is', 'connections are')} removed because ${counts.brokenConnections === 1 ? 'its' : 'their'} relationship or end nodes are dropped, missing or not shown as nodes.`);
  if (counts.styled) notes.push(`Styles on ${plural(counts.styled, 'node or connection', 'nodes or connections')} are not carried; EnterArch draws with its notation theme.`);
  if (counts.nodeLabels) notes.push(`Label overrides on ${plural(counts.nodeLabels, 'node are', 'nodes are')} not carried; nodes show the element name.`);
  if (v.viewpoint) notes.push(`Viewpoint “${v.viewpoint}” is not carried; EnterArch viewpoints come from its own catalogue.`);
  return {
    item: {
      id: v.identifier,
      name: preferred(v.names),
      nodesKept: kept.length,
      nodesDropped: flat.length - kept.length,
      nestedFlattened: nested,
      connectionsDropped: v.connections.length - connections.length,
      notes,
    },
    nodes: kept,
    connections,
    counts,
  };
}

/* ── Public API ───────────────────────────────────────────────────────── */

function firstById<T extends { identifier: string }>(list: T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const x of list) if (!out.has(x.identifier)) out.set(x.identifier, x);
  return out;
}

export function planMigration(model: ExchangeModel): MigrationPlan {
  const elements = [...firstById(model.elements).values()].map(planElement);
  const elementFinal = new Map(elements.map((e) => [e.id, finalOf(e.proposed)]));
  const rels = firstById(model.relationships);
  const { items: relationships, outcome } = evaluateRelationships(model, elementFinal);
  const views = model.views.map((v) => evaluateView(v, elementFinal, rels, outcome).item);
  const count = (k: ElementPlanItem['mapping']) => elements.filter((e) => e.mapping === k).length;
  return {
    sourceEdition: 'archimate-3.x',
    targetEdition: 'archimate-4',
    elements,
    relationships,
    views,
    summary: {
      same: count('same'),
      merged: count('merged'),
      moved: count('moved'),
      removed: count('removed'),
      unknown: count('unknown'),
      needsDecision: elements.filter((e) => e.needsDecision).length + relationships.filter((r) => r.needsDecision).length,
    },
    conventions: [...MIGRATION_CONVENTIONS],
  };
}

class Losses {
  private readonly grouped = new Map<string, { severity: ImportIssue['severity']; ids: string[]; seen: Set<string>; count: number; render: (n: number) => string }>();
  private readonly order: (string | ImportIssue)[] = [];

  /** Aggregated loss: one issue per code, message rendered with the final count. */
  add(code: string, severity: ImportIssue['severity'], id: string | null, render: (n: number) => string): void {
    let g = this.grouped.get(code);
    if (!g) {
      g = { severity, ids: [], seen: new Set(), count: 0, render };
      this.grouped.set(code, g);
      this.order.push(code);
    }
    g.count += 1;
    if (id !== null && !g.seen.has(id)) {
      g.seen.add(id);
      g.ids.push(id);
    }
  }

  one(issue: ImportIssue): void {
    this.order.push(issue);
  }

  list(): ImportIssue[] {
    return this.order.map((o) => {
      if (typeof o !== 'string') return o;
      const g = this.grouped.get(o)!;
      return { severity: g.severity, code: o, message: g.render(g.ids.length || g.count), ids: g.ids };
    });
  }
}

const n_ = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

class IdAllocator {
  private readonly used = new Set<string>();
  constructor(private readonly losses: Losses) {}

  take(original: string, kind: string): string {
    if (original && original !== '__proto__' && original.length <= 200 && !this.used.has(original)) {
      this.used.add(original);
      return original;
    }
    const base = original && original !== '__proto__' && original.length <= 200 ? original : `imported-${kind}`;
    let i = 2;
    while (this.used.has(`${base}~${i}`)) i += 1;
    const id = `${base}~${i}`;
    this.used.add(id);
    this.losses.add('id-replaced', 'warning', id, (n) => `${n_(n, 'identifier was', 'identifiers were')} missing, duplicated or unsafe and replaced (the listed ids are the replacements: original id followed by ~n).`);
    return id;
  }
}

function text(losses: Losses, id: string, list: LangString[], max: number): string {
  if (list.length > 1) losses.add('other-languages', 'info', id, (n) => `${n_(n, 'item has', 'items have')} text in more than one language; only the English (or first) text is kept.`);
  const value = preferred(list);
  if (value.length > max) {
    losses.add('text-truncated', 'warning', id, (n) => `${n_(n, 'text was', 'texts were')} longer than EnterArch allows and ${n === 1 ? 'was' : 'were'} shortened.`);
    return `${value.slice(0, max - 1)}…`;
  }
  return value;
}

const ACCESS: Record<string, NonNullable<Relationship['accessMode']>> = { Access: 'access', Read: 'read', Write: 'write', ReadWrite: 'readwrite' };

export function applyMigration(
  model: ExchangeModel,
  plan: MigrationPlan,
  decisions: MigrationDecisions,
  opts: { projectId: string; name?: string; now: string; source?: { fileName: string; sha256: string }; sourceFormat?: string },
): MigrationOutcome {
  const losses = new Losses();
  const ids = new IdAllocator(losses);
  const now = opts.now;
  const safeDecisions: MigrationDecisions = decisions && typeof decisions === 'object' ? decisions : {};
  const planItems = new Map(plan.elements.map((e) => [e.id, e]));
  const elementsById = firstById(model.elements);
  const relsById = firstById(model.relationships);
  let decisionsApplied = 0;

  for (const key of Object.keys(safeDecisions).sort()) {
    if (!elementsById.has(key) && !relsById.has(key)) {
      losses.one({ severity: 'warning', code: 'decision-unused', message: `A decision was given for ${key}, which is not an element or relationship in the file.`, ids: [key] });
    }
  }

  // ── Elements ──
  const elementFinal = new Map<string, ElementFinal | null>();
  const elementAction = new Map<string, { action: ElementAction; item: ElementPlanItem }>();
  for (const e of elementsById.values()) {
    const item = planItems.get(e.identifier) ?? planElement(e);
    const raw = Object.hasOwn(safeDecisions, e.identifier) ? safeDecisions[e.identifier] : undefined;
    let action = item.proposed;
    if (raw !== undefined) {
      if (isElementAction(raw)) {
        action = raw;
        decisionsApplied += 1;
      } else {
        losses.one({ severity: 'warning', code: 'invalid-decision', message: `The decision for element ${e.identifier} is not a valid ArchiMate 4 element action; the proposal (${actionLabel(item.proposed)}) was used.`, ids: [e.identifier] });
      }
    }
    elementAction.set(e.identifier, { action, item });
    elementFinal.set(e.identifier, finalOf(action));
  }

  const elements: Record<string, Element> = {};
  const elementIdMap = new Map<string, string>();
  for (const e of elementsById.values()) {
    const { action, item } = elementAction.get(e.identifier)!;
    if (action.action === 'drop') {
      losses.add('element-dropped', 'warning', e.identifier, (n) => `${n_(n, 'element was', 'elements were')} dropped (removed or unknown types, or by decision).`);
      continue;
    }
    const id = ids.take(e.identifier, 'element');
    elementIdMap.set(e.identifier, id);
    const def = elementType(EDITION, action.to);
    let domainContext = action.domainContext;
    if (domainContext && !def?.acceptsDomainContext) {
      losses.add('domain-context-dropped', 'info', id, (n) => `A domain context was dropped from ${n_(n, 'element', 'elements')} whose ArchiMate 4 type is not a Common Domain type.`);
      domainContext = undefined;
    }
    const st = sourceType(e.type);
    // Archi (and EnterArch's 3.2 export) write a specialization as the property whose definition is "specialization".
    const specProp = e.properties.find((p) => p.definitionRef === SPECIALIZATION_PROPERTY_ID);
    const specValue = specProp ? preferred(specProp.values).trim().slice(0, 200) : '';
    const specialization = item.mapping === 'removed' && st.known ? label32(st.from) : specValue || undefined;
    if (specValue && item.mapping === 'removed' && st.known && specValue !== label32(st.from)) {
      losses.add('specialization-replaced', 'info', id, (n) => `${n_(n, 'element had', 'elements had')} a specialization and a type removed in ArchiMate 4; the 3.x type name is kept as the specialization.`);
    }
    const element: Element = {
      id,
      type: action.to,
      name: text(losses, id, e.names, 500),
      documentation: text(losses, id, e.documentation, 100_000),
      properties: properties(losses, model, id, specProp ? e.properties.filter((p) => p !== specProp) : e.properties),
      ...(domainContext ? { domainContext } : {}),
      ...(action.to === JUNCTION_TYPE ? { junctionType: st.junction ?? 'and' } : {}),
      ...(specialization && action.to !== JUNCTION_TYPE ? { specialization } : {}),
    };
    if (item.mapping === 'removed') {
      losses.add('type-replaced', 'info', id, (n) => `${n_(n, 'element of a type removed in ArchiMate 4 was', 'elements of types removed in ArchiMate 4 were')} converted; each keeps its 3.x type name as its specialization.`);
    } else if (item.mapping === 'unknown') {
      losses.add('unknown-type-converted', 'info', id, (n) => `${n_(n, 'element of an unknown type was', 'elements of unknown types were')} converted by decision.`);
    }
    elements[id] = element;
  }
  for (const e of model.elements) {
    if (elementsById.get(e.identifier) !== e) {
      losses.add('duplicate-dropped', 'warning', e.identifier, (n) => `${n_(n, 'element or relationship repeats', 'elements or relationships repeat')} an identifier used earlier in the file; only the first is migrated.`);
    }
  }

  // ── Relationships ──
  const evaluation = evaluateRelationships(model, elementFinal, safeDecisions);
  const itemsById = new Map(evaluation.items.map((x) => [x.id, x]));
  const relationships: Record<string, Relationship> = {};
  const relIdMap = new Map<string, string>();
  for (const r of relsById.values()) {
    const out = evaluation.outcome.get(r.identifier)!;
    if (Object.hasOwn(safeDecisions, r.identifier)) {
      if (!isRelationshipAction(safeDecisions[r.identifier])) {
        losses.one({ severity: 'warning', code: 'invalid-decision', message: `The decision for relationship ${r.identifier} is not a valid relationship action; the proposal was used.`, ids: [r.identifier] });
      } else if (out.decisionIgnored) {
        losses.one({ severity: 'warning', code: 'decision-not-applied', message: `The decision for relationship ${r.identifier} could not be applied: ${out.decisionIgnored}. It is dropped.`, ids: [r.identifier] });
      } else decisionsApplied += 1;
    }
    if (out.type !== null) relIdMap.set(r.identifier, ids.take(r.identifier, 'relationship'));
  }
  for (const r of model.relationships) {
    if (relsById.get(r.identifier) !== r) {
      losses.add('duplicate-dropped', 'warning', r.identifier, (n) => `${n_(n, 'element or relationship repeats', 'elements or relationships repeat')} an identifier used earlier in the file; only the first is migrated.`);
    }
  }
  const mapEnd = (id: string): string | undefined => elementIdMap.get(id) ?? relIdMap.get(id);
  for (const r of relsById.values()) {
    const out = evaluation.outcome.get(r.identifier)!;
    const item = itemsById.get(r.identifier)!;
    if (out.type === null) {
      losses.add('relationship-dropped', 'warning', r.identifier, (n) => `${n_(n, 'relationship was', 'relationships were')} dropped (an end was dropped, the type is unknown, or by decision).`);
      continue;
    }
    const id = relIdMap.get(r.identifier)!;
    const source = mapEnd(r.source);
    const target = mapEnd(r.target);
    if (!source || !target) {
      // Cannot happen after the cascade; kept defensive so the result always parses.
      relIdMap.delete(r.identifier);
      losses.add('relationship-dropped', 'warning', r.identifier, (n) => `${n_(n, 'relationship was', 'relationships were')} dropped (an end was dropped, the type is unknown, or by decision).`);
      continue;
    }
    const type = out.type;
    const mapped = REL_TYPES.get(r.type);
    if (mapped && type !== mapped) {
      losses.add('relationship-retyped', item.status === 'invalid-after-migration' ? 'warning' : 'info', id, (n) => `${n_(n, 'relationship changed', 'relationships changed')} type (for example to Association) because the ArchiMate 4 rules do not allow the original type, or by decision.`);
    }
    const rel: Relationship = {
      id,
      type,
      source,
      target,
      name: text(losses, id, r.names, 500),
      documentation: text(losses, id, r.documentation, 100_000),
      properties: properties(losses, model, id, r.properties),
      provenance: { origin: 'migration', createdAt: now },
    };
    if (type === 'access') rel.accessMode = ACCESS[r.accessType ?? 'Access'];
    else if (r.accessType) losses.add('attribute-dropped', 'info', id, (n) => `Access type, direction or influence modifier was dropped from ${n_(n, 'relationship', 'relationships')} whose type changed.`);
    if (type === 'association' && r.isDirected) rel.directed = true;
    else if (r.isDirected && type !== 'association') losses.add('attribute-dropped', 'info', id, (n) => `Access type, direction or influence modifier was dropped from ${n_(n, 'relationship', 'relationships')} whose type changed.`);
    if (r.modifier !== undefined && r.modifier !== '') {
      if (type === 'influence') {
        if (r.modifier.length > 20) {
          losses.add('text-truncated', 'warning', id, (n) => `${n_(n, 'text was', 'texts were')} longer than EnterArch allows and ${n === 1 ? 'was' : 'were'} shortened.`);
        }
        rel.influenceStrength = r.modifier.slice(0, 20);
      } else losses.add('attribute-dropped', 'info', id, (n) => `Access type, direction or influence modifier was dropped from ${n_(n, 'relationship', 'relationships')} whose type changed.`);
    }
    relationships[id] = rel;
  }

  // ── Views ──
  const views: View[] = [];
  for (const v of model.views) {
    const ev = evaluateView(v, elementFinal, relsById, evaluation.outcome);
    const viewId = ids.take(v.identifier, 'view');
    const nodeIds = new Map<string, string>();
    const nodes: ViewNode[] = ev.nodes.map((n) => {
      const id = ids.take(n.identifier, 'node');
      nodeIds.set(n.identifier, id);
      const finite = (x: number) => (Number.isFinite(x) ? x : 0);
      return {
        id,
        conceptId: elementIdMap.get(n.elementRef!)!,
        x: finite(n.x),
        y: finite(n.y),
        w: Number.isFinite(n.w) && n.w > 0 ? n.w : DEFAULT_NODE_SIZE.w,
        h: Number.isFinite(n.h) && n.h > 0 ? n.h : DEFAULT_NODE_SIZE.h,
        variant: 'box',
        locked: false,
      };
    });
    const connections: ViewConnection[] = ev.connections
      .filter((c) => relIdMap.has(c.relationshipRef!))
      .map((c) => ({
      id: ids.take(c.identifier, 'connection'),
      relationshipId: relIdMap.get(c.relationshipRef!)!,
      sourceNodeId: nodeIds.get(c.source)!,
      targetNodeId: nodeIds.get(c.target)!,
      bendpoints: c.bendpoints.map((b) => ({ x: b.x, y: b.y })),
    }));
    const name = text(losses, viewId, v.names, 300);
    views.push({
      id: viewId,
      name: name || 'Untitled view',
      kind: 'manual',
      documentation: text(losses, viewId, v.documentation, 100_000),
      nodes,
      connections,
    });
    const c = ev.counts;
    if (c.labels) losses.add('labels-dropped', 'info', viewId, (n) => `Labels (notes) were not carried from ${n_(n, 'view', 'views')}.`);
    if (c.containers) losses.add('containers-dropped', 'info', viewId, (n) => `Containers (visual groups) were not carried from ${n_(n, 'view', 'views')}; their contents are kept.`);
    if (c.orphanNodes) losses.add('nodes-dropped', 'warning', viewId, (n) => `Nodes showing dropped or missing elements were removed from ${n_(n, 'view', 'views')}.`);
    if (ev.item.nestedFlattened) losses.add('nesting-flattened', 'info', viewId, (n) => `Nested nodes were moved to the top level at their absolute positions in ${n_(n, 'view', 'views')}.`);
    if (c.lines) losses.add('lines-dropped', 'info', viewId, (n) => `Line connections were not carried from ${n_(n, 'view', 'views')}.`);
    if (c.brokenConnections) losses.add('connections-dropped', 'warning', viewId, (n) => `Connections whose relationship or end nodes were dropped were removed from ${n_(n, 'view', 'views')}.`);
    if (c.styled) losses.add('styles-not-carried', 'info', viewId, (n) => `Styles were not carried from ${n_(n, 'view', 'views')}; EnterArch draws with its notation theme.`);
    if (c.nodeLabels) losses.add('node-labels-not-carried', 'info', viewId, (n) => `Label overrides on nodes were not carried from ${n_(n, 'view', 'views')}.`);
    if (v.viewpoint) losses.add('viewpoint-not-carried', 'info', viewId, (n) => `Viewpoints of ${n_(n, 'view were', 'views were')} not carried.`);
    if (v.properties.length) losses.add('view-properties-not-carried', 'info', viewId, (n) => `Properties of ${n_(n, 'view were', 'views were')} not carried.`);
  }

  // ── Model-level losses ──
  if (model.organizations.length) losses.add('organizations-not-carried', 'info', null, () => 'Organizations (folders) were not carried; EnterArch organizes the model by domain.');
  if (model.properties.length) losses.add('model-properties-not-carried', 'info', null, () => `${n_(model.properties.length, 'model property was', 'model properties were')} not carried.`);
  if (model.propertyDefinitions.some((d) => d.type !== 'string')) {
    losses.add('property-types-not-carried', 'info', null, () => 'Property data types (number, date, boolean…) were not carried; values are kept as text.');
  }
  if (model.preserved.length) {
    losses.add('preserved-not-carried', 'info', null, () => `${n_(model.preserved.length, 'group', 'groups')} of preserved XML (metadata, viewpoint definitions, extensions, node documentation…) ${model.preserved.length === 1 ? 'was' : 'were'} not carried.`);
  }

  // ── Project ──
  const fileName = preferred(model.names).trim();
  const projectName = (opts.name ?? '').trim() || fileName || 'Imported model';
  const base = createProject({
    id: opts.projectId,
    name: projectName.length > 300 ? `${projectName.slice(0, 299)}…` : projectName,
    description: text(losses, opts.projectId, model.documentation, 10_000),
    now,
  });
  if (views.length === 0) views.push({ id: ids.take('view-main', 'view'), name: 'Main view', kind: 'manual', documentation: '', nodes: [], connections: [] });
  const lossList = losses.list();
  const candidate: Project = {
    ...base,
    elements,
    relationships,
    views,
    origin: {
      kind: 'exchange-xml',
      fileName: (opts.source?.fileName ?? '').slice(0, 500),
      sha256: (opts.source?.sha256 ?? '').slice(0, 64),
      sourceFormat: (opts.sourceFormat ?? `${EXCHANGE_FORMAT_NAME} 3.1`).slice(0, 200),
      sourceEdition: 'archimate-3.x',
      importedAt: now,
      losses: lossList.length,
      decisions: decisionsApplied,
    },
    workspace: { lastViewId: views[0].id, guidanceMode: 'guided' },
  };
  const parsed = ProjectSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new Error(`Migration produced an invalid project: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  const project = parsed.data;
  return { project, diagnostics: validateProject(project), losses: lossList, decisionsApplied };
}

function properties(losses: Losses, model: ExchangeModel, ownerId: string, list: ExchangeElement['properties']): Property[] {
  if (!list.length) return [];
  const defs = new Map(model.propertyDefinitions.map((d) => [d.identifier, d]));
  return list.map((p) => {
    const def = defs.get(p.definitionRef);
    let key = (def ? preferred(def.names) : '').trim() || p.definitionRef || 'property';
    if (def && def.names.length > 1) losses.add('other-languages', 'info', ownerId, (n) => `${n_(n, 'item has', 'items have')} text in more than one language; only the English (or first) text is kept.`);
    if (key.length > 200) {
      losses.add('text-truncated', 'warning', ownerId, (n) => `${n_(n, 'text was', 'texts were')} longer than EnterArch allows and ${n === 1 ? 'was' : 'were'} shortened.`);
      key = `${key.slice(0, 199)}…`;
    }
    const value = text(losses, ownerId, p.values, 10_000);
    return { key, value };
  });
}
