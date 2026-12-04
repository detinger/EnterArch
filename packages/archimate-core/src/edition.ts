/**
 * Edition vocabulary shared by every package.
 *
 * Every inventory, notation and rule record carries a review status and its sources.
 * `reviewed` may only be set by a standards reviewer working from the authorized
 * specification text (PLAN.md 4.4). Nothing in this pre-release build is `reviewed`.
 */

export type EditionId = 'archimate-4' | 'archimate-3.2';

export type ReviewStatus =
  /** No usable source evidence yet, or sources conflict. Blocks release. */
  | 'unresolved'
  /** Derived from public secondary evidence or implementer knowledge. Blocks release. */
  | 'provisional'
  /** Signed off against the authorized specification with a figure/table locator. */
  | 'reviewed';

export type SourceKind =
  /** Authorized specification text (licensed). Requires an exact locator. */
  | 'specification'
  /** Publisher's public catalogue or change summary (facts only, no copied prose). */
  | 'publisher-summary'
  /** Third-party commentary (vendor blogs, guides). Corroboration only. */
  | 'secondary'
  /** Mechanically derived from other records; the derivation is stated in `note`. */
  | 'derived'
  /** EnterArch product decision, not a claim about the standard. */
  | 'enterarch';

export interface SourceRef {
  kind: SourceKind;
  title: string;
  locator?: string;
  url?: string;
  accessed?: string;
  note?: string;
}

export type DomainId =
  | 'common'
  | 'strategy'
  | 'business'
  | 'application'
  | 'technology'
  | 'motivation'
  | 'implementation-migration'
  | 'other';

export type AspectId =
  | 'active-structure'
  | 'structure'
  | 'passive-structure'
  | 'behavior'
  | 'motivation'
  | 'composite'
  | 'connector';

export type SubAspect = 'internal' | 'external' | 'event' | 'none';

export type RelationshipTypeId =
  | 'composition'
  | 'aggregation'
  | 'assignment'
  | 'realization'
  | 'serving'
  | 'access'
  | 'influence'
  | 'triggering'
  | 'flow'
  | 'specialization'
  | 'association';

export type RelationshipCategory = 'structural' | 'dependency' | 'dynamic' | 'other';

export interface ElementTypeDef {
  /** Stable EnterArch type id, kebab-case, unique within an edition. */
  id: string;
  name: string;
  domain: DomainId;
  /** Sub-grouping inside a domain, e.g. 'physical' inside technology. */
  group?: string;
  aspect: AspectId;
  subAspect: SubAspect;
  /** EnterArch-authored plain-language meaning. Never a copy of specification prose. */
  meaning: string;
  aliases: string[];
  status: ReviewStatus;
  sources: SourceRef[];
  /** Common Domain types may declare an instance domain context. */
  acceptsDomainContext?: boolean;
}

export interface RelationshipTypeDef {
  id: RelationshipTypeId;
  name: string;
  category: RelationshipCategory;
  meaning: string;
  /** Plain-language reading of source → target. */
  reading: string;
  status: ReviewStatus;
  sources: SourceRef[];
  /** Relationship-specific attributes supported in this edition. */
  attributes: ('accessMode' | 'influenceStrength' | 'directed' | 'multiplicity')[];
  /** Whether this relationship may pass through a junction (EnterArch provisional rule). */
  junctionEligible: boolean;
  note?: string;
}

export interface EditionMappingEntry {
  /** Type id in the legacy edition. */
  from: string;
  /** Target type id in the new edition, or null when removed. */
  to: string | null;
  kind: 'same' | 'merged' | 'moved' | 'removed';
  /** Domain context to declare on the merged Common Domain instance. */
  domainContext?: DomainId;
  /** Suggested modelling replacement when removed. */
  suggestion?: string;
  sources: SourceRef[];
}

export interface EditionDef {
  id: EditionId;
  name: string;
  document: string;
  published: string;
  /** Whether new projects may be authored in this edition in this build. */
  authoring: 'default' | 'compatibility' | 'unsupported';
  domainTerm: 'Domain' | 'Layer';
  domains: { id: DomainId; name: string }[];
  elementTypes: ElementTypeDef[];
  relationshipTypes: RelationshipTypeDef[];
  junction: { status: ReviewStatus; sources: SourceRef[]; note: string };
  inventoryNote: string;
  /** Inventory revision; bump when any record changes. */
  revision: string;
}

export const ASPECT_LABELS: Record<AspectId, string> = {
  'active-structure': 'Active structure',
  structure: 'Structure (unspecified)',
  'passive-structure': 'Passive structure',
  behavior: 'Behaviour',
  motivation: 'Motivation',
  composite: 'Composite',
  connector: 'Connector',
};
