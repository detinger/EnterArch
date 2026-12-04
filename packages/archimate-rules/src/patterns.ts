import {
  SRC_C226_IMPLEMENTER,
  SRC_C260_SUMMARY,
  SRC_LINKED_ARCHI,
  type RelationshipTypeId,
  type ReviewStatus,
  type SourceRef,
} from '@enterarch/archimate-core';

/**
 * PROVISIONAL relationship patterns for the ArchiMate 4 pre-release rules package.
 *
 * These patterns are EnterArch-authored metamodel generalizations, written from
 * implementer knowledge of C226 and adjusted for the public C260 change list. They are
 * NOT a transcription of the C260 Appendix B tables, which require the licensed text.
 * Phase 2 replaces this file with an independently transcribed, reviewed matrix; the
 * engine API stays the same.
 */

export type Basis =
  /** A relationship the metamodel states directly. */
  | 'direct'
  /** Eligible only as a derivation over a chain of direct relationships. */
  | 'derived-eligible';

export interface TypeSet {
  /** Explicit type ids. */
  types?: readonly string[];
  /** Any element type in the edition (excluding junction). */
  any?: true;
}

export interface RulePattern {
  id: string;
  relationships: readonly RelationshipTypeId[];
  source: TypeSet;
  /** 'same' means the target must have the same type as the source. */
  target: TypeSet | 'same';
  basis: Basis;
  explanation: string;
  status: ReviewStatus;
  sources: SourceRef[];
  note?: string;
}

// ── Type sets (ArchiMate 4 provisional inventory) ──────────────────────────
export const INTERFACES = ['business-interface', 'application-interface', 'technology-interface'] as const;
export const TECH_ACTIVE = ['node', 'device', 'system-software', 'communication-network', 'equipment', 'facility', 'distribution-network'] as const;
export const INTERNAL_ACTIVE = ['role', 'collaboration', 'business-actor', 'application-component', 'path', ...TECH_ACTIVE] as const;
export const ACTIVE = [...INTERNAL_ACTIVE, ...INTERFACES] as const;
export const INTERNAL_BEHAVIOR = ['process', 'function'] as const;
export const BEHAVIOR = ['process', 'function', 'event', 'service'] as const;
export const PASSIVE = ['business-object', 'data-object', 'artifact', 'material'] as const;
export const CORE = [...ACTIVE, ...BEHAVIOR, ...PASSIVE, 'product'] as const;
export const STRATEGY = ['resource', 'capability', 'value-stream', 'course-of-action'] as const;
export const MOTIVATION = ['stakeholder', 'driver', 'assessment', 'goal', 'outcome', 'principle', 'requirement', 'meaning', 'value'] as const;
export const IMPLEMENTATION = ['work-package', 'deliverable', 'plateau'] as const;

const P: SourceRef[] = [
  {
    kind: 'enterarch',
    title: 'EnterArch provisional metamodel pattern',
    note: 'Generalized from implementer knowledge of C226; not a transcription of C260 Appendix B.',
  },
  SRC_C226_IMPLEMENTER,
];
const P260: SourceRef[] = [...P, SRC_C260_SUMMARY];

const rule = (
  id: string,
  relationships: readonly RelationshipTypeId[],
  source: TypeSet,
  target: TypeSet | 'same',
  basis: Basis,
  explanation: string,
  extra: Partial<RulePattern> = {},
): RulePattern => ({ id, relationships, source, target, basis, explanation, status: 'provisional', sources: P, ...extra });

const t = (...types: readonly string[]): TypeSet => ({ types });

