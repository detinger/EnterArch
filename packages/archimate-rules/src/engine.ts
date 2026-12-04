import {
  JUNCTION_TYPE,
  elementType,
  getEdition,
  relationshipType,
  typeLabel,
  type EditionId,
  type RelationshipTypeId,
  type ReviewStatus,
} from '@enterarch/archimate-core';
import {
  ARCHIMATE_4_PATTERNS,
  JUNCTION_RULE,
  RELATIONSHIP_LETTERS,
  RELATIONSHIP_ORDER,
  type RulePattern,
  type TypeSet,
} from './patterns.ts';

/**
 * Rule engine. One implementation serves the editor, assistant, validator, import and
 * publisher (PLAN.md 3.2). All answers carry the rules that justified them.
 */

export const RULES_PACKAGE = {
  edition: 'archimate-4' as EditionId,
  revision: 'rules-4.0.0-provisional.1',
  status: 'provisional' as ReviewStatus,
  basis:
    'EnterArch-authored metamodel patterns. Not a transcription of C260 Appendix B; requires licensed review (PLAN.md Phase 2).',
};

function patternsFor(edition: EditionId): RulePattern[] {
  if (edition !== 'archimate-4') throw new Error(`No rules package for ${edition} in this build.`);
  return ARCHIMATE_4_PATTERNS;
}

function inSet(edition: EditionId, set: TypeSet, typeId: string): boolean {
  if (typeId === JUNCTION_TYPE) return false;
  if (set.any) return Boolean(elementType(edition, typeId));
  return Boolean(set.types?.includes(typeId));
}

export interface RuleCheck {
  allowed: boolean;
  /** Rules that permit this triple (empty when not allowed). */
  rules: RulePattern[];
  /** Weakest review status among the justifying rules, or of the negative answer. */
  status: ReviewStatus;
  /** 'direct' if any direct rule applies, else 'derived-eligible'. */
  basis?: RulePattern['basis'];
  /** Plain-language reason, for both outcomes. */
  reason: string;
}

const STATUS_RANK: Record<ReviewStatus, number> = { unresolved: 0, provisional: 1, reviewed: 2 };

function weakest(statuses: ReviewStatus[]): ReviewStatus {
  return statuses.reduce<ReviewStatus>((a, b) => (STATUS_RANK[b] < STATUS_RANK[a] ? b : a), 'reviewed');
}

const cache = new Map<string, RuleCheck>();

