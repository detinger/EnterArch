import { JUNCTION_TYPE, type Project } from '@enterarch/archimate-core';
import { getPolicy, IMPACT_POLICY } from '@enterarch/analysis';
import type { ImpactScenarioParams } from './types.ts';

const RELATIONSHIP_TYPES = new Set(Object.keys(IMPACT_POLICY.byType));

/**
 * @internal Split parameter problems into seed issues (the engine ignores such seeds with a
 * warning) and fatal problems (the engine refuses to run and records a 'failed' run).
 */
export function checkParams(project: Project, params: ImpactScenarioParams): { seedIssues: string[]; fatal: string[] } {
  const seedIssues: string[] = [];
  const fatal: string[] = [];
  const seeds = params.seeds ?? [];
  const resilient = new Set(params.resilient ?? []);
  if (seeds.length === 0) seedIssues.push('Add at least one disruption seed.');
  for (const s of seeds) {
    const el = Object.hasOwn(project.elements, s.elementId) ? project.elements[s.elementId] : undefined;
    if (!el) seedIssues.push(`Seed “${s.elementId}” is not an element in this model.`);
    else if (el.type === JUNCTION_TYPE) seedIssues.push(`Seed “${s.elementId}” is a junction; junctions only pass impact through.`);
    else if (resilient.has(s.elementId)) seedIssues.push(`Seed “${s.elementId}” is also marked resilient, so its disruption would be blocked.`);
    if (!Number.isFinite(s.time) || s.time < 0) fatal.push(`Seed “${s.elementId}” start time must be a finite number ≥ 0.`);
  }
  if (!getPolicy(params.policyId)) fatal.push(`Unknown traversal policy “${params.policyId}”.`);
  for (const [type, spec] of Object.entries(params.delays ?? {})) {
    if (!RELATIONSHIP_TYPES.has(type)) fatal.push(`Delay given for unknown relationship type “${type}”.`);
    if (!spec) continue;
    if (spec.kind === 'fixed') {
      if (!Number.isFinite(spec.value)) fatal.push(`Delay for ${type} must be a finite number.`);
      else if (spec.value < 0) fatal.push(`Delay for ${type} must not be negative (got ${spec.value}).`);
    } else if (spec.kind === 'uniform') {
      if (!Number.isFinite(spec.min) || !Number.isFinite(spec.max)) fatal.push(`Delay range for ${type} must use finite numbers.`);
      else {
        if (spec.min < 0 || spec.max < 0) fatal.push(`Delay for ${type} must not be negative (got ${spec.min}–${spec.max}).`);
        if (spec.min > spec.max) fatal.push(`Delay for ${type}: min (${spec.min}) is greater than max (${spec.max}).`);
      }
    } else {
      fatal.push(`Delay for ${type} has an unknown kind.`);
    }
  }
  if (!(params.maxTime > 0)) fatal.push(`Max time must be greater than 0 (got ${params.maxTime}).`);
  if (!(params.maxEvents > 0) || !Number.isInteger(params.maxEvents)) {
    fatal.push(`Max events must be a positive integer (got ${params.maxEvents}).`);
  }
  if (!Number.isInteger(params.seed)) fatal.push(`Random seed must be an integer (got ${params.seed}).`);
  return { seedIssues, fatal };
}

/** Human-readable problems that should block a run in the UI; empty when the parameters are valid. */
export function validateParams(project: Project, params: ImpactScenarioParams): string[] {
  const { seedIssues, fatal } = checkParams(project, params);
  return [...seedIssues, ...fatal];
}
