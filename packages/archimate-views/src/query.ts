import {
  JUNCTION_TYPE,
  elementType,
  typeLabel,
  type GeneratedViewQueryInput,
  type Project,
  type Relationship,
  type RelationshipTypeId,
} from '@enterarch/archimate-core';
import { PLATEAU_TYPE, compareIds } from '@enterarch/analysis';
import { failingCriterion, stateScope } from './filter.ts';
import { resolveFocus } from './focus.ts';
import { sortInQueryOrder } from './order.ts';

export type InclusionReason = 'match' | 'focus' | 'expand' | 'junction';

export interface Inclusion {
  reason: InclusionReason;
  /** Traversal depth from the nearest focus element (focus and focus-reached elements only). */
  depth?: number;
  /** Relationship through which an 'expand' element was added (the leg that touches it). */
  via?: string;
}

export interface QueryResult {
  /** Deterministic order: DOMAIN_BAND_ORDER, then ASPECT_ORDER, then name, then id. */
  elementIds: string[];
  /** Sorted by id. */
  relationshipIds: string[];
  inclusion: Record<string, Inclusion>;
  /** Focus / architectureState ids that are not present in the model (sorted). */
  unknownIds: string[];
  warnings: string[];
}

/** Plain-language summary of the query semantics, for display next to generated views. */
export const QUERY_SEMANTICS =
  'Elements are selected by domain, aspect, type, properties and text; a focus keeps the focus elements and the selected elements within the dependency depth; expansions add one hop over the named relationships; relationships are drawn when both ends are shown; junctions are shown when they join shown elements on both sides.';

interface Index {
  out: Map<string, Relationship[]>;
  in: Map<string, Relationship[]>;
  sorted: Relationship[];
}

function indexRelationships(project: Project): Index {
  const sorted = Object.values(project.relationships).sort((a, b) => compareIds(a.id, b.id));
  const out = new Map<string, Relationship[]>();
  const inn = new Map<string, Relationship[]>();
  for (const r of sorted) {
    (out.get(r.source) ?? out.set(r.source, []).get(r.source)!).push(r);
    (inn.get(r.target) ?? inn.set(r.target, []).get(r.target)!).push(r);
  }
  return { out, in: inn, sorted };
}

type ExpandRule = NonNullable<GeneratedViewQueryInput['expand']>[number];

/**
 * One-hop neighbours of `from` for an expansion rule. A hop may pass through junctions when
 * every leg has the same relationship type (a junction joins relationships of one type);
 * the junction itself is not added here (step 7 decides that). `via` is the leg that
 * touches the added element.
 */
function hop(project: Project, idx: Index, from: string, rule: ExpandRule): { id: string; via: string }[] {
  const types = new Set<RelationshipTypeId>(rule.relationshipTypes);
  const found: { id: string; via: string }[] = [];
  const directions = rule.direction === 'both' ? (['out', 'in'] as const) : ([rule.direction] as const);
  for (const dir of directions) {
    const seenJunctions = new Set<string>();
    const walk = (node: string, legType?: RelationshipTypeId) => {
      for (const r of (dir === 'out' ? idx.out.get(node) : idx.in.get(node)) ?? []) {
        if (!types.has(r.type) || (legType && r.type !== legType)) continue;
        const otherId = dir === 'out' ? r.target : r.source;
        const other = project.elements[otherId];
        if (!other) continue;
        if (other.type === JUNCTION_TYPE) {
          if (!seenJunctions.has(otherId)) {
            seenJunctions.add(otherId);
            walk(otherId, r.type);
          }
          continue;
        }
        if (rule.elementTypes?.length && !rule.elementTypes.includes(other.type)) continue;
        found.push({ id: otherId, via: r.id });
      }
    };
    walk(from);
  }
  return found;
}

/**
 * Resolve a generated-view query against the model (PLAN.md 2.4). Deterministic: the same
 * project and query always give the same result, whatever the insertion order of the model.
 *
 * Semantics (EnterArch convention):
 * 1. Candidates are all non-junction elements.
 * 2. If `architectureState` names a plateau, candidates are that plateau and its
 *    architecture-state members (STATE_MEMBERSHIP in @enterarch/analysis). If it names an
 *    element that is not a plateau, or nothing in the model, a warning is given and the
 *    result is empty.
 * 3. "match" = candidates passing domains, aspects, elementTypes, properties (all must hold)
 *    and text (case-insensitive substring of name, id or type name). Empty or missing lists
 *    mean no restriction. Domains use `classify` (declared context unless useDomainContext
 *    is false).
 * 4. With `focus`, the selection is the focus elements that exist (reason 'focus', depth 0,
 *    included even when they do not match) plus the matching elements reached within
 *    `depth` by `reach` under `getPolicy(policyId ?? 'enterarch-impact-v1')` (reason
 *    'match' with their depth); 'both' is the union of downstream and upstream, keeping the
 *    smaller depth. The traversal itself uses every relationship the policy allows (not
 *    `relationshipTypes`). Without focus, the selection is the match (reason 'match').
 * 5. Each `expand` rule adds the elements one hop from the step-4 selection over its
 *    relationship types and direction ('out' = the selected element is the source),
 *    optionally restricted to `elementTypes`. Expansions are not recursive and are always
 *    evaluated against the step-4 selection; a hop may pass through junctions on legs of
 *    the same type. Reason 'expand', with `via` = the relationship touching the added
 *    element. Earlier reasons win; for one element the first rule, then the smallest
 *    selected id, then the smallest relationship id wins.
 * 6. Relationships are those whose both ends are selected and whose type is in
 *    `relationshipTypes` when given (an empty list draws none).
 * 7. A junction is included (reason 'junction') when it has at least one relationship of an
 *    allowed type from a selected element and one to a selected element; those
 *    relationships are included. Junction-to-junction chains are not followed.
 * Element types in the query that the edition does not know produce a warning.
 */
