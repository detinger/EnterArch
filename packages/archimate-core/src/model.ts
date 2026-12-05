import { z } from 'zod';

/**
 * Canonical contracts (PLAN.md 3.3). Zod schemas are the source of truth; TypeScript
 * types are inferred. Semantic references (relationship source/target) are kept
 * separate from occurrence references (view nodes/connections). React Flow state is
 * never part of this contract (PLAN.md 3.2).
 */

export const PROJECT_SCHEMA_VERSION = 1 as const;

export const PropertySchema = z.object({
  key: z.string().min(1).max(200),
  value: z.string().max(10_000),
  /** Optional unit for numeric values used by analysis (e.g. "h", "users", "EUR"). */
  unit: z.string().max(40).optional(),
});
export type Property = z.infer<typeof PropertySchema>;

export const DomainIdSchema = z.enum([
  'common',
  'strategy',
  'business',
  'application',
  'technology',
  'motivation',
  'implementation-migration',
  'other',
]);

export const ElementSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  name: z.string().max(500),
  documentation: z.string().max(100_000).default(''),
  properties: z.array(PropertySchema).default([]),
  /** Declared instance context for Common Domain types (PLAN.md 2.4). */
  domainContext: DomainIdSchema.optional(),
  /** Junction kind; only for type 'junction'. */
  junctionType: z.enum(['and', 'or']).optional(),
  /** Free specialization label (e.g. "Contract" on a Business Object). */
  specialization: z.string().max(200).optional(),
});
export type Element = z.infer<typeof ElementSchema>;

export const MultiplicitySchema = z.string().regex(/^(\d+|\*)(\.\.(\d+|\*))?$/, 'Use forms such as 1, *, 0..1 or 1..*');

export const RelationshipTypeIdSchema = z.enum([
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
]);

export const RelationshipSchema = z.object({
  id: z.string().min(1),
  type: RelationshipTypeIdSchema,
  /** Semantic references: element or relationship ids. */
  source: z.string().min(1),
  target: z.string().min(1),
  name: z.string().max(500).default(''),
  documentation: z.string().max(100_000).default(''),
  properties: z.array(PropertySchema).default([]),
  accessMode: z.enum(['access', 'read', 'write', 'readwrite']).optional(),
  influenceStrength: z.string().max(20).optional(),
  directed: z.boolean().optional(),
  sourceMultiplicity: MultiplicitySchema.optional(),
  targetMultiplicity: MultiplicitySchema.optional(),
  provenance: z
    .object({
      origin: z.enum(['user', 'import', 'example', 'migration']),
      createdAt: z.string(),
    })
    .default({ origin: 'user', createdAt: '1970-01-01T00:00:00.000Z' }),
});
export type Relationship = z.infer<typeof RelationshipSchema>;
export type RelationshipType = Relationship['type'];

export const PointSchema = z.object({ x: z.number(), y: z.number() });
export type Point = z.infer<typeof PointSchema>;

export const ViewNodeSchema = z.object({
  /** Occurrence id (distinct from the concept id). */
  id: z.string().min(1),
  conceptId: z.string().min(1),
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  /** Representation variant id from the notation registry. */
  variant: z.enum(['box', 'icon']).default('box'),
  locked: z.boolean().default(false),
  /**
   * Occurrence id of the node this one is nested inside, in the same view. Visual containment
   * only; the matching semantic relationship (composition/aggregation) lives in the model. The
   * node's x/y stay absolute to the view, as for every other node.
   */
  parentId: z.string().optional(),
});
export type ViewNode = z.infer<typeof ViewNodeSchema>;

export const ViewConnectionSchema = z.object({
  id: z.string().min(1),
  relationshipId: z.string().min(1),
  sourceNodeId: z.string().min(1),
  targetNodeId: z.string().min(1),
  bendpoints: z.array(PointSchema).default([]),
});
export type ViewConnection = z.infer<typeof ViewConnectionSchema>;

