import { describe, expect, it } from 'vitest';
import { createImpactRun, runToCsv, validateParams } from '@enterarch/simulation';
import { fixture, J, META, params } from './fixtures.ts';

const project = fixture(['A', 'B', J('J1')], [['r1', 'serving', 'A', 'B']]);

describe('validateParams', () => {
  it('accepts valid parameters', () => {
    expect(validateParams(project, params())).toEqual([]);
  });

  it('reports each problem in plain language', () => {
    const problems = validateParams(
      project,
      params({
        seeds: [],
        policyId: 'nope',
        delays: { serving: { kind: 'fixed', value: -1 }, flow: { kind: 'uniform', min: 5, max: 2 } },
        maxTime: 0,
        maxEvents: 0,
      }),
    );
    expect(problems).toEqual([
      'Add at least one disruption seed.',
      'Unknown traversal policy “nope”.',
      'Delay for serving must not be negative (got -1).',
      'Delay for flow: min (5) is greater than max (2).',
      'Max time must be greater than 0 (got 0).',
      'Max events must be a positive integer (got 0).',
    ]);
  });

  it('flags unknown, junction and resilient seeds', () => {
    const problems = validateParams(
      project,
      params({
        seeds: [{ elementId: 'ghost', time: 0 }, { elementId: 'J1', time: 0 }, { elementId: 'A', time: -1 }],
        resilient: ['A'],
      }),
    );
    expect(problems).toEqual([
      'Seed “ghost” is not an element in this model.',
      'Seed “J1” is a junction; junctions only pass impact through.',
      'Seed “A” is also marked resilient, so its disruption would be blocked.',
      'Seed “A” start time must be a finite number ≥ 0.',
    ]);
  });
});

describe('runToCsv', () => {
  it('writes provenance comments and CSV-quotes names', () => {
    const named = fixture([['A', 'application-component', 'Billing, "Core"'], ['B', 'node', 'Plain']], [['r1', 'serving', 'A', 'B']]);
    const run = createImpactRun(named, params({ seed: 9 }), { ...META, scenarioName: 'Outage\nweekend' });
    run.runToEnd();
    const csv = runToCsv(run.result());
    const lines = csv.trimEnd().split('\n');
    for (const expected of [
      '# scenario: Outage weekend',
      '# model hash: hash-test',
      '# engine: enterarch-impact-engine/0.1.0',
      '# policy: enterarch-impact-v1',
      '# seed: 9',
      '# time unit: h',
      '# termination: queue-empty',
      '# metric affected: 2 elements',
    ]) {
      expect(lines).toContain(expected);
    }
    const header = lines.findIndex((l) => l.startsWith('element_id,'));
    expect(lines[header]).toBe('element_id,element_name,element_type,first_time_h,depth,from_element_id,relationship_id,via_relationship_ids,seed');
    expect(lines.slice(header + 1)).toEqual([
      'A,"Billing, ""Core""",application-component,0,0,,,,A',
      'B,Plain,node,1,1,A,r1,,A',
    ]);
    expect(lines.slice(0, header).every((l) => l.startsWith('# '))).toBe(true);
  });
});
