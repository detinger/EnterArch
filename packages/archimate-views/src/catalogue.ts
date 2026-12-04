import type { GeneratedViewQueryInput, LayoutOptionsInput, ReviewStatus } from '@enterarch/archimate-core';
import { DEPENDENCY_POLICY, IMPACT_POLICY } from '@enterarch/analysis';

/**
 * Catalogue of EnterArch-generated views (PLAN.md 2.4: identify official example viewpoints
 * and EnterArch-generated views by source and purpose). Every entry is an EnterArch product
 * decision, written for EnterArch; none reproduces a C260 example viewpoint.
 */

export type CatalogueFamily = 'domain' | 'network' | 'portfolio' | 'intent' | 'service' | 'organization' | 'information' | 'migration' | 'dependency';

export interface CatalogueEntry {
  id: string;
  name: string;
  purpose: string;
  family: CatalogueFamily;
  source: 'enterarch-generated';
  status: ReviewStatus;
  /** Input the user must give before the view can be resolved (see `instantiate`). */
  needs?: 'focus' | 'state';
  query: GeneratedViewQueryInput;
  layout: LayoutOptionsInput;
  /** Conventions the entry relies on, in plain language. */
  note?: string;
}

export const OFFICIAL_VIEWPOINTS_NOTE =
  'The example viewpoints of the ArchiMate 4 specification (C260) are not included: their definitions require the licensed specification text. The entries here are EnterArch-generated views, identified by their source and purpose (PLAN.md 2.4); they are EnterArch conventions, not official viewpoints.';

const entry = (e: Omit<CatalogueEntry, 'source' | 'status'>): CatalogueEntry => ({ source: 'enterarch-generated', status: 'provisional', ...e });

