import { describe, expect, it } from 'vitest';
import { getEdition } from '@enterarch/archimate-core';
import {
  createMigrationRun,
  createRun,
  defaultMigrationParams,
  MIGRATION_ENGINE_VERSION,
  migrationRunToCsv,
  runToCsv,
  validateMigrationParams,
  type MigrationParams,
  type MigrationRunRecord,
} from '@enterarch/simulation';
import { fixture, META, type El, type Rel } from './fixtures.ts';

/**
 * Ordered transition fixture (PLAN.md 2.6): Baseline → Transition → Target.
 * - Transition adds Cloud CRM (realized by W1); Target adds Integration API (realized by W2
 *   through deliverable D1) and is realized directly by W3 (decommissioning).
 * - W1 triggers W2; an explicit dependency makes W1 a prerequisite of W3; W4 is unrelated.
 */
const ELEMENTS: El[] = [
  ['P0', 'plateau', 'Baseline'],
  ['P1', 'plateau', 'Transition'],
  ['P2', 'plateau', 'Target'],
  ['W1', 'work-package', 'Migrate CRM'],
  ['W2', 'work-package', 'Build API'],
  ['W3', 'work-package', 'Decommission legacy'],
  ['W4', 'work-package', 'Train staff'],
  ['D1', 'deliverable', 'API release'],
  ['LEG', 'application-component', 'Legacy CRM'],
  ['CRM', 'application-component', 'Cloud CRM'],
  ['API', 'application-component', 'Integration API'],
];
const RELS: Rel[] = [
  ['m-0-leg', 'aggregation', 'P0', 'LEG'],
  ['m-1-leg', 'aggregation', 'P1', 'LEG'],
  ['m-1-crm', 'aggregation', 'P1', 'CRM'],
  ['m-2-crm', 'composition', 'P2', 'CRM'],
  ['m-2-api', 'aggregation', 'P2', 'API'],
  ['t-p01', 'triggering', 'P0', 'P1'],
  ['t-p12', 'triggering', 'P1', 'P2'],
  ['t-w12', 'triggering', 'W1', 'W2'],
  ['z-w1-crm', 'realization', 'W1', 'CRM'],
  ['z-w2-d1', 'realization', 'W2', 'D1'],
  ['z-d1-api', 'realization', 'D1', 'API'],
  ['z-w3-p2', 'realization', 'W3', 'P2'],
];
const project = fixture(ELEMENTS, RELS);

function mp(overrides: Partial<MigrationParams> = {}): MigrationParams {
  return {
    plateaus: ['P0', 'P1', 'P2'],
    work: {
      W1: { duration: 4, notBefore: 2 },
      W2: { duration: 3 },
      W3: { duration: 2 },
      W4: { duration: 1, fixedStart: 0 },
    },
    dependencies: [{ from: 'W1', to: 'W3' }],
    transitions: {},
    maxTime: 1000,
    maxEvents: 10_000,
    seed: 1,
    timeUnit: 'week',
    ...overrides,
  };
}

function run(params: MigrationParams, model = project): MigrationRunRecord {
  const r = createMigrationRun(model, params, META);
  r.runToEnd();
  return r.result();
}

const sched = (rec: MigrationRunRecord) => rec.schedule.map((s) => [s.workPackageId, s.start, s.finish, s.critical]);
const times = (rec: MigrationRunRecord) => rec.timeline.map((t) => [t.plateauId, t.reachedAt, t.requires, t.blockedBy]);
const events = (rec: MigrationRunRecord) => rec.trace.map((e) => `${e.kind}:${e.elementId}@${e.time}${e.note ? ` (${e.note})` : ''}`);

