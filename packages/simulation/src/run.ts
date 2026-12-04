import { snapshotHash, type Project, type SimulationMode } from '@enterarch/archimate-core';
import { impactRunToCsv } from './csv.ts';
import { createImpactRun } from './engine.ts';
import { validateParams } from './validate.ts';
import { BEHAVIOUR_ENGINE_VERSION, behaviourRunToCsv, createBehaviourRun, defaultBehaviourParams, validateBehaviourParams } from './behaviour.ts';
import { MIGRATION_ENGINE_VERSION, createMigrationRun, defaultMigrationParams, migrationRunToCsv, validateMigrationParams } from './migration.ts';
import { RISK_ENGINE_VERSION, createRiskRun, defaultRiskParams, riskRunToCsv, validateRiskParams } from './risk.ts';
import { CAPACITY_ENGINE_VERSION, capacityRunToCsv, createCapacityRun, defaultCapacityParams, validateCapacityParams } from './capacity.ts';
import { ENGINE_VERSION, type ImpactRunRecord, type ImpactScenarioParams, type RunMeta, type RunRecord, type ScenarioSpec, type SimulationRun } from './types.ts';

/** Mode dispatch for the worker and the UI (PLAN.md 2.6). */

export { MODE_LABELS } from './labels.ts';

export const ENGINE_VERSIONS: Record<SimulationMode, string> = {
  'impact-propagation': ENGINE_VERSION,
  behaviour: BEHAVIOUR_ENGINE_VERSION,
  migration: MIGRATION_ENGINE_VERSION,
  'monte-carlo-risk': RISK_ENGINE_VERSION,
  capacity: CAPACITY_ENGINE_VERSION,
};

const IMPACT_DEFAULTS: ImpactScenarioParams = { seeds: [], policyId: 'enterarch-impact-v1', delays: {}, resilient: [], maxTime: 1000, maxEvents: 10_000, seed: 1, timeUnit: 'h' };

/** Adapt the impact engine (which steps by trace events) to the generic run handle. */
function impactAsSimulationRun(project: Project, params: ImpactScenarioParams, meta: RunMeta): SimulationRun<ImpactRunRecord> {
  const run = createImpactRun(project, params, meta);
  return {
    get done() {
      return run.done;
    },
    step(units = 250) {
      return run.step(units).length;
    },
    runToEnd: () => run.runToEnd(),
    cancel: () => run.cancel(),
    progress() {
      const r = run.result();
      return { processed: r.trace.length, total: params.maxEvents, time: r.trace.at(-1)?.time ?? 0 };
    },
    result: () => run.result(),
  };
}

export function createRun(project: Project, spec: ScenarioSpec, meta: RunMeta): SimulationRun {
  switch (spec.mode) {
    case 'impact-propagation':
      return impactAsSimulationRun(project, spec.params, meta);
    case 'behaviour':
      return createBehaviourRun(project, spec.params, meta);
    case 'migration':
      return createMigrationRun(project, spec.params, meta);
    case 'monte-carlo-risk':
      return createRiskRun(project, spec.params, meta);
    case 'capacity':
      return createCapacityRun(project, spec.params, meta);
  }
}

/** Run a scenario to completion on the current thread (tests, small models). */
export async function runScenario(project: Project, spec: ScenarioSpec, scenarioName: string): Promise<RunRecord> {
  const run = createRun(project, spec, { scenarioName, modelHash: await snapshotHash(project) });
  run.runToEnd();
  return run.result();
}

/** Fatal problems that prevent a run. */
export function validateScenario(project: Project, spec: ScenarioSpec): string[] {
  switch (spec.mode) {
    case 'impact-propagation':
      return validateParams(project, spec.params);
    case 'behaviour':
      return validateBehaviourParams(project, spec.params);
    case 'migration':
      return validateMigrationParams(project, spec.params);
    case 'monte-carlo-risk':
      return validateRiskParams(project, spec.params);
    case 'capacity':
      return validateCapacityParams(project, spec.params);
  }
}

export function defaultScenario(mode: SimulationMode, project: Project, selection: string[]): ScenarioSpec {
  const els = selection.filter((id) => project.elements[id]);
  switch (mode) {
    case 'impact-propagation':
      return { mode, params: { ...IMPACT_DEFAULTS, seeds: els.map((elementId) => ({ elementId, time: 0 })) } };
    case 'behaviour':
      return { mode, params: defaultBehaviourParams(project, els) };
    case 'migration':
      return { mode, params: defaultMigrationParams(project, els) };
    case 'monte-carlo-risk':
      return { mode, params: defaultRiskParams(project, els) };
    case 'capacity':
      return { mode, params: defaultCapacityParams(project, els) };
  }
}

/** Main result table of any run as CSV with provenance lines. */
export function runToCsv(run: RunRecord): string {
  switch (run.mode) {
    case 'impact-propagation':
      return impactRunToCsv(run);
    case 'behaviour':
      return behaviourRunToCsv(run);
    case 'migration':
      return migrationRunToCsv(run);
    case 'monte-carlo-risk':
      return riskRunToCsv(run);
    case 'capacity':
      return capacityRunToCsv(run);
  }
}
