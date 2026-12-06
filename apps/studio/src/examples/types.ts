import type { Project } from '@hexarch/archimate-core';
import type { ScenarioSpec } from '@hexarch/simulation';

/** A saved scenario that comes with an example, and what its run should show (checked by tests). */
export interface ExampleScenario {
  id: string;
  name: string;
  spec: ScenarioSpec;
  expected: string;
}

export interface ExampleDef {
  id: string;
  title: string;
  /** guided: one view and one scenario; case-study: an industry-sized model with several views and scenarios. */
  kind: 'guided' | 'case-study';
  brief: string;
  objectives: string[];
  status: 'available' | 'planned';
  build?: () => Project;
  scenarios: ExampleScenario[];
}
