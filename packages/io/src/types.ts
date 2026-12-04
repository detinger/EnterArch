import type { DomainId, Project, RelationshipTypeId } from '@enterarch/archimate-core';
import type { Diagnostic } from '@enterarch/archimate-rules';

/**
 * Interchange contracts (PLAN.md 2.2, 4.2). The exchange adapter is pinned to the Open Group
 * Model Exchange File Format 3.1 XSDs (C19C era; ArchiMate 3.x content). No ArchiMate 4
 * exchange schema has been verified, so XML export of ArchiMate 4 projects is disabled.
 */

export const EXCHANGE_NAMESPACE = 'http://www.opengroup.org/xsd/archimate/3.0/';

export interface PinnedSchemaFile {
  name: string;
  url: string;
  /** SHA-256 (hex) of the file as downloaded; the fetch script refuses a mismatch. */
  sha256: string;
}

export interface ExchangeSchemaPin {
  id: 'archimate-exchange-3.1';
  title: string;
  namespace: typeof EXCHANGE_NAMESPACE;
  /** 'provisional': pinned and tested with original fixtures, not reviewed against tool fixtures. */
  status: 'provisional';
  files: PinnedSchemaFile[];
  note: string;
}

export interface LangString {
  value: string;
  lang?: string;
}

export interface ExchangeProperty {
  definitionRef: string;
  values: LangString[];
}

export interface ExchangePropertyDefinition {
  identifier: string;
  names: LangString[];
  type: 'string' | 'boolean' | 'currency' | 'date' | 'time' | 'number';
}

export interface ExchangeElement {
  identifier: string;
  /** xsi:type as written in the file, e.g. "BusinessActor", "AndJunction". */
  type: string;
  names: LangString[];
  documentation: LangString[];
  properties: ExchangeProperty[];
}

export interface ExchangeRelationship {
  identifier: string;
  /** xsi:type as written, e.g. "Serving", "Access". */
  type: string;
  source: string;
  target: string;
  names: LangString[];
  documentation: LangString[];
  properties: ExchangeProperty[];
  accessType?: 'Access' | 'Read' | 'Write' | 'ReadWrite';
  isDirected?: boolean;
  modifier?: string;
}

export interface ExchangeOrganizationItem {
  identifierRef?: string;
  labels: LangString[];
  documentation: LangString[];
  items: ExchangeOrganizationItem[];
}

/** Node coordinates are as written in the file (the exchange format uses absolute coordinates). */
export interface ExchangeNode {
  identifier: string;
  /** xsi:type as written: "Element", "Label" or "Container". */
  type: string;
  elementRef?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  labels: LangString[];
  /** Style kept as inert serialized XML for round trip; EnterArch draws with its notation theme. */
  styleXml?: string;
  nodes: ExchangeNode[];
}

export interface ExchangeConnection {
  identifier: string;
  /** xsi:type as written: "Relationship" or "Line". */
  type: string;
  relationshipRef?: string;
  source: string;
  target: string;
  bendpoints: { x: number; y: number }[];
  styleXml?: string;
}

export interface ExchangeView {
  identifier: string;
  /** xsi:type, normally "Diagram". */
  type: string;
  names: LangString[];
  documentation: LangString[];
  viewpoint?: string;
  properties: ExchangeProperty[];
  nodes: ExchangeNode[];
  connections: ExchangeConnection[];
}

export interface ExchangeModel {
  identifier: string;
  /** model/@version when present. */
  version?: string;
  names: LangString[];
  documentation: LangString[];
  properties: ExchangeProperty[];
  propertyDefinitions: ExchangePropertyDefinition[];
  elements: ExchangeElement[];
  relationships: ExchangeRelationship[];
  organizations: ExchangeOrganizationItem[];
  views: ExchangeView[];
  /** Unsupported but well-formed XML (metadata, viewpoints, extensions) kept inert and bounded for round trip. */
  preserved: { path: string; xml: string }[];
}

export interface ImportIssue {
  severity: 'error' | 'warning' | 'info';
  /** Stable code, e.g. "dangling-reference", "unknown-type", "style-not-applied". */
  code: string;
  message: string;
  ids: string[];
}

export interface ParseResult {
  ok: boolean;
  model?: ExchangeModel;
  /** Errors make ok false; warnings and info form the loss report. */
  issues: ImportIssue[];
  detected: { format: string; namespace: string | null; schemaVersion: string | null };
}

/* ── ArchiMate 3.x → 4 migration (PLAN.md 2.2: preview, review, destination validation) ── */

export type ElementAction = { action: 'convert'; to: string; domainContext?: DomainId } | { action: 'drop' };
export type RelationshipAction = { action: 'keep' } | { action: 'convert'; to: RelationshipTypeId } | { action: 'drop' };

export interface ElementPlanItem {
  id: string;
  name: string;
  /** 3.x type id (kebab case, as in ARCHIMATE_32_TYPES), or the raw xsi:type when unknown. */
  from: string;
  mapping: 'same' | 'merged' | 'moved' | 'removed' | 'unknown';
  proposed: ElementAction;
  alternatives: ElementAction[];
  needsDecision: boolean;
  reason: string;
}

export interface RelationshipPlanItem {
  id: string;
  type: string;
  source: string;
  target: string;
  status: 'kept' | 'invalid-after-migration' | 'end-dropped' | 'unknown-type';
  proposed: RelationshipAction;
  alternatives: RelationshipAction[];
  needsDecision: boolean;
  reason: string;
}

export interface ViewPlanItem {
  id: string;
  name: string;
  nodesKept: number;
  nodesDropped: number;
  /** Nested nodes flattened to top level (coordinates kept absolute). */
  nestedFlattened: number;
  connectionsDropped: number;
  notes: string[];
}

export interface MigrationPlan {
  sourceEdition: 'archimate-3.x';
  targetEdition: 'archimate-4';
  elements: ElementPlanItem[];
  relationships: RelationshipPlanItem[];
  views: ViewPlanItem[];
  summary: { same: number; merged: number; moved: number; removed: number; unknown: number; needsDecision: number };
  /** Plain statements of the conventions applied (shown with the preview). */
  conventions: string[];
}

/** Decisions keyed by element or relationship id; ids not listed take the proposed action. */
export type MigrationDecisions = Record<string, ElementAction | RelationshipAction>;

export interface MigrationOutcome {
  project: Project;
  /** validateProject(project) on the result; the UI refuses to commit while any has severity 'error'. */
  diagnostics: Diagnostic[];
  /** Everything not carried over (dropped concepts, styles, labels, organizations, properties types…). */
  losses: ImportIssue[];
  decisionsApplied: number;
}
