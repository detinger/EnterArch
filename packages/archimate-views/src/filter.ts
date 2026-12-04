import {
  JUNCTION_TYPE,
  elementType,
  type AspectId,
  type DomainId,
  type Element,
  type Project,
  type PropertyFilter,
  type RelationshipTypeId,
  type View,
} from '@enterarch/archimate-core';
import { PLATEAU_TYPE, architectureStateMembers, firstProperty, parseNumericValue } from '@enterarch/analysis';
import { resolveFocus, type FocusSpec } from './focus.ts';

// ── Classification ────────────────────────────────────────────────────────

/**
 * Domain and aspect placement of one element: the single source used by filters, queries,
 * layouts and matrices. The edition type gives domain and aspect; a Common Domain element
 * with a declared `domainContext` is placed in that domain when `useDomainContext` is true
 * (default). Junctions and types unknown to the edition are classified as domain 'other',
 * aspect 'connector' (so they sort last).
 */
export function classify(
  project: Project,
  element: Element,
  useDomainContext = true,
): { domain: DomainId | 'other'; aspect: AspectId | 'connector' } {
  if (element.type === JUNCTION_TYPE) return { domain: 'other', aspect: 'connector' };
  const def = elementType(project.edition, element.type);
  if (!def) return { domain: 'other', aspect: 'connector' };
  const domain = useDomainContext && def.acceptsDomainContext && element.domainContext ? element.domainContext : def.domain;
  return { domain, aspect: def.aspect };
}

// ── Element criteria ──────────────────────────────────────────────────────

/**
 * Property criterion (EnterArch convention). The FIRST property with the key is used.
 * - exists / missing: presence of the key.
 * - eq / neq: when both the property value and `f.value` are numeric, numbers are compared;
 *   otherwise trimmed, case-insensitive text. A missing property matches neither eq nor neq
 *   (unknown is not "different").
 * - contains: case-insensitive substring of the value.
 * - gt / gte / lt / lte: both sides must be numeric; non-numeric values never match.
 * Ops other than exists/missing never match when `f.value` is undefined. Units are not converted.
 */
export function matchesProperty(element: Element, f: PropertyFilter): boolean {
  const prop = firstProperty(element, f.key);
  if (f.op === 'exists') return prop !== undefined;
  if (f.op === 'missing') return prop === undefined;
  if (!prop || f.value === undefined) return false;
  const value = prop.value.trim();
  const wanted = f.value.trim();
  const a = parseNumericValue(value);
  const b = parseNumericValue(wanted);
  const equal = a !== null && b !== null ? a === b : value.toLowerCase() === wanted.toLowerCase();
  switch (f.op) {
    case 'eq':
      return equal;
    case 'neq':
      return !equal;
    case 'contains':
      return value.toLowerCase().includes(wanted.toLowerCase());
    default:
      if (a === null || b === null) return false;
      if (f.op === 'gt') return a > b;
      if (f.op === 'gte') return a >= b;
      if (f.op === 'lt') return a < b;
      return a <= b;
  }
}

/** Case-insensitive substring of the element's name, id or type name. `text` must already be trimmed and lower-cased. */
export function matchesText(project: Project, element: Element, text: string): boolean {
  if (!text) return true;
  const typeName = element.type === JUNCTION_TYPE ? 'Junction' : (elementType(project.edition, element.type)?.name ?? '');
  return [element.name, element.id, typeName].some((s) => s.toLowerCase().includes(text));
}

/** Element-level criteria shared by view filters and generated-view queries. Empty or missing lists mean no restriction. */
export interface ElementCriteria {
  domains?: DomainId[];
  aspects?: AspectId[];
  elementTypes?: string[];
  properties?: PropertyFilter[];
  text?: string;
}

/** @internal First element criterion that fails, in HiddenNodeReason order, or null when all pass. */
export function failingCriterion(
  project: Project,
  element: Element,
  c: ElementCriteria,
  useDomainContext: boolean,
): 'domain' | 'aspect' | 'element-type' | 'text' | 'property' | null {
  const placed = classify(project, element, useDomainContext);
  if (c.domains?.length && !c.domains.includes(placed.domain)) return 'domain';
  if (c.aspects?.length && !c.aspects.includes(placed.aspect)) return 'aspect';
  if (c.elementTypes?.length && !c.elementTypes.includes(element.type)) return 'element-type';
  const text = c.text?.trim().toLowerCase();
  if (text && !matchesText(project, element, text)) return 'text';
  if (c.properties?.length && !c.properties.every((f) => matchesProperty(element, f))) return 'property';
  return null;
}

/** @internal Plateau + members, or an empty set when `stateId` is not a plateau. */
export function stateScope(project: Project, stateId: string): Set<string> {
  if (project.elements[stateId]?.type !== PLATEAU_TYPE) return new Set();
  return new Set([stateId, ...architectureStateMembers(project, stateId)]);
}

