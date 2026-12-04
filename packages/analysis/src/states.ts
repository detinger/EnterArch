import { JUNCTION_TYPE, type Project, type RelationshipTypeId } from '@enterarch/archimate-core';
import { compareIds } from './graph.ts';

/**
 * Architecture states (PLAN.md 2.5: architecture-state comparison).
 *
 * EnterArch convention, not a claim about the ArchiMate specification: an element belongs
 * to the architecture state of a plateau when the plateau is the SOURCE of a membership
 * relationship (by default composition or aggregation) whose target is that element.
 * Membership is not transitive: a plateau that aggregates another plateau lists that
 * plateau as a member, not the other plateau's members. Junctions are never members
 * (composition and aggregation are not junction-eligible in this build), and a plateau is
 * not a member of itself.
 */

/** Element type id of a plateau. */
export const PLATEAU_TYPE = 'plateau';

/** Relationship types that make an element part of a plateau's architecture state (plateau → element). */
export const STATE_MEMBERSHIP: RelationshipTypeId[] = ['composition', 'aggregation'];

/** Plain-language statement of the membership convention, for display next to results. */
export const STATE_MEMBERSHIP_NOTE =
  'EnterArch convention: an element is part of a plateau’s architecture state when the plateau is composed of or aggregates it directly. Membership is not transitive and is not inferred from other relationships.';

const collator = new Intl.Collator('en');

/** Deterministic element order: name (fixed 'en' collation), then id (code-unit order). */
export function compareElementNames(project: Project, a: string, b: string): number {
  return collator.compare(project.elements[a]?.name ?? '', project.elements[b]?.name ?? '') || compareIds(a, b);
}

function sortByName(project: Project, ids: Iterable<string>): string[] {
  return [...new Set(ids)].sort((a, b) => compareElementNames(project, a, b));
}

function isPlateau(project: Project, id: string): boolean {
  return Object.hasOwn(project.elements, id) && project.elements[id].type === PLATEAU_TYPE;
}

/** Plateau element ids, sorted by name then id. */
export function plateaus(project: Project): string[] {
  return sortByName(
    project,
    Object.values(project.elements)
      .filter((e) => e.type === PLATEAU_TYPE)
      .map((e) => e.id),
  );
}

/**
 * Members of a plateau's architecture state: targets of `membership` relationships whose
 * source is the plateau, excluding junctions and the plateau itself. Sorted by name then
 * id; `[]` when `plateauId` is not a plateau of the model.
 */
export function architectureStateMembers(
  project: Project,
  plateauId: string,
  membership: RelationshipTypeId[] = STATE_MEMBERSHIP,
): string[] {
  if (!isPlateau(project, plateauId)) return [];
  const allowed = new Set(membership);
  const members: string[] = [];
  for (const r of Object.values(project.relationships)) {
    if (r.source !== plateauId || !allowed.has(r.type) || r.target === plateauId) continue;
    const target = project.elements[r.target];
    if (!target || target.type === JUNCTION_TYPE) continue;
    members.push(target.id);
  }
  return sortByName(project, members);
}

export interface StateComparison {
  a: string;
  b: string;
  membership: RelationshipTypeId[];
  /** Members of A that are not members of B (sorted by name, then id). */
  onlyA: string[];
  /** Members of B that are not members of A (sorted by name, then id). */
  onlyB: string[];
  /** Members of both states (sorted by name, then id). */
  both: string[];
  /** a/b ids that are not plateaus in the model, de-duplicated, in argument order (a, then b). */
  unknown: string[];
}

/** Compare the architecture states of two plateaus under the membership convention. */
export function compareStates(
  project: Project,
  plateauA: string,
  plateauB: string,
  membership: RelationshipTypeId[] = STATE_MEMBERSHIP,
): StateComparison {
  const a = architectureStateMembers(project, plateauA, membership);
  const b = architectureStateMembers(project, plateauB, membership);
  const inA = new Set(a);
  const inB = new Set(b);
  const unknown = [...new Set([plateauA, plateauB].filter((id) => !isPlateau(project, id)))];
  return {
    a: plateauA,
    b: plateauB,
    membership: [...membership],
    onlyA: a.filter((id) => !inB.has(id)),
    onlyB: b.filter((id) => !inA.has(id)),
    both: a.filter((id) => inB.has(id)),
    unknown,
  };
}
