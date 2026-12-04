/**
 * Fixture profiles of increasing size (PLAN.md Phase 7: larger fixture profiles). Element and
 * relationship counts are exact; views are built from whole clusters, so view sizes are
 * approximate. Sizes were chosen after measuring the perf harness (conformance/perf-report.md).
 */

export type FixtureProfileId = 'S' | 'M' | 'L' | 'XL';

export interface FixtureProfile {
  id: FixtureProfileId;
  /** Exact element count, junctions, plateaus and locations included. */
  elements: number;
  /** Exact relationship count. */
  relationships: number;
  /** Number of manual views. */
  views: number;
  /** When set, the first view ("landscape") holds whole clusters until it has at least this many nodes. */
  largeViewNodes?: number;
  description: string;
}

export const FIXTURE_PROFILES: Record<FixtureProfileId, FixtureProfile> = {
  S: { id: 'S', elements: 50, relationships: 90, views: 3, description: 'One functional area: unit tests and quick checks.' },
  M: { id: 'M', elements: 500, relationships: 1000, views: 10, description: 'A department-sized model.' },
  L: {
    id: 'L',
    elements: 2000,
    relationships: 4000,
    views: 30,
    largeViewNodes: 300,
    description: 'An enterprise model with a landscape view of about 300 nodes; Studio responsiveness e2e.',
  },
  XL: {
    id: 'XL',
    elements: 10000,
    relationships: 20000,
    views: 80,
    largeViewNodes: 1000,
    description: 'Stress profile for UI-independent operations (perf harness only).',
  },
};

export const FIXTURE_PROFILE_IDS: FixtureProfileId[] = ['S', 'M', 'L', 'XL'];

/** Seed used when none is given. */
export const DEFAULT_FIXTURE_SEED = 20261204;