export const ARCHIMATE_4_PATTERNS: RulePattern[] = [
  // ── Structural: composition and aggregation ─────────────────────────────
  rule('A4-S01', ['composition', 'aggregation'], { any: true }, 'same', 'direct',
    'A concept may be composed of, or aggregate, concepts of the same type.'),
  rule('A4-S02', ['composition', 'aggregation'], t('business-actor', 'role', 'collaboration'), t('business-interface'), 'direct',
    'Business active structure exposes business interfaces as its parts.'),
  rule('A4-S03', ['composition', 'aggregation'], t('application-component', 'role', 'collaboration'), t('application-interface'), 'direct',
    'An application component exposes application interfaces as its parts.'),
  rule('A4-S04', ['composition', 'aggregation'], t('node', 'device', 'system-software', 'equipment', 'facility', 'role', 'collaboration'), t('technology-interface'), 'direct',
    'Technology active structure exposes technology interfaces as its parts.'),
  rule('A4-S05', ['aggregation'], t('collaboration'), t('role', 'business-actor', 'application-component', 'node', 'device', 'system-software', 'equipment', 'facility'), 'direct',
    'A collaboration aggregates the active structure elements that take part in it.', { sources: P260 }),
  rule('A4-S06', ['composition', 'aggregation'], t('node'), t('device', 'system-software', 'equipment', 'facility', 'path', 'communication-network'), 'direct',
    'A node can be built from devices, system software and other technology structure.'),
  rule('A4-S07', ['composition', 'aggregation'], t('facility'), t('equipment'), 'direct',
    'A facility can contain equipment.'),
  rule('A4-S08', ['composition', 'aggregation'], t('product'), t('service', 'process', 'function', ...PASSIVE), 'direct',
    'A product bundles services, behaviour and passive structure into one offering.'),
  rule('A4-S09', ['composition', 'aggregation'], t('grouping'), { any: true }, 'direct',
    'A grouping can contain any concept.'),
  rule('A4-S10', ['aggregation'], t('location'), t(...CORE, ...STRATEGY, ...IMPLEMENTATION), 'direct',
    'A location aggregates what is situated or performed there.'),
  rule('A4-S11', ['composition', 'aggregation'], t('plateau'), t(...CORE, ...STRATEGY), 'direct',
    'A plateau groups the concepts that make up an architecture state.'),

  // ── Structural: assignment ──────────────────────────────────────────────
  rule('A4-A01', ['assignment'], t(...INTERNAL_ACTIVE), t('process', 'function', 'event'), 'direct',
    'Internal active structure performs internal behaviour or raises events.'),
  rule('A4-A02', ['assignment'], t(...INTERFACES), t('service'), 'direct',
    'An interface exposes a service to its environment.'),
  rule('A4-A03', ['assignment'], t(...INTERNAL_ACTIVE), t('service'), 'derived-eligible',
    'Active structure can be derived as responsible for a service it ultimately provides.'),
  rule('A4-A04', ['assignment'], t('business-actor', 'collaboration', 'application-component', 'node', 'device', 'system-software', 'equipment', 'facility'), t('role'), 'direct',
    'Active structure can be assigned to a generic role.', { sources: P260 }),
  rule('A4-A05', ['assignment'], t('node', 'device', 'system-software'), t('artifact'), 'direct',
    'An artifact is deployed on a node, device or system software.'),
  rule('A4-A06', ['assignment'], t('node', 'device'), t('system-software'), 'direct',
    'System software is deployed on a node or device.'),
  rule('A4-A07', ['assignment'], t('equipment', 'facility'), t('material'), 'direct',
    'Equipment and facilities handle or store material.'),
  rule('A4-A08', ['assignment'], t('business-actor', 'role', 'collaboration'), t('work-package'), 'direct',
    'An actor or role is responsible for a work package.'),
  rule('A4-A09', ['assignment'], t('resource'), t('capability'), 'direct',
    'A resource is assigned to the capability that uses it.'),
  rule('A4-A10', ['assignment'], t('application-component', 'business-actor'), t('data-object', 'business-object'), 'direct',
    'Assignment of active structure to passive structure (single secondary source).', {
      status: 'unresolved',
      sources: [...P, SRC_LINKED_ARCHI],
      note: 'Reported by one secondary source as new in C260; not corroborated. Verify before release.',
    }),

  // ── Structural: realization ─────────────────────────────────────────────
  rule('A4-R01', ['realization'], t(...INTERNAL_BEHAVIOR), t('service'), 'direct',
    'Internal behaviour realizes the service it makes available.'),
  rule('A4-R02', ['realization'], t(...INTERNAL_BEHAVIOR), t(...INTERNAL_BEHAVIOR), 'direct',
    'More concrete behaviour (for example an automated process) realizes more abstract behaviour.'),
  rule('A4-R03', ['realization'], t('data-object'), t('business-object'), 'direct',
    'A data object realizes a business object.'),
  rule('A4-R04', ['realization'], t('artifact'), t('data-object', 'business-object', 'application-component', 'system-software'), 'direct',
    'An artifact physically realizes data, components or system software.'),
  rule('A4-R05', ['realization'], t(...INTERNAL_ACTIVE.filter((x) => x !== 'path')), t('path'), 'direct',
    'Active structure realizes a path (replaces 3.2 aggregation from path).', { sources: P260 }),
  rule('A4-R06', ['realization'], t(...CORE, ...STRATEGY, ...IMPLEMENTATION), t('requirement'), 'direct',
    'Architecture elements realize the requirements they satisfy.'),
  rule('A4-R07', ['realization'], t('requirement'), t('outcome', 'goal', 'principle'), 'direct',
    'Requirements realize outcomes, goals and principles.'),
  rule('A4-R08', ['realization'], t('principle'), t('outcome', 'goal'), 'direct',
    'Principles realize outcomes and goals.'),
  rule('A4-R09', ['realization'], t('outcome'), t('goal'), 'direct',
    'Outcomes realize goals.'),
  rule('A4-R10', ['realization'], t(...INTERNAL_BEHAVIOR, 'service', ...INTERNAL_ACTIVE), t('capability'), 'direct',
    'Behaviour and active structure realize capabilities.'),
  rule('A4-R11', ['realization'], t(...ACTIVE, ...PASSIVE, 'product'), t('resource'), 'direct',
    'Structure elements realize resources.'),
  rule('A4-R12', ['realization'], t(...INTERNAL_BEHAVIOR), t('value-stream'), 'direct',
    'Behaviour realizes value stream stages.'),
  rule('A4-R13', ['realization'], t('capability', 'resource'), t('course-of-action'), 'direct',
    'Capabilities and resources realize a course of action.'),
  rule('A4-R14', ['realization'], t('course-of-action'), t('outcome', 'goal'), 'direct',
    'A course of action realizes outcomes and goals.'),
  rule('A4-R15', ['realization'], t('work-package'), t('deliverable'), 'direct',
    'A work package produces deliverables.'),
  rule('A4-R16', ['realization'], t('deliverable'), t(...CORE, ...STRATEGY, 'plateau'), 'direct',
    'A deliverable realizes architecture elements and plateaus.'),

  // ── Dependency: serving ─────────────────────────────────────────────────
  rule('A4-V01', ['serving'], t('service'), t('process', 'function', 'service', ...INTERNAL_ACTIVE), 'direct',
    'A service serves behaviour and active structure that use it.'),
  rule('A4-V02', ['serving'], t(...INTERFACES), t(...INTERNAL_ACTIVE), 'direct',
    'An interface serves the users or systems that access it.'),
  rule('A4-V03', ['serving'], t(...INTERNAL_BEHAVIOR), t(...INTERNAL_BEHAVIOR, ...INTERNAL_ACTIVE), 'derived-eligible',
    'Behaviour serves other behaviour or structure through a derived service.'),
  rule('A4-V04', ['serving'], t(...INTERNAL_ACTIVE), t(...INTERNAL_ACTIVE, ...INTERNAL_BEHAVIOR), 'derived-eligible',
    'Active structure serves other structure or behaviour through a derived service.'),
  rule('A4-V05', ['serving'], t(...INTERFACES), t(...INTERNAL_BEHAVIOR), 'derived-eligible',
    'An interface serves behaviour through a derived service.'),
  rule('A4-V06', ['serving'], t('capability'), t('capability', 'value-stream'), 'direct',
    'A capability serves other capabilities and value stream stages.'),

  // ── Dependency: access ──────────────────────────────────────────────────
  rule('A4-C01', ['access'], t(...BEHAVIOR), t(...PASSIVE), 'direct',
    'Behaviour reads or writes passive structure.'),
  rule('A4-C02', ['access'], t(...ACTIVE), t(...PASSIVE), 'derived-eligible',
    'Active structure accesses passive structure through the behaviour it performs.'),

  // ── Dependency: influence ───────────────────────────────────────────────
  rule('A4-N01', ['influence'], t(...MOTIVATION), t(...MOTIVATION), 'direct',
    'Motivation elements influence one another, optionally with a strength.'),
  rule('A4-N02', ['influence'], t(...CORE, ...STRATEGY, ...IMPLEMENTATION), t(...MOTIVATION), 'derived-eligible',
    'Architecture elements influence motivation elements.'),

  // ── Dynamic: triggering and flow ────────────────────────────────────────
  rule('A4-T01', ['triggering'], t('process', 'function', 'event'), t('process', 'function', 'event'), 'direct',
    'Behaviour and events trigger subsequent behaviour.'),
  rule('A4-T02', ['triggering'], t('work-package', 'event'), t('work-package', 'event'), 'direct',
    'Work packages and events trigger one another in a migration plan.'),
  rule('A4-T03', ['triggering'], t('plateau'), t('plateau'), 'direct',
    'One plateau precedes another.'),
  rule('A4-T04', ['triggering', 'flow'], t('capability'), t('capability'), 'direct',
    'Capabilities trigger or flow to one another.'),
  rule('A4-T05', ['triggering', 'flow'], t('value-stream'), t('value-stream'), 'direct',
    'Value stream stages trigger or flow to one another.'),
  rule('A4-T06', ['triggering'], t(...INTERNAL_ACTIVE, 'service'), t(...INTERNAL_ACTIVE, 'service'), 'derived-eligible',
    'Structure or services trigger one another through the behaviour they perform.'),
  rule('A4-F01', ['flow'], t('process', 'function', 'service'), t('process', 'function', 'service'), 'direct',
    'Behaviour passes something to other behaviour.', { note: 'Flow to and from events is excluded pending review.' }),
  rule('A4-F02', ['flow'], t(...INTERNAL_ACTIVE), t(...INTERNAL_ACTIVE), 'derived-eligible',
    'Structure exchanges something through the behaviour it performs.'),

  // ── Other ───────────────────────────────────────────────────────────────
  rule('A4-X01', ['specialization'], { any: true }, 'same', 'direct',
    'Specialization is only defined between concepts of the same type.'),
  rule('A4-O01', ['association'], { any: true }, { any: true }, 'direct',
    'Association may relate any two concepts when no more specific relationship applies.'),
];

/** Junction rule: applies when either endpoint is a junction. */
export const JUNCTION_RULE: RulePattern = {
  id: 'A4-J01',
  relationships: ['assignment', 'realization', 'serving', 'access', 'influence', 'triggering', 'flow', 'association'],
  source: { any: true },
  target: { any: true },
  basis: 'direct',
  explanation:
    'Junctions combine relationships of one type. Legality is checked across the junction between the non-junction ends.',
  status: 'unresolved',
  sources: [SRC_C226_IMPLEMENTER],
  note: 'Public C260 sources do not describe junctions.',
};

export const RELATIONSHIP_LETTERS: Record<RelationshipTypeId, string> = {
  composition: 'c',
  aggregation: 'g',
  assignment: 'i',
  realization: 'r',
  serving: 'v',
  access: 'a',
  influence: 'n',
  triggering: 't',
  flow: 'f',
  specialization: 's',
  association: 'o',
};

export const RELATIONSHIP_ORDER: RelationshipTypeId[] = [
  'composition',
  'aggregation',
  'assignment',
  'realization',
  'serving',
  'access',
  'influence',
  'triggering',
  'flow',
  'specialization',
  'association',
];
