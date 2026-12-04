import type { DomainId, EditionMappingEntry } from '../edition.ts';
import { SRC_BIZZDESIGN, SRC_C226_IMPLEMENTER, SRC_C260_SUMMARY, SRC_LINKED_ARCHI } from './sources.ts';

/**
 * ArchiMate 3.2 (C226) concept inventory, used here only as the base for the
 * C260 derivation and the future migration preview (PLAN.md 2.2). Authoring 3.2 is
 * unsupported in this build. Status of every record: provisional.
 */
export interface Legacy32Type {
  id: string;
  name: string;
  layer: 'business' | 'application' | 'technology' | 'physical' | 'motivation' | 'strategy' | 'implementation-migration' | 'other';
}

export const ARCHIMATE_32_TYPES: Legacy32Type[] = [
  // Business layer (13)
  { id: 'business-actor', name: 'Business Actor', layer: 'business' },
  { id: 'business-role', name: 'Business Role', layer: 'business' },
  { id: 'business-collaboration', name: 'Business Collaboration', layer: 'business' },
  { id: 'business-interface', name: 'Business Interface', layer: 'business' },
  { id: 'business-process', name: 'Business Process', layer: 'business' },
  { id: 'business-function', name: 'Business Function', layer: 'business' },
  { id: 'business-interaction', name: 'Business Interaction', layer: 'business' },
  { id: 'business-event', name: 'Business Event', layer: 'business' },
  { id: 'business-service', name: 'Business Service', layer: 'business' },
  { id: 'business-object', name: 'Business Object', layer: 'business' },
  { id: 'contract', name: 'Contract', layer: 'business' },
  { id: 'representation', name: 'Representation', layer: 'business' },
  { id: 'product', name: 'Product', layer: 'business' },
  // Application layer (9)
  { id: 'application-component', name: 'Application Component', layer: 'application' },
  { id: 'application-collaboration', name: 'Application Collaboration', layer: 'application' },
  { id: 'application-interface', name: 'Application Interface', layer: 'application' },
  { id: 'application-function', name: 'Application Function', layer: 'application' },
  { id: 'application-interaction', name: 'Application Interaction', layer: 'application' },
  { id: 'application-process', name: 'Application Process', layer: 'application' },
  { id: 'application-event', name: 'Application Event', layer: 'application' },
  { id: 'application-service', name: 'Application Service', layer: 'application' },
  { id: 'data-object', name: 'Data Object', layer: 'application' },
  // Technology layer (13)
  { id: 'node', name: 'Node', layer: 'technology' },
  { id: 'device', name: 'Device', layer: 'technology' },
  { id: 'system-software', name: 'System Software', layer: 'technology' },
  { id: 'technology-collaboration', name: 'Technology Collaboration', layer: 'technology' },
  { id: 'technology-interface', name: 'Technology Interface', layer: 'technology' },
  { id: 'path', name: 'Path', layer: 'technology' },
  { id: 'communication-network', name: 'Communication Network', layer: 'technology' },
  { id: 'technology-function', name: 'Technology Function', layer: 'technology' },
  { id: 'technology-process', name: 'Technology Process', layer: 'technology' },
  { id: 'technology-interaction', name: 'Technology Interaction', layer: 'technology' },
  { id: 'technology-event', name: 'Technology Event', layer: 'technology' },
  { id: 'technology-service', name: 'Technology Service', layer: 'technology' },
  { id: 'artifact', name: 'Artifact', layer: 'technology' },
  // Physical elements (4)
  { id: 'equipment', name: 'Equipment', layer: 'physical' },
  { id: 'facility', name: 'Facility', layer: 'physical' },
  { id: 'distribution-network', name: 'Distribution Network', layer: 'physical' },
  { id: 'material', name: 'Material', layer: 'physical' },
  // Motivation (10)
  { id: 'stakeholder', name: 'Stakeholder', layer: 'motivation' },
  { id: 'driver', name: 'Driver', layer: 'motivation' },
  { id: 'assessment', name: 'Assessment', layer: 'motivation' },
  { id: 'goal', name: 'Goal', layer: 'motivation' },
  { id: 'outcome', name: 'Outcome', layer: 'motivation' },
  { id: 'principle', name: 'Principle', layer: 'motivation' },
  { id: 'requirement', name: 'Requirement', layer: 'motivation' },
  { id: 'constraint', name: 'Constraint', layer: 'motivation' },
  { id: 'meaning', name: 'Meaning', layer: 'motivation' },
  { id: 'value', name: 'Value', layer: 'motivation' },
  // Strategy (4)
  { id: 'resource', name: 'Resource', layer: 'strategy' },
  { id: 'capability', name: 'Capability', layer: 'strategy' },
  { id: 'value-stream', name: 'Value Stream', layer: 'strategy' },
  { id: 'course-of-action', name: 'Course of Action', layer: 'strategy' },
  // Implementation and migration (5)
  { id: 'work-package', name: 'Work Package', layer: 'implementation-migration' },
  { id: 'deliverable', name: 'Deliverable', layer: 'implementation-migration' },
  { id: 'implementation-event', name: 'Implementation Event', layer: 'implementation-migration' },
  { id: 'plateau', name: 'Plateau', layer: 'implementation-migration' },
  { id: 'gap', name: 'Gap', layer: 'implementation-migration' },
  // Composite (2)
  { id: 'grouping', name: 'Grouping', layer: 'other' },
  { id: 'location', name: 'Location', layer: 'other' },
];

