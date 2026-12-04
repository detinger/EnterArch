import type { PublishOptions } from './types.ts';

/**
 * Sharing presets (PLAN.md 2.9, 2.13): named starting points for common audiences. A preset
 * sets the scope and content switches only. Views and run records are still picked in the
 * Publish page, and the file always lists what was left out.
 */

export type PresetSettings = Pick<PublishOptions, 'scope' | 'includeDocumentation' | 'includeProperties' | 'includeScenarios'>;

export interface PublishPreset {
  id: 'full-model' | 'stakeholder-views' | 'names-only' | 'analysis-handover';
  name: string;
  /** Who the preset is for and what it leaves out. */
  description: string;
  settings: PresetSettings;
}

export const PUBLISH_PRESETS: readonly PublishPreset[] = [
  {
    id: 'full-model',
    name: 'Full model',
    description: 'Every view, element and relationship, with documentation and properties. Scenarios and runs are left out.',
    settings: { scope: 'full-model', includeDocumentation: true, includeProperties: true, includeScenarios: false },
  },
  {
    id: 'stakeholder-views',
    name: 'Stakeholder views',
    description: 'Only the views you pick and what they show, with documentation. Properties, scenarios and runs are left out.',
    settings: { scope: 'selected-content', includeDocumentation: true, includeProperties: false, includeScenarios: false },
  },
  {
    id: 'names-only',
    name: 'Names only',
    description: 'Every view, element and relationship with names and types only. Documentation, properties, scenarios and runs are left out.',
    settings: { scope: 'full-model', includeDocumentation: false, includeProperties: false, includeScenarios: false },
  },
  {
    id: 'analysis-handover',
    name: 'Analysis handover',
    description: 'The full model with documentation, properties, scenario overlays and the run records you pick. Readers can replay the runs on the views.',
    settings: { scope: 'full-model', includeDocumentation: true, includeProperties: true, includeScenarios: true },
  },
];

/** The preset these settings match exactly, if any. */
export function matchPreset(settings: PresetSettings): PublishPreset | undefined {
  return PUBLISH_PRESETS.find(
    (p) =>
      p.settings.scope === settings.scope &&
      p.settings.includeDocumentation === settings.includeDocumentation &&
      p.settings.includeProperties === settings.includeProperties &&
      p.settings.includeScenarios === settings.includeScenarios,
  );
}
