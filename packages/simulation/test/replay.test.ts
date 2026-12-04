import { describe, expect, it } from 'vitest';
import {
  createBehaviourRun,
  createImpactRun,
  createMigrationRun,
  readRunRecords,
  replayOf,
  runLabel,
  type BehaviourRunRecord,
  type ImpactRunRecord,
  type MigrationRunRecord,
  type RunRecord,
} from '@enterarch/simulation';
import { MODE_LABELS as LIGHT_LABELS, replayOf as lightReplayOf } from '@enterarch/simulation/replay';
import { MODE_LABELS } from '@enterarch/simulation';
import { fixture, META, params } from './fixtures.ts';

/** A → B → C (serving), so a disruption at A reaches B at t=1 and C at t=2. */
const chain = fixture(['A', 'B', 'C'], [
  ['r-ab', 'serving', 'A', 'B'],
  ['r-bc', 'serving', 'B', 'C'],
]);

function impact(): ImpactRunRecord {
  const run = createImpactRun(chain, params({ delays: { serving: { kind: 'fixed', value: 1 } } }), META);
  run.step(Number.MAX_SAFE_INTEGER);
  return run.result();
}

function behaviour(): BehaviourRunRecord {
  const project = fixture(
    [
      ['P1', 'process', 'Receive'],
      ['P2', 'process', 'Check'],
    ],
    [['t-12', 'triggering', 'P1', 'P2']],
  );
  const run = createBehaviourRun(
    project,
    {
      starts: [{ elementId: 'P1', time: 0 }],
      relationshipTypes: ['triggering', 'flow'],
      durations: {},
      defaultDuration: { kind: 'fixed', value: 2 },
      linkDelays: {},
      branchRules: {},
      defaultSplit: 'all',
      joinRules: {},
      defaultJoin: 'any',
      maxTime: 100,
      maxEvents: 1000,
      seed: 1,
      timeUnit: 'min',
    },
    META,
  );
  run.runToEnd();
  return run.result();
}

function migration(): MigrationRunRecord {
  const project = fixture(
    [
      ['P0', 'plateau', 'Baseline'],
      ['P1', 'plateau', 'Target'],
      ['W1', 'work-package', 'Migrate'],
      ['APP', 'application-component', 'New app'],
    ],
    [
      ['m-1-app', 'aggregation', 'P1', 'APP'],
      ['t-01', 'triggering', 'P0', 'P1'],
      ['z-w1-app', 'realization', 'W1', 'APP'],
    ],
  );
  const run = createMigrationRun(project, { plateaus: ['P0', 'P1'], work: { W1: { duration: 3 } }, dependencies: [], transitions: {}, maxTime: 100, maxEvents: 1000, seed: 1, timeUnit: 'week' }, META);
  run.runToEnd();
  return run.result();
}

describe('run replay (shared by Studio and the offline viewer)', () => {
  it('impact: the disruption spreads one step per time unit, seeds and paths marked', () => {
    const replay = replayOf(impact())!;
    expect(replay.times).toEqual([0, 1, 2]);
    expect(replay.focusIds).toEqual(['A']);
    expect([...replay.marksAt(0).keys()]).toEqual(['A']);
    expect(replay.marksAt(0).get('A')).toEqual({ color: 'var(--error)', label: 't=0' });
    const end = replay.marksAt(2);
    expect(end.get('C')).toEqual({ color: 'var(--accent)', label: 't=2' });
    expect(end.get('r-bc')).toEqual({ color: 'var(--accent)' });
    expect(replay.statusAt(1)).toBe('2 of 3 disrupted');
    expect(replay.legend.map((l) => l.label)).toEqual(['Seed', 'Disrupted by time t', 'Resilient (blocked)']);
  });

  it('behaviour: activities are active, then completed; the triggering flow is marked once sent', () => {
    const replay = replayOf(behaviour())!;
    expect(replay.times[0]).toBe(0);
    expect(replay.marksAt(0).get('P1')).toEqual({ color: 'var(--accent)', label: 'active' });
    expect(replay.marksAt(0).has('P2')).toBe(false);
    const last = replay.times.at(-1)!;
    expect(replay.marksAt(last).get('P1')).toEqual({ color: 'var(--chart-1)', label: 'done ×1' });
    expect(replay.marksAt(last).get('P2')).toEqual({ color: 'var(--chart-1)', label: 'done ×1' });
    expect(replay.marksAt(last).has('t-12')).toBe(true);
    expect(replay.statusAt(last)).toBe('0 active, 2 completed');
  });

  it('migration: work packages in progress, then finished; plateaus reached', () => {
    const run = migration();
    const replay = replayOf(run)!;
    const w1 = run.schedule.find((s) => s.workPackageId === 'W1')!;
    expect(w1.finish).not.toBeNull();
    expect(replay.marksAt(w1.start!).get('W1')).toEqual({ color: 'var(--accent)', label: 'in progress' });
    expect(replay.marksAt(w1.finish!).get('W1')).toEqual({ color: 'var(--chart-1)', label: 'done' });
    const reached = run.timeline.filter((p) => p.reachedAt !== null);
    const end = replay.marksAt(replay.times.at(-1)!);
    for (const p of reached) expect(end.get(p.plateauId)?.label).toBe('reached');
    expect(replay.statusAt(replay.times.at(-1)!)).toBe(`1 of 1 work packages finished, ${reached.length} of ${run.timeline.length} plateaus reached`);
  });

  it('risk and capacity runs have no replay', () => {
    expect(replayOf({ ...impact(), mode: 'monte-carlo-risk' } as unknown as RunRecord)).toBeNull();
    expect(replayOf({ ...impact(), mode: 'capacity' } as unknown as RunRecord)).toBeNull();
  });

  it('the light entry point carries no engine and gives the same replay and labels', () => {
    expect(LIGHT_LABELS).toBe(MODE_LABELS);
    expect(lightReplayOf(impact())!.times).toEqual([0, 1, 2]);
    expect(runLabel({ scenarioName: 'Outage', mode: 'impact-propagation', startedAt: '2026-12-04T09:30:00.000Z' })).toBe('Outage · Impact propagation · 2026-12-04 09:30 UTC');
    expect(runLabel({ scenarioName: '', mode: 'migration', startedAt: '2026-12-04T09:30:00.000Z' }, () => 'today')).toBe('Unnamed scenario · Migration · today');
  });

  it('reads run records from an untrusted file: keeps whole records, counts the rest', () => {
    const good: unknown[] = [impact(), behaviour(), migration()];
    const roundTripped = JSON.parse(JSON.stringify(good)) as unknown[];
    const bad: unknown[] = [
      null,
      'run',
      [],
      { ...impact(), mode: 'teleport' },
      { ...impact(), trace: [{ time: 'soon', kind: 'disrupted', elementId: 'A', depth: 0 }] },
      { ...impact(), metrics: [{ key: 'k', label: 'l', value: Number.NaN, unit: '' }] },
      { ...behaviour(), params: {} },
      { ...migration(), schedule: [{ workPackageId: 'W1', start: '0', finish: 3 }] },
      { ...impact(), id: 42 },
    ];
    const read = readRunRecords([...roundTripped, ...bad]);
    expect(read.runs.map((r) => r.mode)).toEqual(['impact-propagation', 'behaviour', 'migration']);
    expect(read.unreadable).toBe(bad.length);
    for (const r of read.runs) expect(replayOf(r)).not.toBeNull();
  });
});