export const VIEW_CATALOGUE: CatalogueEntry[] = [
  entry({
    id: 'domain-overview',
    name: 'Domain overview',
    purpose: 'See every element of the model at once, grouped by the domain it belongs to.',
    family: 'domain',
    query: {},
    layout: { kind: 'domain-bands' },
    note: 'Common Domain elements are placed in their declared domain context; elements without one stay in the Common band.',
  }),
  entry({
    id: 'network-graph',
    name: 'Network graph',
    purpose: 'Follow the whole web of relationships, with sources drawn before their targets.',
    family: 'network',
    query: {},
    layout: { kind: 'layered' },
    note: 'Layers follow relationship direction (source above target) for every relationship type; this is a drawing convention, not a dependency claim.',
  }),
  entry({
    id: 'capability-map',
    name: 'Capability map',
    purpose: 'Review capabilities, value streams, resources and courses of action together with what realizes them.',
    family: 'portfolio',
    query: {
      elementTypes: ['capability', 'value-stream', 'resource', 'course-of-action'],
      expand: [{ relationshipTypes: ['realization'], direction: 'in' }],
    },
    layout: { kind: 'domain-bands' },
    note: 'Adds the elements that directly realize a strategy element (one hop, not repeated).',
  }),
  entry({
    id: 'motivation',
    name: 'Motivation',
    purpose: 'Trace stakeholders, drivers, goals and requirements to the elements that realize or influence them.',
    family: 'intent',
    query: {
      domains: ['motivation'],
      expand: [
        { relationshipTypes: ['realization'], direction: 'in' },
        { relationshipTypes: ['influence'], direction: 'both' },
      ],
    },
    layout: { kind: 'domain-bands' },
    note: 'Adds the elements that directly realize a motivation element and those that influence it or are influenced by it (one hop each).',
  }),
  entry({
    id: 'application-landscape',
    name: 'Application landscape',
    purpose: 'List the application components, interfaces, data and application-context behaviour of the model.',
    family: 'portfolio',
    query: { domains: ['application'] },
    layout: { kind: 'domain-bands' },
    note: 'Includes Common Domain elements declared in the application context.',
  }),
  entry({
    id: 'technology-landscape',
    name: 'Technology landscape',
    purpose: 'List the nodes, devices, networks, artifacts, physical elements and technology-context behaviour of the model.',
    family: 'portfolio',
    query: { domains: ['technology'] },
    layout: { kind: 'domain-bands' },
    note: 'Includes Common Domain elements declared in the technology context.',
  }),
  entry({
    id: 'service-providers-consumers',
    name: 'Service providers and consumers',
    purpose: 'Show each service between the elements that provide it and the elements it serves.',
    family: 'service',
    query: {
      elementTypes: ['service'],
      expand: [
        { relationshipTypes: ['realization', 'assignment'], direction: 'in' },
        { relationshipTypes: ['serving'], direction: 'out' },
      ],
    },
    layout: { kind: 'layered' },
    note: 'Providers realize or are assigned to a service (incoming realization or assignment); consumers are what the service serves (outgoing serving). Layers put providers above services and services above consumers.',
  }),
  entry({
    id: 'organization',
    name: 'Organization',
    purpose: 'Show actors, roles, collaborations and locations with the responsibilities assigned to them.',
    family: 'organization',
    query: {
      elementTypes: ['business-actor', 'role', 'collaboration', 'location'],
      expand: [{ relationshipTypes: ['assignment'], direction: 'out' }],
    },
    layout: { kind: 'layered' },
    note: 'Responsibilities are the elements an actor, role or collaboration is assigned to (outgoing assignment). Roles and collaborations of every domain context are included.',
  }),
  entry({
    id: 'information',
    name: 'Information',
    purpose: 'Show business objects, data objects, artifacts and material with the behaviour that accesses them and what realizes them.',
    family: 'information',
    query: {
      elementTypes: ['business-object', 'data-object', 'artifact', 'material'],
      expand: [
        { relationshipTypes: ['access'], direction: 'in' },
        { relationshipTypes: ['realization'], direction: 'both' },
      ],
    },
    layout: { kind: 'domain-bands' },
    note: 'Accessors are the sources of access relationships to an information element, whatever the access mode; realization is followed one hop in both directions.',
  }),
  entry({
    id: 'migration',
    name: 'Migration',
    purpose: 'Lay out plateaus, work packages, deliverables and events from left to right along their triggering and realization.',
    family: 'migration',
    query: {
      elementTypes: ['plateau', 'work-package', 'deliverable', 'event'],
      relationshipTypes: ['triggering', 'realization', 'association', 'composition', 'aggregation'],
    },
    layout: { kind: 'layered', orientation: 'horizontal' },
    note: 'Events of every domain context are included. Left-to-right order follows relationship direction, not dates.',
  }),
  entry({
    id: 'dependency-tree',
    name: 'Dependency tree',
    purpose: 'Answer “what does this element depend on?” up to three steps away.',
    family: 'dependency',
    needs: 'focus',
    query: { focus: { elementIds: [], direction: 'upstream', depth: 3, policyId: DEPENDENCY_POLICY.id } },
    layout: { kind: 'tree' },
    note: `Upstream under ${DEPENDENCY_POLICY.name}: structural and serving relationships only. The tree is drawn from the focus elements regardless of relationship direction; other relationships between shown elements are still drawn.`,
  }),
  entry({
    id: 'impact-tree',
    name: 'Impact tree',
    purpose: 'Answer “what is affected if this element fails?” up to three steps away.',
    family: 'dependency',
    needs: 'focus',
    query: { focus: { elementIds: [], direction: 'downstream', depth: 3, policyId: IMPACT_POLICY.id } },
    layout: { kind: 'tree' },
    note: `Downstream under ${IMPACT_POLICY.name}. The tree is drawn from the focus elements regardless of relationship direction; other relationships between shown elements are still drawn.`,
  }),
  entry({
    id: 'architecture-state',
    name: 'Architecture state',
    purpose: 'Show the elements that make up one plateau’s architecture state, grouped by domain.',
    family: 'migration',
    needs: 'state',
    query: { architectureState: '' },
    layout: { kind: 'domain-bands' },
    note: 'Members are the elements the plateau is directly composed of or aggregates (STATE_MEMBERSHIP); membership is not transitive.',
  }),
];

export function catalogueEntry(id: string): CatalogueEntry | undefined {
  return VIEW_CATALOGUE.find((e) => e.id === id);
}

/**
 * Fill an entry's `needs` and return independent copies of its query and layout:
 * focus → query.focus.elementIds (and layout.rootIds for a tree layout); state →
 * query.architectureState. Throws an Error naming the entry when a required input is
 * missing or empty. Inputs an entry does not need are ignored.
 */
export function instantiate(
  entry: CatalogueEntry,
  input: { focusIds?: string[]; stateId?: string } = {},
): { query: GeneratedViewQueryInput; layout: LayoutOptionsInput } {
  const query = structuredClone(entry.query);
  const layout = structuredClone(entry.layout);
  if (entry.needs === 'focus') {
    const focusIds = [...new Set((input.focusIds ?? []).filter((id) => id.trim() !== ''))];
    if (!focusIds.length) throw new Error(`The “${entry.name}” view needs at least one focus element.`);
    query.focus = { direction: 'downstream', depth: 3, ...query.focus, elementIds: focusIds };
    if (layout.kind === 'tree') layout.rootIds = [...focusIds];
  }
  if (entry.needs === 'state') {
    const stateId = input.stateId?.trim();
    if (!stateId) throw new Error(`The “${entry.name}” view needs a plateau whose architecture state it shows.`);
    query.architectureState = stateId;
  }
  return { query, layout };
}