export function runQuery(project: Project, query: GeneratedViewQueryInput): QueryResult {
  const useCtx = query.useDomainContext ?? true;
  const warnings: string[] = [];
  const unknown = new Set<string>();

  const unknownTypes = [...new Set([...(query.elementTypes ?? []), ...(query.expand ?? []).flatMap((e) => e.elementTypes ?? [])])]
    .filter((t) => t !== JUNCTION_TYPE && !elementType(project.edition, t))
    .sort(compareIds);
  if (unknownTypes.length) warnings.push(`Unknown element type${unknownTypes.length > 1 ? 's' : ''} in the query: ${unknownTypes.join(', ')}.`);

  const focus = query.focus ? resolveFocus(project, query.focus) : null;
  if (focus) {
    for (const id of focus.unknown) unknown.add(id);
    if (focus.unknown.length) warnings.push(`Focus element${focus.unknown.length > 1 ? 's' : ''} not in the model: ${[...focus.unknown].sort(compareIds).join(', ')}.`);
    warnings.push(...focus.warnings);
  }

  // 1–2. Candidates.
  let candidates = Object.values(project.elements)
    .filter((e) => e.type !== JUNCTION_TYPE)
    .map((e) => e.id);
  const stateId = query.architectureState?.trim() ? query.architectureState : undefined;
  if (stateId !== undefined) {
    const el = project.elements[stateId];
    if (!el || el.type !== PLATEAU_TYPE) {
      if (!el) {
        unknown.add(stateId);
        warnings.push(`Architecture state ${stateId} is not in the model; the view is empty.`);
      } else {
        warnings.push(`Architecture state “${el.name || el.id}” (${typeLabel(project.edition, el.type)}) is not a plateau; the view is empty.`);
      }
      return { elementIds: [], relationshipIds: [], inclusion: {}, unknownIds: [...unknown].sort(compareIds), warnings };
    }
    candidates = [...stateScope(project, stateId)];
  }
  candidates.sort(compareIds);

  // 3. Match.
  const match = candidates.filter((id) => failingCriterion(project, project.elements[id], query, useCtx) === null);

  // 4. Focus.
  const inclusion = new Map<string, Inclusion>();
  if (focus) {
    for (const id of focus.known) inclusion.set(id, { reason: 'focus', depth: 0 });
    for (const id of match) {
      const depth = focus.reached.get(id);
      if (depth !== undefined && !inclusion.has(id)) inclusion.set(id, { reason: 'match', depth });
    }
  } else {
    for (const id of match) inclusion.set(id, { reason: 'match' });
  }

  // 5. Expansions, against the step-4 selection.
  const idx = indexRelationships(project);
  const base = [...inclusion.keys()].sort(compareIds);
  for (const rule of query.expand ?? []) {
    for (const s of base) {
      for (const { id, via } of hop(project, idx, s, rule)) {
        if (!inclusion.has(id)) inclusion.set(id, { reason: 'expand', via });
      }
    }
  }

  // 6. Relationships between selected elements.
  const allowed = (t: RelationshipTypeId) => !query.relationshipTypes || query.relationshipTypes.includes(t);
  const relationshipIds = new Set<string>();
  for (const r of idx.sorted) {
    if (allowed(r.type) && inclusion.has(r.source) && inclusion.has(r.target)) relationshipIds.add(r.id);
  }

  // 7. Junctions joining selected elements on both sides.
  const selected = new Set(inclusion.keys());
  const junctions = Object.values(project.elements)
    .filter((e) => e.type === JUNCTION_TYPE && !selected.has(e.id))
    .map((e) => e.id)
    .sort(compareIds);
  for (const j of junctions) {
    const incoming = (idx.in.get(j) ?? []).filter((r) => allowed(r.type) && selected.has(r.source));
    const outgoing = (idx.out.get(j) ?? []).filter((r) => allowed(r.type) && selected.has(r.target));
    if (!incoming.length || !outgoing.length) continue;
    inclusion.set(j, { reason: 'junction' });
    for (const r of [...incoming, ...outgoing]) relationshipIds.add(r.id);
  }

  const elementIds = sortInQueryOrder(project, inclusion.keys(), useCtx);
  return {
    elementIds,
    relationshipIds: [...relationshipIds].sort(compareIds),
    inclusion: Object.fromEntries(elementIds.map((id) => [id, inclusion.get(id)!])),
    unknownIds: [...unknown].sort(compareIds),
    warnings,
  };
}