/**
 * Domain-band backdrop baked into a view when it is created from a domain-bands generated view
 * (EnterArch projection, not ArchiMate notation). A frozen snapshot: it is not re-laid-out when
 * the view is edited, and the Modeler can show or hide it.
 */
export const ViewBandSchema = z.object({
  domain: DomainIdSchema,
  name: z.string().max(300),
  box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
  count: z.number().int().nonnegative().default(0),
  collapsed: z.boolean().default(false),
});
export type ViewBand = z.infer<typeof ViewBandSchema>;

export const ViewSchema = z.object({
  id: z.string().min(1),
  name: z.string().max(300),
  kind: z.enum(['manual']).default('manual'),
  /** EnterArch viewpoint/template id; official viewpoints are identified by source in the catalogue. */
  viewpoint: z.string().optional(),
  documentation: z.string().max(100_000).default(''),
  nodes: z.array(ViewNodeSchema).default([]),
  connections: z.array(ViewConnectionSchema).default([]),
  /** Domain-band backdrop (domain-bands generated views only); absent for hand-drawn views. */
  bands: z.array(ViewBandSchema).optional(),
});
export type View = z.infer<typeof ViewSchema>;

/* ── Generated views (PLAN.md 2.4: generated views store queries and layout options) ── */

export const AspectIdSchema = z.enum(['active-structure', 'structure', 'passive-structure', 'behavior', 'motivation', 'composite', 'connector']);

export const PropertyFilterSchema = z.object({
  key: z.string().min(1).max(200),
  /** Numeric comparisons parse the property value as a number; non-numeric values never match. */
  op: z.enum(['exists', 'missing', 'eq', 'neq', 'contains', 'gt', 'gte', 'lt', 'lte']),
  value: z.string().max(1000).optional(),
});
export type PropertyFilter = z.infer<typeof PropertyFilterSchema>;

export const GeneratedViewQuerySchema = z.object({
  /** Element selection. Empty or missing lists mean "no restriction". */
  domains: z.array(DomainIdSchema).optional(),
  aspects: z.array(AspectIdSchema).optional(),
  elementTypes: z.array(z.string()).optional(),
  properties: z.array(PropertyFilterSchema).optional(),
  text: z.string().max(200).optional(),
  /** Place Common Domain instances by their declared context (default true). */
  useDomainContext: z.boolean().default(true),
  /** Restrict to elements within `depth` relationships of focus elements under a traversal policy. */
  focus: z
    .object({
      elementIds: z.array(z.string()).min(1),
      direction: z.enum(['downstream', 'upstream', 'both']),
      depth: z.number().int().min(0).max(50),
      policyId: z.string().optional(),
    })
    .optional(),
  /** One-hop expansions from the selection (e.g. a service's providers and consumers). */
  expand: z
    .array(
      z.object({
        relationshipTypes: z.array(RelationshipTypeIdSchema).min(1),
        direction: z.enum(['in', 'out', 'both']),
        elementTypes: z.array(z.string()).optional(),
      }),
    )
    .optional(),
  /** Relationship types drawn between selected elements; missing means all, an empty list means none. */
  relationshipTypes: z.array(RelationshipTypeIdSchema).optional(),
  /** Plateau id: restrict to the elements that make up this architecture state. */
  architectureState: z.string().optional(),
});
export type GeneratedViewQuery = z.infer<typeof GeneratedViewQuerySchema>;
export type GeneratedViewQueryInput = z.input<typeof GeneratedViewQuerySchema>;

export const LayoutOptionsSchema = z.object({
  kind: z.enum(['domain-bands', 'layered', 'grid', 'tree']),
  /** domain-bands: bands stacked top-to-bottom (vertical) or side by side (horizontal). layered/tree: flow direction. */
  orientation: z.enum(['vertical', 'horizontal']).default('vertical'),
  /** Room between elements for connections: three 16px routing tracks fit between two columns. */
  gapX: z.number().min(0).max(400).default(64),
  /** Between layers or rows (rows inside a domain band use half). */
  gapY: z.number().min(0).max(400).default(96),
  maxPerRow: z.number().int().min(1).max(50).default(6),
  /** tree: root element ids (default: focus elements). */
  rootIds: z.array(z.string()).optional(),
  /** domain-bands: domains drawn collapsed (a single summary node per band). */
  collapsedDomains: z.array(DomainIdSchema).optional(),
});
export type LayoutOptions = z.infer<typeof LayoutOptionsSchema>;
export type LayoutOptionsInput = z.input<typeof LayoutOptionsSchema>;