const merged = (from: string, to: string, ctx: DomainId): EditionMappingEntry => ({
  from,
  to,
  kind: 'merged',
  domainContext: ctx,
  sources: [SRC_C260_SUMMARY],
});

const removed = (from: string, suggestion: string): EditionMappingEntry => ({
  from,
  to: null,
  kind: 'removed',
  suggestion,
  sources: [SRC_C260_SUMMARY, SRC_BIZZDESIGN, SRC_LINKED_ARCHI],
});

/**
 * 3.2 → 4 type mapping, from the publisher's public change list. Migration that uses
 * this table must still show every merged/removed record for review (PLAN.md 2.2).
 */
export const MAPPING_32_TO_4: EditionMappingEntry[] = [
  ...ARCHIMATE_32_TYPES.filter(
    (t) =>
      !/^(business|application|technology)-(role|collaboration|process|function|interaction|event|service)$/.test(t.id) &&
      !['contract', 'representation', 'constraint', 'gap', 'implementation-event', 'path'].includes(t.id),
  ).map<EditionMappingEntry>((t) => ({ from: t.id, to: t.id, kind: 'same', sources: [SRC_C226_IMPLEMENTER] })),
  merged('business-role', 'role', 'business'),
  merged('business-collaboration', 'collaboration', 'business'),
  merged('application-collaboration', 'collaboration', 'application'),
  merged('technology-collaboration', 'collaboration', 'technology'),
  ...(['business', 'application', 'technology'] as const).flatMap((d) =>
    (['process', 'function', 'event', 'service'] as const).map((b) => merged(`${d}-${b}`, b, d)),
  ),
  merged('implementation-event', 'event', 'implementation-migration'),
  { from: 'path', to: 'path', kind: 'moved', domainContext: 'technology', sources: [SRC_C260_SUMMARY] },
  removed('business-interaction', 'Process (or Function) assigned from a Collaboration with at least two participants.'),
  removed('application-interaction', 'Process (or Function) assigned from a Collaboration with at least two participants.'),
  removed('technology-interaction', 'Process (or Function) assigned from a Collaboration with at least two participants.'),
  removed('constraint', 'Requirement, optionally specialized as a constraint.'),
  removed('contract', 'Business Object, optionally specialized as a contract.'),
  removed('gap', 'Assessment of the difference between Plateaus (sources differ: some also suggest Deliverable).'),
  removed('representation', 'Material for physical form; Data Object or Artifact for digital form.'),
];

/* ── ArchiMate 4 → 3.2 (for tools that read 3.2, such as Archi) ─────────────────────────── */

/**
 * How an ArchiMate 4 element is expressed in 3.2:
 * - same: the type exists unchanged;
 * - split: a Common Domain type becomes the layer type its domain context names;
 * - restored: a 3.2 type removed in ArchiMate 4 comes back from its specialization (an import
 *   keeps the 3.x type name there, e.g. a Business Object specialized as "Contract");
 * - defaulted: a Common Domain type without a business, application or technology context
 *   becomes the business type;
 * - approximated: 3.2 has no equivalent, the nearest type is used.
 */
export type Legacy32MappingKind = 'same' | 'split' | 'restored' | 'defaulted' | 'approximated';