// ── View filters ──────────────────────────────────────────────────────────

export interface ViewFilter {
  domains?: DomainId[];
  aspects?: AspectId[];
  elementTypes?: string[];
  relationshipTypes?: RelationshipTypeId[];
  text?: string;
  /** All criteria must hold (see matchesProperty). */
  properties?: PropertyFilter[];
  /** Plateau id: show only the plateau and its architecture-state members (STATE_MEMBERSHIP). */
  architectureState?: string;
  /** Show only focus elements and elements within `depth` under a traversal policy. */
  focus?: FocusSpec;
  /** Place Common Domain instances by their declared context (default true). */
  useDomainContext?: boolean;
}

export type HiddenNodeReason = 'domain' | 'aspect' | 'element-type' | 'text' | 'property' | 'architecture-state' | 'dependency-depth';

export interface FilterResult {
  visibleNodeIds: Set<string>;
  visibleConnectionIds: Set<string>;
  /** Why each hidden connection is hidden: its type is filtered, or an endpoint is hidden. */
  hiddenConnections: { id: string; reason: 'relationship-type' | 'endpoint-hidden' }[];
  hiddenNodeCount: number;
  /** Why each hidden occurrence is hidden: the first failing criterion in HiddenNodeReason order (view node order). */
  hiddenNodes: { id: string; reason: HiddenNodeReason }[];
  /**
   * Notes about the filter itself (always set by applyViewFilter): unknown focus ids,
   * unknown traversal policy, adjusted depth, depth cut-off, an architecture state that is
   * not a plateau.
   */
  warnings?: string[];
}

/**
 * Filter the occurrences of a manual view. Conventions:
 * - Criteria are AND-ed; the reported reason is the first failing one in HiddenNodeReason order.
 * - Focus elements are never hidden (as in generated-view queries). With a focus, other
 *   occurrences are hidden ('dependency-depth') unless their element is reached within the
 *   depth, or is a junction on a supporting path.
 * - `architectureState` that is not a plateau hides every occurrence ('architecture-state').
 * - Junctions are classified as domain 'other', aspect 'connector'.
 * - Occurrences of elements missing from the model are hidden and counted in
 *   `hiddenNodeCount`, but not listed in `hiddenNodes` (the validator reports them, E-VIEW-001).
 * - A connection is hidden for 'relationship-type' first, else 'endpoint-hidden'.
 */
export function applyViewFilter(project: Project, view: View, filter: ViewFilter): FilterResult {
  const useCtx = filter.useDomainContext ?? true;
  const warnings: string[] = [];
  const stateId = filter.architectureState?.trim() ? filter.architectureState : undefined;
  const state = stateId !== undefined ? stateScope(project, stateId) : null;
  if (stateId !== undefined && !state?.size) warnings.push(`Architecture state ${stateId} is not a plateau of the model; every occurrence is hidden.`);
  const focus = filter.focus ? resolveFocus(project, filter.focus) : null;
  if (focus?.unknown.length) warnings.push(`Focus element${focus.unknown.length > 1 ? 's' : ''} not in the model: ${focus.unknown.join(', ')}.`);
  if (focus) warnings.push(...focus.warnings);
  const focusIds = new Set(focus?.known ?? []);
  const visibleNodeIds = new Set<string>();
  const hiddenNodes: FilterResult['hiddenNodes'] = [];
  for (const n of view.nodes) {
    const e = project.elements[n.conceptId];
    if (!e) continue;
    if (focusIds.has(e.id)) {
      visibleNodeIds.add(n.id);
      continue;
    }
    let reason: HiddenNodeReason | null = failingCriterion(project, e, filter, useCtx);
    if (!reason && state && !state.has(e.id)) reason = 'architecture-state';
    if (!reason && focus && !focus.reached.has(e.id) && !focus.pathJunctions.has(e.id)) reason = 'dependency-depth';
    if (reason) hiddenNodes.push({ id: n.id, reason });
    else visibleNodeIds.add(n.id);
  }
  const visibleConnectionIds = new Set<string>();
  const hiddenConnections: FilterResult['hiddenConnections'] = [];
  for (const c of view.connections) {
    const r = project.relationships[c.relationshipId];
    if (r && filter.relationshipTypes?.length && !filter.relationshipTypes.includes(r.type)) {
      hiddenConnections.push({ id: c.id, reason: 'relationship-type' });
    } else if (!visibleNodeIds.has(c.sourceNodeId) || !visibleNodeIds.has(c.targetNodeId)) {
      hiddenConnections.push({ id: c.id, reason: 'endpoint-hidden' });
    } else {
      visibleConnectionIds.add(c.id);
    }
  }
  return {
    visibleNodeIds,
    visibleConnectionIds,
    hiddenConnections,
    hiddenNodeCount: view.nodes.length - visibleNodeIds.size,
    hiddenNodes,
    warnings,
  };
}