export const GeneratedViewSchema = z.object({
  id: z.string().min(1),
  name: z.string().max(300),
  /** Catalogue entry this definition started from, if any. */
  catalogueId: z.string().optional(),
  documentation: z.string().max(100_000).default(''),
  query: GeneratedViewQuerySchema,
  layout: LayoutOptionsSchema,
});
export type GeneratedView = z.infer<typeof GeneratedViewSchema>;

/** Simulation modes (PLAN.md 2.6). Parameters are typed per mode in @enterarch/simulation. */
export const SimulationModeSchema = z.enum(['impact-propagation', 'behaviour', 'migration', 'monte-carlo-risk', 'capacity']);
export type SimulationMode = z.infer<typeof SimulationModeSchema>;

export const ScenarioSchema = z.object({
  id: z.string().min(1),
  name: z.string().max(300),
  type: SimulationModeSchema,
  /** Parameter overlay keyed by concept id; never written into the semantic graph. */
  parameters: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type Scenario = z.infer<typeof ScenarioSchema>;

export const ProjectSchema = z.object({
  schemaVersion: z.literal(PROJECT_SCHEMA_VERSION),
  id: z.string().min(1),
  name: z.string().min(1).max(300),
  description: z.string().max(10_000).default(''),
  edition: z.enum(['archimate-4', 'archimate-3.2']),
  rulesRevision: z.string(),
  notationRevision: z.string(),
  inventoryRevision: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Monotonic revision number, incremented on each committed transaction. */
  revision: z.number().int().nonnegative(),
  elements: z.record(z.string(), ElementSchema),
  relationships: z.record(z.string(), RelationshipSchema),
  views: z.array(ViewSchema),
  /** Saved generated-view definitions (query + layout). Resolved against the model when shown. */
  generatedViews: z.array(GeneratedViewSchema).default([]),
  /** EnterArch-only overlay data (scenarios); kept outside the semantic graph. */
  scenarios: z.array(ScenarioSchema).default([]),
  /**
   * Where the project came from when it was created by an import or edition migration
   * (PLAN.md 2.2: preserve the source; record losses). The original file is not stored here.
   */
  origin: z
    .object({
      kind: z.enum(['exchange-xml']),
      fileName: z.string().max(500),
      /** SHA-256 (hex) of the original file bytes. */
      sha256: z.string().max(64),
      /** Detected source format, e.g. "Open Group Model Exchange File Format 3.1". */
      sourceFormat: z.string().max(200),
      /** Language edition of the source content, e.g. "archimate-3.x". */
      sourceEdition: z.string().max(40),
      importedAt: z.string(),
      /** Counts from the import loss report and migration review. */
      losses: z.number().int().nonnegative(),
      decisions: z.number().int().nonnegative(),
    })
    .optional(),
  workspace: z
    .object({
      lastViewId: z.string().optional(),
      guidanceMode: z.enum(['guided', 'standard', 'expert']).default('guided'),
    })
    .default({ guidanceMode: 'guided' }),
});
export type Project = z.infer<typeof ProjectSchema>;
export type ProjectInput = z.input<typeof ProjectSchema>;

export type Concept = Element | Relationship;

export function isRelationshipId(project: Project, id: string): boolean {
  return Object.hasOwn(project.relationships, id);
}

export function parseProject(input: unknown): { ok: true; project: Project } | { ok: false; issues: string[] } {
  const result = ProjectSchema.safeParse(input);
  if (result.success) return { ok: true, project: result.data };
  return {
    ok: false,
    issues: result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
  };
}