export interface Legacy32Mapping {
  /** 3.2 type id (kebab case), or 'and-junction' / 'or-junction'. */
  id: string;
  name: string;
  kind: Legacy32MappingKind;
  /** Plain-language reason, shown in the inspector and the export preview. */
  note: string;
  /** True when the specialization was used to restore the type (it is then not exported). */
  usesSpecialization?: boolean;
}

const LAYERS = ['business', 'application', 'technology'] as const;
const LAYER_NAME: Record<(typeof LAYERS)[number], string> = { business: 'business', application: 'application', technology: 'technology' };
const SPLIT_TYPES = new Set(['role', 'collaboration', 'process', 'function', 'event', 'service']);
/** Removed 3.2 types and the ArchiMate 4 types an import may have converted them to. */
const RESTORABLE: Record<string, string[]> = {
  contract: ['business-object'],
  constraint: ['requirement'],
  gap: ['assessment', 'deliverable'],
  representation: ['material', 'data-object', 'artifact'],
  'business-interaction': ['process', 'function'],
  'application-interaction': ['process', 'function'],
  'technology-interaction': ['process', 'function'],
};
const TYPE32_BY_ID = new Map(ARCHIMATE_32_TYPES.map((t) => [t.id, t]));
const name32 = (id: string) => TYPE32_BY_ID.get(id)?.name ?? id;

/**
 * The 3.2 type for an ArchiMate 4 element, or null when the type is unknown. Junctions use the
 * literal type id 'junction' (JUNCTION_TYPE in editions/index.ts).
 */
export function legacy32TypeFor(el: { type: string; domainContext?: string; specialization?: string; junctionType?: 'and' | 'or' }): Legacy32Mapping | null {
  if (el.type === 'junction') {
    const and = (el.junctionType ?? 'and') === 'and';
    return { id: and ? 'and-junction' : 'or-junction', name: and ? 'And Junction' : 'Or Junction', kind: 'same', note: 'Junctions exist in 3.2.' };
  }
  const spec = el.specialization?.trim().toLowerCase();
  if (spec) {
    for (const [id, from] of Object.entries(RESTORABLE)) {
      if (name32(id).toLowerCase() === spec && from.includes(el.type)) {
        return { id, name: name32(id), kind: 'restored', note: `Specialized as “${name32(id)}”, a 3.2 type that ArchiMate 4 removed, so it is written as ${name32(id)}.`, usesSpecialization: true };
      }
    }
  }
  if (SPLIT_TYPES.has(el.type)) {
    const base = el.type;
    const ctx = el.domainContext;
    if (base === 'event' && ctx === 'implementation-migration') {
      return { id: 'implementation-event', name: name32('implementation-event'), kind: 'split', note: 'Event with the implementation and migration context is an Implementation Event in 3.2.' };
    }
    if (ctx && (LAYERS as readonly string[]).includes(ctx)) {
      const layer = ctx as (typeof LAYERS)[number];
      if (base === 'role' && layer !== 'business') {
        return { id: 'business-role', name: name32('business-role'), kind: 'approximated', note: `ArchiMate 3.2 has no ${LAYER_NAME[layer]} role; Business Role is the nearest type.` };
      }
      const id = `${layer}-${base}`;
      return { id, name: name32(id), kind: 'split', note: `${name32(id).split(' ').slice(1).join(' ')} with the ${LAYER_NAME[layer]} domain context corresponds to ${name32(id)} in 3.2.` };
    }
    const id = `business-${base}`;
    return {
      id,
      name: name32(id),
      kind: 'defaulted',
      note: `No business, application or technology domain context is set, so ${name32(id)} is used. Set the domain context to choose the layer.`,
    };
  }
  if (el.type === 'path') return { id: 'path', name: 'Path', kind: 'same', note: 'Path is a technology element in 3.2.' };
  if (TYPE32_BY_ID.has(el.type)) return { id: el.type, name: name32(el.type), kind: 'same', note: 'Same type in 3.2.' };
  return null;
}

/** The 3.2 names an ArchiMate 4 type can take (for palette hints). */
export function legacy32NamesFor(type: string): string {
  if (type === 'junction') return 'And Junction or Or Junction';
  if (SPLIT_TYPES.has(type)) {
    const layers = type === 'role' ? ['business'] : LAYERS;
    const names = layers.map((l) => name32(`${l}-${type}`));
    if (type === 'event') names.push(name32('implementation-event'));
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}, by domain context`;
  }
  return TYPE32_BY_ID.has(type) ? name32(type) : '—';
}
