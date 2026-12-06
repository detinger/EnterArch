import type { Relationship, RelationshipType } from '@hexarch/archimate-core';

/**
 * Traversal policies (PLAN.md 2.5): graph traversal rules are chosen per question and
 * stated explicitly. These are HEXarch conventions, not claims about the ArchiMate
 * specification; the `description` text is meant to be shown next to every result.
 */

export type PropagationDirection = 'forward' | 'reverse' | 'both' | 'none';
export type AccessMode = 'access' | 'read' | 'write' | 'readwrite';

export interface TraversalPolicy {
  id: string;
  name: string;
  description: string;
  /** How impact/dependency propagates along each relationship type. forward = source→target. */
  byType: Record<RelationshipType, PropagationDirection>;
  /** Overrides for access relationships by accessMode ('access'|'read'|'write'|'readwrite'). */
  accessByMode: Record<AccessMode, PropagationDirection>;
}

export const IMPACT_POLICY: TraversalPolicy = {
  // Ids keep the product's former name (EnterArch): saved scenarios, views and runs refer to them.
  id: 'enterarch-impact-v1',
  name: 'Impact (HEXarch convention v1)',
  description:
    'HEXarch convention for "if X fails, what is affected?". Impact flows source → target along ' +
    'serving, realization, assignment, triggering and flow. It flows target → source along composition ' +
    'and aggregation (a failed part impairs the whole). Access depends on the access mode: read and ' +
    'unspecified access flow from the data object to the reader (unavailable data impairs the behaviour ' +
    'that reads it); write flows from the behaviour to the data object (a failed writer impairs the ' +
    'written data); readwrite flows both ways. Influence, specialization and association do not ' +
    'propagate impact. Junctions pass impact through and are never reported as affected. ' +
    'Relationships attached to other relationships are ignored.',
  byType: {
    serving: 'forward',
    realization: 'forward',
    assignment: 'forward',
    triggering: 'forward',
    flow: 'forward',
    composition: 'reverse',
    aggregation: 'reverse',
    access: 'reverse',
    influence: 'none',
    specialization: 'none',
    association: 'none',
  },
  accessByMode: { access: 'reverse', read: 'reverse', write: 'forward', readwrite: 'both' },
};

export const DEPENDENCY_POLICY: TraversalPolicy = {
  id: 'enterarch-structural-v1',
  name: 'Structural dependency (HEXarch convention v1)',
  description:
    'HEXarch convention restricted to structural and serving relationships. Downstream answers ' +
    '"what depends on X?"; upstream answers "what does X depend on?". Dependency flows source → target ' +
    'along serving, realization and assignment (the served, realized or performed concept depends on ' +
    'its provider) and target → source along composition and aggregation (a whole depends on its parts). ' +
    'Access, dynamic (triggering, flow) and other relationships are not traversed. Junctions pass ' +
    'through and are never reported. Relationships attached to other relationships are ignored.',
  byType: {
    serving: 'forward',
    realization: 'forward',
    assignment: 'forward',
    composition: 'reverse',
    aggregation: 'reverse',
    access: 'none',
    triggering: 'none',
    flow: 'none',
    influence: 'none',
    specialization: 'none',
    association: 'none',
  },
  accessByMode: { access: 'none', read: 'none', write: 'none', readwrite: 'none' },
};

export const POLICIES: TraversalPolicy[] = [IMPACT_POLICY, DEPENDENCY_POLICY];

export function getPolicy(id: string): TraversalPolicy | undefined {
  return POLICIES.find((p) => p.id === id);
}

/** Direction for one relationship; access relationships use `accessByMode` (missing mode = 'access'). */
export function relationshipDirection(policy: TraversalPolicy, rel: Relationship): PropagationDirection {
  if (rel.type === 'access') return policy.accessByMode[rel.accessMode ?? 'access'] ?? policy.byType.access ?? 'none';
  return policy.byType[rel.type] ?? 'none';
}
