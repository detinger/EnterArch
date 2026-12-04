import { addElement, addRelationship, createProject, type Project, type Relationship } from '@enterarch/archimate-core';
import type { ImpactScenarioParams } from '@enterarch/simulation';

export type El = string | [id: string, type: string, name?: string];
export type Rel = [id: string, type: Relationship['type'], source: string, target: string, extra?: Partial<Relationship>];

const FIXED_TIME = '2026-01-01T00:00:00.000Z';

/** Small fixture project with explicit ids, inserted in the given order. */
export function fixture(elements: El[], relationships: Rel[] = []): Project {
  let project = createProject({ name: 'Fixture', id: 'prj-fixture', now: FIXED_TIME });
  for (const e of elements) {
    const [id, type, name] = typeof e === 'string' ? [e, 'application-component', e] : e;
    project = addElement(project, { id, type, name: name ?? id }).project;
  }
  for (const [id, type, source, target, extra] of relationships) {
    project = addRelationship(project, {
      id,
      type,
      source,
      target,
      provenance: { origin: 'user', createdAt: FIXED_TIME },
      ...extra,
    }).project;
  }
  return project;
}

export const J = (id: string): El => [id, 'junction'];

export function params(overrides: Partial<ImpactScenarioParams> = {}): ImpactScenarioParams {
  return {
    seeds: [{ elementId: 'A', time: 0 }],
    policyId: 'enterarch-impact-v1',
    delays: {},
    resilient: [],
    maxTime: 1000,
    maxEvents: 10_000,
    seed: 42,
    timeUnit: 'h',
    ...overrides,
  };
}

export const META = { scenarioName: 'Test scenario', modelHash: 'hash-test', runId: 'run-test', now: () => FIXED_TIME };