export function checkRelationship(
  edition: EditionId,
  sourceType: string,
  relationship: RelationshipTypeId,
  targetType: string,
): RuleCheck {
  const key = `${edition}|${sourceType}|${relationship}|${targetType}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const result = computeCheck(edition, sourceType, relationship, targetType);
  cache.set(key, result);
  return result;
}

function computeCheck(edition: EditionId, sourceType: string, relationship: RelationshipTypeId, targetType: string): RuleCheck {
  const relDef = relationshipType(edition, relationship);
  if (!relDef) {
    return { allowed: false, rules: [], status: 'provisional', reason: `“${relationship}” is not a relationship type in ${getEdition(edition).name}.` };
  }
  for (const [end, type] of [['source', sourceType], ['target', targetType]] as const) {
    if (type !== JUNCTION_TYPE && !elementType(edition, type)) {
      return { allowed: false, rules: [], status: 'provisional', reason: `The ${end} type “${type}” is not in the ${getEdition(edition).name} inventory.` };
    }
  }

  if (sourceType === JUNCTION_TYPE || targetType === JUNCTION_TYPE) {
    const ok = JUNCTION_RULE.relationships.includes(relationship);
    return {
      allowed: ok,
      rules: ok ? [JUNCTION_RULE] : [],
      status: JUNCTION_RULE.status,
      basis: ok ? 'direct' : undefined,
      reason: ok
        ? `${relDef.name} may pass through a junction; the validator checks the ends on either side.`
        : `${relDef.name} cannot pass through a junction.`,
    };
  }

  const rules = patternsFor(edition).filter(
    (r) =>
      r.relationships.includes(relationship) &&
      inSet(edition, r.source, sourceType) &&
      (r.target === 'same' ? sourceType === targetType : inSet(edition, r.target, targetType)),
  );
  const s = typeLabel(edition, sourceType);
  const t = typeLabel(edition, targetType);
  if (rules.length > 0) {
    const basis = rules.some((r) => r.basis === 'direct') ? 'direct' : 'derived-eligible';
    return {
      allowed: true,
      rules,
      status: weakest(rules.map((r) => r.status)),
      basis,
      reason: `${relDef.reading.replace('{source}', s).replace('{target}', t)} — ${rules[0].explanation}${
        basis === 'derived-eligible' ? ' (eligible as a derived relationship)' : ''
      }`,
    };
  }
  return {
    allowed: false,
    rules: [],
    status: 'provisional',
    reason: `No ${getEdition(edition).name} rule in this build permits ${relDef.name} from ${s} to ${t}.`,
  };
}

/** Relationship types permitted for an ordered pair, in canonical order. */
export function allowedRelationships(edition: EditionId, sourceType: string, targetType: string): RelationshipTypeId[] {
  return RELATIONSHIP_ORDER.filter((r) => checkRelationship(edition, sourceType, r, targetType).allowed);
}

export interface ConnectOption {
  relationship: RelationshipTypeId;
  /** Candidate types at the other end, sorted deterministically. */
  types: { typeId: string; basis: RulePattern['basis']; status: ReviewStatus }[];
}

function allTypeIds(edition: EditionId): string[] {
  return getEdition(edition).elementTypes.map((t) => t.id);
}

/** “Connect from”: for a source type, which relationships lead to which target types. */
export function connectFromOptions(edition: EditionId, sourceType: string, opts: { includeAssociation?: boolean } = {}): ConnectOption[] {
  return RELATIONSHIP_ORDER.filter((r) => opts.includeAssociation || r !== 'association')
    .map((relationship) => ({
      relationship,
      types: allTypeIds(edition)
        .map((typeId) => ({ typeId, check: checkRelationship(edition, sourceType, relationship, typeId) }))
        .filter((x) => x.check.allowed)
        .map((x) => ({ typeId: x.typeId, basis: x.check.basis!, status: x.check.status })),
    }))
    .filter((o) => o.types.length > 0);
}

/** “Connect to”: for a target type, which relationships can arrive from which source types. */
export function connectToOptions(edition: EditionId, targetType: string, opts: { includeAssociation?: boolean } = {}): ConnectOption[] {
  return RELATIONSHIP_ORDER.filter((r) => opts.includeAssociation || r !== 'association')
    .map((relationship) => ({
      relationship,
      types: allTypeIds(edition)
        .map((typeId) => ({ typeId, check: checkRelationship(edition, typeId, relationship, targetType) }))
        .filter((x) => x.check.allowed)
        .map((x) => ({ typeId: x.typeId, basis: x.check.basis!, status: x.check.status })),
    }))
    .filter((o) => o.types.length > 0);
}

/**
 * Explains why a triple is excluded and offers alternatives: other relationships for
 * the same pair, or the same relationship in the opposite direction.
 */
export function explainExclusion(
  edition: EditionId,
  sourceType: string,
  relationship: RelationshipTypeId,
  targetType: string,
): { reason: string; alternatives: RelationshipTypeId[]; reverseAllowed: boolean } {
  const check = checkRelationship(edition, sourceType, relationship, targetType);
  const alternatives = allowedRelationships(edition, sourceType, targetType).filter(
    (r) => r !== relationship && r !== 'association',
  );
  const reverseAllowed = checkRelationship(edition, targetType, relationship, sourceType).allowed;
  return { reason: check.reason, alternatives, reverseAllowed };
}

/** Ordered pair matrix (letters), for the reference view and coverage report. */
export function buildMatrix(edition: EditionId): { types: string[]; cells: Record<string, string> } {
  const types = [...allTypeIds(edition), JUNCTION_TYPE];
  const cells: Record<string, string> = {};
  for (const s of types) {
    for (const t of types) {
      cells[`${s}|${t}`] = allowedRelationships(edition, s, t)
        .map((r) => RELATIONSHIP_LETTERS[r])
        .join('');
    }
  }
  return { types, cells };
}

export function rulesById(edition: EditionId): Map<string, RulePattern> {
  return new Map([...patternsFor(edition), JUNCTION_RULE].map((r) => [r.id, r]));
}

export function allRules(edition: EditionId): RulePattern[] {
  return [...patternsFor(edition), JUNCTION_RULE];
}