describe('migration engine', () => {
  it('uses the edition’s work package and plateau type ids', () => {
    const ids = getEdition('archimate-4').elementTypes.map((t) => t.id);
    expect(ids).toContain('work-package');
    expect(ids).toContain('deliverable');
    expect(ids).toContain('plateau');
  });

  it('ordered transition fixture: exact schedule, timeline, trace and provenance', () => {
    const rec = run(mp());
    expect(sched(rec)).toEqual([
      ['W4', 0, 1, false],
      ['W1', 2, 6, true],
      ['W2', 6, 9, true],
      ['W3', 6, 8, false],
    ]);
    expect(rec.schedule.map((s) => [s.workPackageId, s.name, s.prerequisites])).toEqual([
      ['W4', 'Train staff', []],
      ['W1', 'Migrate CRM', []],
      ['W2', 'Build API', ['W1']],
      ['W3', 'Decommission legacy', ['W1']],
    ]);
    expect(times(rec)).toEqual([
      ['P0', 0, [], []],
      ['P1', 6, ['W1'], []],
      ['P2', 9, ['W2', 'W3'], []],
    ]);
    expect(rec.timeline.map((t) => t.name)).toEqual(['Baseline', 'Transition', 'Target']);
    expect(events(rec)).toEqual([
      'reach:P0@0 (no requirements)',
      'start:W4@0 (fixed start)',
      'finish:W4@1',
      'start:W1@2 (not before 2)',
      'finish:W1@6 (critical)',
      'reach:P1@6 (requires W1)', // reaches come before starts at the same time
      'start:W2@6',
      'start:W3@6',
      'finish:W3@8',
      'finish:W2@9 (critical)',
      'reach:P2@9 (requires W2, W3)',
    ]);
    expect(rec.trace.map((e) => e.seq)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(rec.conflicts).toEqual([]);
    expect(rec.warnings).toEqual(['1 work package(s) are not required by any selected plateau: “Train staff” (W4).']);
    expect(rec).toMatchObject({
      id: 'run-test', mode: 'migration', status: 'completed', termination: 'queue-empty', engineVersion: MIGRATION_ENGINE_VERSION,
      modelHash: 'hash-test', projectId: 'prj-fixture', modelRevision: 0, edition: 'archimate-4', clock: 'discrete-event',
      timeUnit: 'week', seed: 1, startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(Object.fromEntries(rec.metrics.map((m) => [m.key, [m.value, m.unit]]))).toEqual({
      'work-finished': [4, 'work packages'], 'work-total': [4, 'work packages'], 'plateaus-reached': [3, 'plateaus'], 'plateaus-total': [3, 'plateaus'],
      'final-plateau-reached': [9, 'week'], 'work-end': [9, 'week'], critical: [2, 'work packages'], conflicts: [0, 'conflicts'], events: [11, 'events'],
    });
    expect(rec.conventions!.some((c) => c.startsWith('Default transition rule'))).toBe(true);
    expect(rec.conventions!.some((c) => c.startsWith('EnterArch convention: an element is part of a plateau’s architecture state'))).toBe(true);
  });

  it('explicit transition requirements replace the default rule', () => {
    const rec = run(mp({ transitions: { P2: { requires: ['W3', 'W3'] } } }));
    expect(times(rec)).toEqual([
      ['P0', 0, [], []],
      ['P1', 6, ['W1'], []],
      ['P2', 8, ['W3'], []],
    ]);
    expect(rec.warnings).toEqual(['2 work package(s) are not required by any selected plateau: “Build API” (W2), “Train staff” (W4).']);
  });

  it('default rule: direct realization, through a deliverable, and new state members only', () => {
    const model = fixture(
      [
        ['P0', 'plateau', 'Now'], ['P1', 'plateau', 'Next'],
        ['WA', 'work-package'], ['WB', 'work-package'], ['WC', 'work-package'], ['WD', 'work-package'],
        ['WE', 'work-package'], ['WF', 'work-package'], ['WG', 'work-package'], ['WH', 'work-package'],
        ['DB', 'deliverable'], ['DG', 'deliverable'],
        ['X', 'application-component'], ['Y', 'application-component'], ['Z', 'application-component'],
      ],
      [
        ['m0y', 'aggregation', 'P0', 'Y'], ['m0z', 'composition', 'P0', 'Z'],
        ['m1x', 'composition', 'P1', 'X'], ['m1y', 'aggregation', 'P1', 'Y'],
        ['ra', 'realization', 'WA', 'P1'], // directly realizes the plateau
        ['rb1', 'realization', 'WB', 'DB'], ['rb2', 'realization', 'DB', 'P1'], // through a deliverable
        ['rc', 'realization', 'WC', 'X'], // realizes a new member
        ['rd', 'realization', 'WD', 'Y'], // realizes a member that was already there: not required
        ['re', 'realization', 'WE', 'Z'], // member of the first plateau: only direct realization counts there
        ['rf', 'realization', 'WF', 'P0'],
        ['rg1', 'realization', 'WG', 'DG'], ['rg2', 'realization', 'DG', 'X'], // new member through a deliverable
        ['sh', 'serving', 'WH', 'P1'], // not a realization
      ],
    );
    const rec = run({ ...mp(), plateaus: ['P0', 'P1'], work: {}, dependencies: [] }, model);
    expect(times(rec)).toEqual([
      ['P0', 1, ['WF'], []],
      ['P1', 1, ['WA', 'WB', 'WC', 'WG'], []],
    ]);
    expect(rec.conflicts).toEqual([]);
  });

  it('not-before dates delay a start; the critical path follows zero slack', () => {
    const rec = run(mp({ work: { ...mp().work, W3: { duration: 2, notBefore: 7 } } }));
    expect(sched(rec)).toEqual([
      ['W4', 0, 1, false],
      ['W1', 2, 6, true],
      ['W2', 6, 9, true],
      ['W3', 7, 9, true],
    ]);
    expect(rec.trace.find((e) => e.kind === 'start' && e.elementId === 'W3')!.note).toBe('not before 7');
    expect(rec.timeline[2].reachedAt).toBe(9);
  });

  it('a fixed start before a prerequisite finishes is kept and reported', () => {
    const rec = run(mp({ work: { ...mp().work, W2: { duration: 3, fixedStart: 3 } } }));
    expect(sched(rec)).toEqual([
      ['W4', 0, 1, false],
      ['W1', 2, 6, true],
      ['W2', 3, 6, false],
      ['W3', 6, 8, true],
    ]);
    expect(rec.conflicts).toEqual([
      {
        kind: 'fixed-start-before-prerequisite',
        message: '“Build API” (W2) has a fixed start at 3 week, but prerequisite “Migrate CRM” (W1) finishes at 6 week. The fixed start is kept.',
        ids: ['W2', 'W1'],
      },
    ]);
    expect(rec.timeline[2].reachedAt).toBe(8);
    expect(rec.termination).toBe('queue-empty');
  });

  it('a prerequisite cycle deadlocks with the cycle’s ids, blocked trace events and unreachable plateaus', () => {
    const rec = run(mp({ dependencies: [{ from: 'W1', to: 'W3' }, { from: 'W2', to: 'W1' }] }));
    expect(rec).toMatchObject({ status: 'completed', termination: 'deadlock' });
    expect(sched(rec)).toEqual([
      ['W4', 0, 1, true],
      ['W1', null, null, false],
      ['W2', null, null, false],
      ['W3', null, null, false],
    ]);
    expect(times(rec)).toEqual([
      ['P0', 0, [], []],
      ['P1', null, ['W1'], ['W1']],
      ['P2', null, ['W2', 'W3'], ['P1', 'W2', 'W3']],
    ]);
    expect(events(rec)).toEqual([
      'reach:P0@0 (no requirements)',
      'start:W4@0 (fixed start)',
      'finish:W4@1 (critical)',
      'blocked:W1@1 (on a prerequisite cycle)',
      'blocked:W2@1 (on a prerequisite cycle)',
      'blocked:W3@1 (waits for W1)',
      'blocked:P1@1 (blocked by W1)',
      'blocked:P2@1 (blocked by P1, W2, W3)',
    ]);
    expect(rec.conflicts).toEqual([
      {
        kind: 'cycle',
        message: 'Prerequisite cycle: “Migrate CRM” (W1) → “Build API” (W2) → “Migrate CRM” (W1). These work packages can never start.',
        ids: ['W1', 'W2'],
      },
      { kind: 'unreachable-plateau', message: '“Transition” (P1) cannot be reached: “Migrate CRM” (W1) is on a prerequisite cycle.', ids: ['P1', 'W1'] },
      {
        kind: 'unreachable-plateau',
        message:
          '“Target” (P2) cannot be reached: the previous plateau “Transition” (P1) is not reached; “Build API” (W2) is on a prerequisite cycle; “Decommission legacy” (W3) waits for work on a prerequisite cycle.',
        ids: ['P2', 'P1', 'W2', 'W3'],
      },
    ]);
    expect(rec.warnings).toContain('Work packages that wait for work on a prerequisite cycle cannot start: “Decommission legacy” (W3).');

    // A self-dependency is a cycle too, even with a fixed start.
    const self = run(mp({ dependencies: [{ from: 'W4', to: 'W4' }] }));
    expect(self.termination).toBe('deadlock');
    expect(self.conflicts[0]).toMatchObject({ kind: 'cycle', ids: ['W4'] });
    expect(self.schedule.find((s) => s.workPackageId === 'W4')!.start).toBeNull();
    expect(self.timeline.every((t) => t.reachedAt !== null)).toBe(true);
  });

  it('missing work packages in requirements and dependencies', () => {
    const rec = run(mp({ transitions: { P1: { requires: ['W1', 'ghost', 'D1'] } }, dependencies: [{ from: 'W1', to: 'W3' }, { from: 'nope', to: 'W3' }] }));
    expect(rec.conflicts).toEqual([
      { kind: 'missing-work-package', message: 'Dependency “nope” → “Decommission legacy” (W3) ignored: “nope” is not in this model.', ids: ['nope'] },
      {
        kind: 'missing-work-package',
        message: '“Transition” (P1) requires ids that are not work packages: “API release” (D1) is a deliverable, not a work package; “ghost” is not in this model. The plateau cannot be reached.',
        ids: ['P1', 'D1', 'ghost'],
      },
      {
        kind: 'unreachable-plateau',
        message: '“Transition” (P1) cannot be reached: “API release” (D1) is a deliverable, not a work package; “ghost” is not in this model.',
        ids: ['P1', 'D1', 'ghost'],
      },
      { kind: 'unreachable-plateau', message: '“Target” (P2) cannot be reached: the previous plateau “Transition” (P1) is not reached.', ids: ['P2', 'P1'] },
    ]);
    expect(rec.termination).toBe('deadlock');
    expect(times(rec)).toEqual([
      ['P0', 0, [], []],
      ['P1', null, ['D1', 'W1', 'ghost'], ['D1', 'ghost']],
      ['P2', null, ['W2', 'W3'], ['P1']],
    ]);
    // All work still runs: the dependency on the missing id is ignored.
    expect(sched(rec).map((s) => s.slice(0, 3))).toEqual([['W4', 0, 1], ['W1', 2, 6], ['W2', 6, 9], ['W3', 6, 8]]);
    expect(events(rec).slice(-2)).toEqual(['blocked:P1@9 (blocked by D1, ghost)', 'blocked:P2@9 (blocked by P1)']);
  });

  it('out of order: triggering against the plateau order, and later work finishing first', () => {
    const reversed = run(mp({ plateaus: ['P0', 'P2', 'P1'], transitions: { P1: { requires: ['W1'] }, P2: { requires: ['W2', 'W3'] } } }));
    expect(reversed.conflicts).toEqual([
      {
        kind: 'out-of-order',
        message: 'Triggering t-p12 runs from “Transition” (P1) to “Target” (P2), but “Transition” (P1) comes after “Target” (P2) in the plateau order.',
        ids: ['P1', 'P2', 't-p12'],
      },
      {
        kind: 'out-of-order',
        message: 'The work required by “Transition” (P1) is finished at 6 week, before the work required by the earlier plateau “Target” (P2) (finished at 9 week); “Transition” (P1) has to wait for it.',
        ids: ['P2', 'P1'],
      },
    ]);
    expect(times(reversed).map((t) => t.slice(0, 2))).toEqual([['P0', 0], ['P2', 9], ['P1', 9]]);

    const early = run(mp({ transitions: { P1: { requires: ['W2'] }, P2: { requires: ['W3'] } } }));
    expect(early.conflicts.map((c) => [c.kind, c.ids])).toEqual([['out-of-order', ['P1', 'P2']]]);
    expect(times(early).map((t) => t.slice(0, 2))).toEqual([['P0', 0], ['P1', 9], ['P2', 9]]);
  });

  it('a later plateau without requirements is reached with its predecessor and listed for information', () => {
    const rec = run(mp({ transitions: { P2: { requires: [] } } }));
    expect(rec.conflicts).toEqual([
      {
        kind: 'no-requirements',
        message: '“Target” (P2) has no transition requirements (the given list is empty); it is reached together with “Transition” (P1).',
        ids: ['P2'],
      },
    ]);
    expect(times(rec).map((t) => t.slice(0, 2))).toEqual([['P0', 0], ['P1', 6], ['P2', 6]]);
    expect(rec.termination).toBe('queue-empty');
  });

  it('bounds: time limit and event limit stop the replay; stepping, progress and cancel', () => {
    const timed = run(mp({ maxTime: 5 }));
    expect(timed.termination).toBe('time-limit');
    expect(sched(timed)).toEqual([
      ['W4', 0, 1, false],
      ['W1', 2, null, true],
      ['W2', null, null, true],
      ['W3', null, null, false],
    ]);
    expect(times(timed)).toEqual([
      ['P0', 0, [], []],
      ['P1', null, ['W1'], ['W1']],
      ['P2', null, ['W2', 'W3'], ['P1', 'W2', 'W3']],
    ]);
    expect(timed.warnings).toContain('Stopped at max time 5 week: later starts, finishes and plateau reaches are not shown.');
    expect(timed.conflicts).toEqual([]);

    const r = createMigrationRun(project, mp({ maxEvents: 4 }), META);
    expect(r.progress()).toEqual({ processed: 0, total: 4, time: 0 });
    expect(r.step(3)).toBe(3);
    expect(r.result()).toMatchObject({ status: 'running', termination: null, finishedAt: '' });
    expect(r.step(10)).toBe(1);
    expect(r.result().termination).toBe('event-limit');
    expect(r.progress()).toEqual({ processed: 4, total: 4, time: 2 });

    const full = createMigrationRun(project, mp(), META);
    expect(full.progress().total).toBe(11);
    full.step(2);
    full.cancel();
    expect(full.result()).toMatchObject({ status: 'cancelled', termination: 'cancelled' });
    expect(full.step(1)).toBe(0);

    const g = createRun(project, { mode: 'migration', params: mp() }, META);
    g.runToEnd();
    expect(g.result().mode).toBe('migration');
  });

  it('validation lists fatal problems; bad parameters give a failed run without throwing', () => {
    expect(validateMigrationParams(project, mp())).toEqual([]);
    const bad = mp({
      plateaus: ['P0', 'W1', 'P0'],
      work: { W1: { duration: -1, notBefore: Number.NaN }, W2: { duration: 1, fixedStart: -2 } },
      dependencies: [{ from: 'W1' } as { from: string; to: string }],
      transitions: { P1: { requires: 'W1' as unknown as string[] } },
      maxTime: 0,
      maxEvents: 0,
      seed: 1.5,
    });
    expect(validateMigrationParams(project, bad)).toEqual([
      '“W1” is not a plateau in this model.',
      'Plateau “P0” is listed more than once.',
      'Duration of “W1” must be a finite number ≥ 0 (got -1).',
      'Not-before date of “W1” must be a finite number ≥ 0 (got NaN).',
      'Fixed start of “W2” must be a finite number ≥ 0 (got -2).',
      'Dependency 1 needs a from and a to work package id.',
      'Transition requirements for “P1” must be a list of work package ids.',
      'Max time must be greater than 0 (got 0).',
      'Max events must be a positive integer (got 0).',
      'Random seed must be an integer (got 1.5).',
    ]);
    expect(validateMigrationParams(project, mp({ plateaus: [] }))).toEqual(['Select at least one plateau.']);
    const failed = createMigrationRun(project, bad, META);
    expect(failed.done).toBe(true);
    expect(failed.result()).toMatchObject({ status: 'failed', termination: null, schedule: [], timeline: [], trace: [], conventions: [] });
    expect(failed.result().failure).toContain('Plateau “P0” is listed more than once.');

    // Ignored settings are warnings, not failures.
    const warned = run(mp({ work: { ...mp().work, ghost: { duration: 1 }, W3: { duration: 2, notBefore: 5, fixedStart: 4 } }, transitions: { LEG: { requires: [] } } }));
    expect(warned.status).toBe('completed');
    expect(warned.warnings.slice(0, 3)).toEqual([
      'Work package “W3” has a fixed start (4) before its not-before date (5); the fixed start is kept.',
      'Work settings ignored for ids that are not work packages in this model: ghost.',
      'Transition requirements ignored for plateaus that are not in the plateau order: LEG.',
    ]);
  });

  it('default parameters: plateaus along the triggering chain (else by name), every work package with duration 1', () => {
    const d = defaultMigrationParams(project, []);
    expect(d).toEqual({
      plateaus: ['P0', 'P1', 'P2'], // Baseline → Transition → Target, not by name (Baseline, Target, Transition)
      work: { W1: { duration: 1 }, W2: { duration: 1 }, W3: { duration: 1 }, W4: { duration: 1 } },
      dependencies: [],
      transitions: {},
      maxTime: 1000,
      maxEvents: 10_000,
      seed: 1,
      timeUnit: 'week',
    });
    expect(validateMigrationParams(project, d)).toEqual([]);
    const rec = run(d);
    expect(times(rec).map((t) => t.slice(0, 2))).toEqual([['P0', 0], ['P1', 1], ['P2', 2]]);

    const unchained = fixture(ELEMENTS, RELS.filter(([id]) => !id.startsWith('t-p')));
    expect(defaultMigrationParams(unchained, []).plateaus).toEqual(['P0', 'P2', 'P1']);
    expect(defaultMigrationParams(project, ['P2', 'P0', 'W1']).plateaus).toEqual(['P0', 'P2']);
    expect(defaultMigrationParams(project, ['P2']).plateaus).toEqual(['P0', 'P1', 'P2']);
  });

  it('is deterministic, also when elements and relationships are inserted in another order', () => {
    const params = mp({ dependencies: [{ from: 'W1', to: 'W3' }, { from: 'W4', to: 'W2' }] });
    const forward = run(params);
    const shuffled = run(params, fixture([...ELEMENTS].reverse(), [...RELS.slice(6), ...RELS.slice(0, 6)].reverse()));
    expect(run(params)).toEqual(forward);
    expect(shuffled).toEqual(forward);
  });

  it('CSV: provenance, conflicts, schedule and plateau rows', () => {
    const named = fixture(
      ELEMENTS.map((e) => (e[0] === 'W1' ? ['W1', 'work-package', 'Migrate, "CRM"'] : e[0] === 'P2' ? ['P2', 'plateau', '=Target'] : e) as El),
      RELS,
    );
    const r = createMigrationRun(named, mp({ work: { ...mp().work, W2: { duration: 3, fixedStart: 3 } } }), { ...META, scenarioName: 'Plan\nB' });
    r.runToEnd();
    const rec = r.result();
    const csv = runToCsv(rec);
    expect(csv).toBe(migrationRunToCsv(rec));
    const out = csv.trimEnd().split('\n');
    for (const expected of [
      '# scenario: Plan B',
      '# mode: migration',
      `# engine: ${MIGRATION_ENGINE_VERSION}`,
      '# plateau order: P0 → P1 → P2',
      '# conflict: fixed-start-before-prerequisite: “Build API” (W2) has a fixed start at 3 week, but prerequisite “Migrate, "CRM"” (W1) finishes at 6 week. The fixed start is kept. [W2 W1]',
      '# time unit: week',
      '# termination: queue-empty',
      '# metric final-plateau-reached: 8 week',
    ]) {
      expect(out).toContain(expected);
    }
    const header = out.findIndex((l) => l.startsWith('row_type,'));
    expect(out[header]).toBe('row_type,id,name,start_week,finish_week,critical,prerequisites,reached_at_week,requires,blocked_by');
    expect(out.slice(0, header).every((l) => l.startsWith('# '))).toBe(true);
    expect(out.slice(header + 1)).toEqual([
      'work-package,W4,Train staff,0,1,no,,,,',
      'work-package,W1,"Migrate, ""CRM""",2,6,yes,,,,',
      'work-package,W2,Build API,3,6,no,W1,,,',
      'work-package,W3,Decommission legacy,6,8,yes,W1,,,',
      'plateau,P0,Baseline,,,,,0,,',
      'plateau,P1,Transition,,,,,6,W1,',
      "plateau,P2,'=Target,,,,,8,W2 W3,",
    ]);
  });
});
