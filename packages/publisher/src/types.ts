import type { Project } from '@enterarch/archimate-core';

/**
 * Publish bundle contract (PLAN.md 3.3, 2.9). The bundle is the only data the offline
 * viewer reads. Everything in it is readable by every recipient of the HTML file.
 *
 * This module holds types and the schema version only, so the viewer can import the
 * reader (`@enterarch/publisher/read`) without pulling the validator or the template
 * placeholders into its bundle.
 */

export const BUNDLE_SCHEMA_VERSION = 1 as const;

export interface PublishOptions {
  scope: 'full-model' | 'selected-content';
  /** For selected-content: include these views and only the elements/relationships they show. */
  viewIds?: string[];
  /** false → documentation fields are emptied and listed in redactions. */
  includeDocumentation: boolean;
  /** false → properties are emptied and listed in redactions. */
  includeProperties: boolean;
  /** Scenario overlays and run records are opt-in and disclosed. */
  includeScenarios: boolean;
  /** Run records (opaque here); included only when includeScenarios. */
  runs?: unknown[];
  appVersion: string;
}

export interface PublishGenerator {
  app: 'EnterArch';
  version: string;
  rendererRevision: string;
  notationRevision: string;
  rulesRevision: string;
  inventoryRevision: string;
}

export interface PublishSnapshot {
  projectId: string;
  projectName: string;
  revision: number;
  /** snapshotHash() of the source project revision the bundle was published from. */
  hash: string;
  edition: string;
  editionName: string;
}

export interface PublishIncludes {
  views: number;
  elements: number;
  relationships: number;
  scenarios: number;
  runs: number;
}

export interface PublishBundle {
  bundleSchemaVersion: typeof BUNDLE_SCHEMA_VERSION;
  generator: PublishGenerator;
  publishedAt: string;
  scope: PublishOptions['scope'];
  snapshot: PublishSnapshot;
  /** Plain statement of the pre-release state; not a conformance claim. */
  prerelease: { notice: string; incompleteScope: string[] };
  redactions: string[];
  includes: PublishIncludes;
  /** Scoped, redacted and re-validated project. */
  project: Project;
  runs: unknown[];
}

/** Third-party license notice embedded in the viewer template (`#enterarch-notices`). */
export interface LicenseNotice {
  name: string;
  version: string;
  license: string;
  text: string;
}
