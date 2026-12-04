/**
 * @enterarch/publisher — full-model bundle assembly and safe single-file offline HTML
 * publishing (PLAN.md 2.9, 3.3). UI-independent.
 */
export * from './types.ts';
export * from './html.ts';
export * from './bundle.ts';
export { scopeProject, type ScopeResult } from './scope.ts';
export * from './read.ts';
export { PUBLISH_PRESETS, matchPreset, type PresetSettings, type PublishPreset } from './presets.ts';
