import { JUNCTION_TYPE, type Project, type RelationshipType } from '@enterarch/archimate-core';
import { relationshipDirection, type TraversalPolicy } from './policy.ts';

/** Code-unit string order: deterministic and locale-independent. */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** One directed propagation edge: impact/dependency flows `from` → `to` under the policy. */
export interface PropagationEdge {
  relationshipId: string;
  from: string;
  to: string;
  relationshipType: RelationshipType;
}

export interface PropagationGraph {
  /** Edges keyed by `from`, each list sorted by relationship id. */
  out: Map<string, PropagationEdge[]>;
  /** The same edges keyed by `to`, each list sorted by relationship id. */
  in: Map<string, PropagationEdge[]>;
  /**
   * Relationships that the policy would traverse but whose source or target is not an
   * element (relationship-on-relationship, or a dangling reference). Sorted.
   */
  skippedRelationships: string[];
  isJunction(id: string): boolean;
}

/**
 * Project the semantic graph onto propagation edges for a policy. Relationships are
 * visited in id order so every adjacency list is sorted by relationship id, independent
 * of object-key insertion order. `relationshipTypes` (when given) restricts eligible types.
 */
export function buildPropagationGraph(
  project: Project,
  policy: TraversalPolicy,
  relationshipTypes?: readonly RelationshipType[],
): PropagationGraph {
  const allowed = relationshipTypes ? new Set(relationshipTypes) : null;
  const out = new Map<string, PropagationEdge[]>();
  const inn = new Map<string, PropagationEdge[]>();
  const skipped: string[] = [];
  const add = (edge: PropagationEdge) => {
    (out.get(edge.from) ?? out.set(edge.from, []).get(edge.from)!).push(edge);
    (inn.get(edge.to) ?? inn.set(edge.to, []).get(edge.to)!).push(edge);
  };
  const isElement = (id: string) => Object.hasOwn(project.elements, id);
  const rels = Object.values(project.relationships).sort((a, b) => compareIds(a.id, b.id));
  for (const r of rels) {
    if (allowed && !allowed.has(r.type)) continue;
    const dir = relationshipDirection(policy, r);
    if (dir === 'none') continue;
    if (!isElement(r.source) || !isElement(r.target)) {
      skipped.push(r.id);
      continue;
    }
    const base = { relationshipId: r.id, relationshipType: r.type };
    if (dir === 'forward' || dir === 'both') add({ ...base, from: r.source, to: r.target });
    if ((dir === 'reverse' || dir === 'both') && !(dir === 'both' && r.source === r.target)) {
      add({ ...base, from: r.target, to: r.source });
    }
  }
  return {
    out,
    in: inn,
    skippedRelationships: skipped,
    isJunction: (id) => project.elements[id]?.type === JUNCTION_TYPE,
  };
}
