/**
 * @enterarch/fixtures — deterministic, seeded generator for larger original fixture projects
 * (PLAN.md Phase 7, 4.2). Used by unit tests, the perf harness (npm run perf) and e2e.
 */
export * from './profiles.ts';
export * from './generate.ts';
export { createRng, mulberry32, type Rng } from './random.ts';
