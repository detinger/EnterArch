import { JUNCTION_TYPE, type Project } from '@enterarch/archimate-core';
import { IMPACT_POLICY, getPolicy, reach, type TraversalPolicy } from '@enterarch/analysis';

/** Focus specification shared by generated-view queries and view filters. */
export interface FocusSpec {
  elementIds: string[];
  direction: 'downstream' | 'upstream' | 'both';
  depth: number;
  policyId?: string;
}

/** Maximum focus depth accepted by GeneratedViewQuerySchema. */
export const MAX_FOCUS_DEPTH = 50;

/** @internal Resolved focus: everything both query and filter need. */
export interface FocusReach {
  /** Focus ids that are elements of the model, de-duplicated, in input order. */
  known: string[];
  /** Focus ids that are not elements of the model, de-duplicated, in input order. */
  unknown: string[];
  policy: TraversalPolicy;
  depth: number;
  /** Non-junction elements reached within `depth` (seeds excluded) → smallest depth over the directions. */
  reached: Map<string, number>;
  /** Junctions on the supporting paths of reached elements. */
  pathJunctions: Set<string>;
  warnings: string[];
}

/**
 * Resolve a focus with `reach` from @enterarch/analysis. 'both' is the union of the
 * downstream and upstream traversals, keeping the smaller depth. Unknown policies fall back
 * to IMPACT_POLICY with a warning; depth is rounded down and clamped to 0..MAX_FOCUS_DEPTH.
 */
export function resolveFocus(project: Project, focus: FocusSpec): FocusReach {
  const warnings: string[] = [];
  const known: string[] = [];
  const unknown: string[] = [];
  for (const id of focus.elementIds) {
    const list = Object.hasOwn(project.elements, id) ? known : unknown;
    if (!list.includes(id)) list.push(id);
  }
  let depth = Number.isFinite(focus.depth) ? Math.floor(focus.depth) : 0;
  if (depth < 0 || depth > MAX_FOCUS_DEPTH || depth !== focus.depth) {
    depth = Math.min(MAX_FOCUS_DEPTH, Math.max(0, depth));
    warnings.push(`Focus depth ${focus.depth} is not a whole number between 0 and ${MAX_FOCUS_DEPTH}; ${depth} is used.`);
  }
  const requested = focus.policyId ?? IMPACT_POLICY.id;
  let policy = getPolicy(requested);
  if (!policy) {
    policy = IMPACT_POLICY;
    warnings.push(`Traversal policy “${requested}” is unknown; ${IMPACT_POLICY.name} is used instead.`);
  }
  const reached = new Map<string, number>();
  const pathJunctions = new Set<string>();
  const directions = focus.direction === 'both' ? (['downstream', 'upstream'] as const) : ([focus.direction] as const);
  if (known.length) {
    for (const direction of directions) {
      const r = reach(project, { seeds: known, policy, direction, maxDepth: depth });
      for (const x of r.reached) {
        const prev = reached.get(x.elementId);
        if (prev === undefined || x.depth < prev) reached.set(x.elementId, x.depth);
        for (const step of x.path) {
          for (const id of [step.from, step.to]) if (project.elements[id]?.type === JUNCTION_TYPE) pathJunctions.add(id);
        }
      }
      if (r.cutoff) warnings.push(`Depth limit ${depth} reached ${direction}: more elements are reachable under ${policy.name}.`);
    }
  }
  return { known, unknown, policy, depth, reached, pathJunctions, warnings };
}
