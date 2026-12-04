import { describe, expect, it } from 'vitest';
import { snapshotHash } from '@enterarch/archimate-core';
import { createImpactRun, ENGINE_VERSION, mulberry32, runImpactScenario, type ImpactRunRecord } from '@enterarch/simulation';
import { fixture, J, META, params, type Rel } from './fixtures.ts';

const run = (...args: Parameters<typeof fixture>) => (p = params()) => {
  const r = createImpactRun(fixture(...args), p, META);
  r.runToEnd();
  return r.result();
};
const timeline = (rec: ImpactRunRecord) => rec.affected.map((a) => [a.elementId, a.firstTime, a.fromElementId ?? null]);

const chain = fixture(['A', 'B', 'C'], [
  ['r1', 'serving', 'A', 'B'],
  ['r2', 'serving', 'B', 'C'],
]);

describe('impact propagation engine', () => {
  it('chain: timestamps, depths, trace and provenance', () => {
    const r = createImpactRun(chain, params({ delays: { serving: { kind: 'fixed', value: 2 } } }), META);
    r.runToEnd();
    const rec = r.result();
    expect(timeline(rec)).toEqual([['A', 0, null], ['B', 2, 'A'], ['C', 4, 'B']]);
    expect(rec.affected.map((a) => a.depth)).toEqual([0, 1, 2]);
    expect(rec.trace.map((e) => `${e.seq}:${e.kind}:${e.elementId}@${e.time}`)).toEqual([
      '0:disrupted:A@0',
      '1:propagated:B@0',
      '2:disrupted:B@2',
      '3:propagated:C@2',
      '4:disrupted:C@4',
    ]);
    expect(rec).toMatchObject({
      id: 'run-test', mode: 'impact-propagation', status: 'completed', termination: 'queue-empty',
      engineVersion: ENGINE_VERSION, policyId: 'enterarch-impact-v1', modelHash: 'hash-test', projectId: 'prj-fixture',
      modelRevision: 0, edition: 'archimate-4', clock: 'discrete-event', timeUnit: 'h', seed: 42,
      startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:00:00.000Z', warnings: [],
    });
    const m = Object.fromEntries(rec.metrics.map((x) => [x.key, [x.value, x.unit]]));
    expect(m).toEqual({
      affected: [3, 'elements'], 'max-time-to-impact': [4, 'h'], 'mean-time-to-impact': [3, 'h'],
      events: [3, 'events'], blocked: [0, 'elements'],
    });
  });

  it('diamond: D is disrupted once, at the earliest time, with a deterministic source', () => {
    const rels: Rel[] = [
      ['r-ab', 'serving', 'A', 'B'],
      ['r-ac', 'serving', 'A', 'C'],
      ['r-bd', 'serving', 'B', 'D'],
      ['r-cd', 'serving', 'C', 'D'],
    ];
    const equal = run(['A', 'B', 'C', 'D'], rels)();
    expect(timeline(equal)).toEqual([['A', 0, null], ['B', 1, 'A'], ['C', 1, 'A'], ['D', 2, 'B']]);
    expect(equal.affected[3].relationshipId).toBe('r-bd');
    expect(equal.trace.filter((e) => e.elementId === 'D' && e.kind === 'disrupted')).toHaveLength(1);
    // Both propagations towards D are traced; only the first arrival disrupts.
    expect(equal.trace.filter((e) => e.elementId === 'D' && e.kind === 'propagated').map((e) => e.fromElementId)).toEqual(['B', 'C']);

    // Faster path via C wins regardless of relationship id order.
    const faster = run(['A', 'B', 'C', 'D'], [...rels.slice(0, 3), ['r-cd', 'flow', 'C', 'D']])(
      params({ delays: { flow: { kind: 'fixed', value: 0.5 } } }),
    );
    expect(faster.affected.find((a) => a.elementId === 'D')).toMatchObject({ firstTime: 1.5, fromElementId: 'C', relationshipId: 'r-cd' });
  });

  it('cycle: terminates, each element disrupted once, warning reported', () => {
    const rec = run(['A', 'B', 'C'], [
      ['r1', 'triggering', 'A', 'B'],
      ['r2', 'triggering', 'B', 'C'],
      ['r3', 'triggering', 'C', 'A'],
    ])();
    expect(rec.termination).toBe('queue-empty');
    expect(timeline(rec)).toEqual([['A', 0, null], ['B', 1, 'A'], ['C', 2, 'B']]);
    expect(rec.warnings.join(' ')).toMatch(/1 cycle\(s\): A → B → C → A/);
  });

  it('equal-time tie-breaking is deterministic and independent of seed and insertion order', () => {
    const els = ['S1', 'S2', 'T'];
    const rels: Rel[] = [
      ['r-s1-t', 'serving', 'S1', 'T'],
      ['r-s2-t', 'serving', 'S2', 'T'],
    ];
    const seeds = [{ elementId: 'S1', time: 0 }, { elementId: 'S2', time: 0 }];
    const a = run(els, rels)(params({ seeds }));
    const b = run([...els].reverse(), [...rels].reverse())(params({ seeds: [...seeds].reverse() }));
    // Seeds at equal time are processed by elementId; arrivals at T tie on (time, elementId), then relationshipId.
    expect(timeline(a)).toEqual([['S1', 0, null], ['S2', 0, null], ['T', 1, 'S1']]);
    expect(a.affected[2]).toMatchObject({ seed: 'S1', relationshipId: 'r-s1-t' });
    expect(b.trace).toEqual(a.trace);
    expect(b.affected).toEqual(a.affected);
  });

  it('junctions are pass-through with the first-leg delay and never reported', () => {
    const rec = run(['A', J('J1'), J('J2'), 'B', 'C'], [
      ['r1', 'serving', 'A', 'J1'],
      ['r2', 'flow', 'J1', 'J2'],
      ['r3', 'flow', 'J2', 'B'],
      ['r4', 'flow', 'J1', 'C'],
    ])(params({ delays: { serving: { kind: 'fixed', value: 2 }, flow: { kind: 'fixed', value: 5 } } }));
    expect(timeline(rec)).toEqual([['A', 0, null], ['B', 2, 'A'], ['C', 2, 'A']]);
    expect(rec.affected[1]).toMatchObject({ depth: 1, relationshipId: 'r1', via: ['r1', 'r2', 'r3'] });
    expect(rec.affected[2].via).toEqual(['r1', 'r4']);
    expect(rec.trace.some((e) => e.elementId.startsWith('J') || e.fromElementId?.startsWith('J'))).toBe(false);
  });

  it('resilient elements block propagation', () => {
    const r = createImpactRun(chain, params({ resilient: ['B'] }), META);
    r.runToEnd();
    const rec = r.result();
    expect(timeline(rec)).toEqual([['A', 0, null]]);
    expect(rec.trace.at(-1)).toMatchObject({ kind: 'blocked', elementId: 'B', fromElementId: 'A', time: 1 });
    expect(rec.metrics.find((m) => m.key === 'blocked')?.value).toBe(1);
  });

  it('composition propagates from the part to the whole', () => {
    const rec = run(['Whole', 'Part'], [['r1', 'composition', 'Whole', 'Part']])(params({ seeds: [{ elementId: 'Part', time: 0 }] }));
    expect(timeline(rec)).toEqual([['Part', 0, null], ['Whole', 1, 'Part']]);
  });

  it('maxTime stops with time-limit; maxEvents stops with event-limit', () => {
    const long = fixture(['A', 'B', 'C', 'D'], [
      ['r1', 'serving', 'A', 'B'],
      ['r2', 'serving', 'B', 'C'],
      ['r3', 'serving', 'C', 'D'],
    ]);
    const t = createImpactRun(long, params({ maxTime: 1.5 }), META);
    t.runToEnd();
    expect(t.result()).toMatchObject({ status: 'completed', termination: 'time-limit' });
    expect(timeline(t.result()).map((x) => x[0])).toEqual(['A', 'B']);

    const e = createImpactRun(long, params({ maxEvents: 2 }), META);
    e.runToEnd();
    expect(e.result()).toMatchObject({ status: 'completed', termination: 'event-limit' });
    expect(e.result().metrics.find((m) => m.key === 'events')?.value).toBe(2);

    // A limit that is exactly reached with nothing left is a normal finish.
    const exact = createImpactRun(long, params({ maxEvents: 4, maxTime: 3 }), META);
    exact.runToEnd();
    expect(exact.result().termination).toBe('queue-empty');
  });

  it('seeded uniform delays reproduce identical traces; another seed differs', () => {
    const star = fixture(['A', 'B', 'C', 'D', 'E', 'F'], [
      ['r1', 'serving', 'A', 'B'],
      ['r2', 'serving', 'A', 'C'],
      ['r3', 'serving', 'A', 'D'],
      ['r4', 'serving', 'B', 'E'],
      ['r5', 'serving', 'C', 'E'],
      ['r6', 'serving', 'D', 'F'],
    ]);
    const go = (seed: number) => {
      const r = createImpactRun(star, params({ seed, delays: { serving: { kind: 'uniform', min: 1, max: 10 } } }), META);
      r.runToEnd();
      return r.result();
    };
    expect(go(7).trace).toEqual(go(7).trace);
    expect(go(7).affected).toEqual(go(7).affected);
    expect(go(8).trace).not.toEqual(go(7).trace);
    for (const a of go(7).affected.slice(1)) expect(a.firstTime).toBeGreaterThanOrEqual(1);
  });

  it('supports stepping, result() mid-run and cancellation', () => {
    const r = createImpactRun(chain, params(), META);
    expect(r.done).toBe(false);
    expect(r.step().map((e) => e.kind)).toEqual(['disrupted', 'propagated']);
    expect(r.result()).toMatchObject({ status: 'running', termination: null, finishedAt: '' });
    r.cancel();
    expect(r.done).toBe(true);
    expect(r.step(5)).toEqual([]);
    expect(r.result()).toMatchObject({ status: 'cancelled', termination: 'cancelled' });
    expect(r.result().affected).toHaveLength(1);

    const s = createImpactRun(chain, params(), META);
    expect(s.step(10).filter((e) => e.kind === 'disrupted')).toHaveLength(3);
    expect(s.done).toBe(true);
  });

  it('warns about unknown seeds and relationship-on-relationship, and fails on invalid params', () => {
    const p = fixture(['A', 'B', ['G', 'grouping']], [
      ['r1', 'serving', 'A', 'B'],
      ['r2', 'aggregation', 'G', 'r1'],
    ]);
    const r = createImpactRun(p, params({ seeds: [{ elementId: 'A', time: 0 }, { elementId: 'ghost', time: 0 }] }), META);
    r.runToEnd();
    const rec = r.result();
    expect(rec.status).toBe('completed');
    expect(rec.warnings.join('\n')).toMatch(/Unknown seed “ghost”/);
    expect(rec.warnings.join('\n')).toMatch(/r2/);

    const bad = createImpactRun(p, params({ policyId: 'nope' }), META);
    expect(bad.done).toBe(true);
    expect(bad.result()).toMatchObject({ status: 'failed', termination: null, trace: [] });
    expect(bad.result().failure).toMatch(/Unknown traversal policy/);
  });

  it('runImpactScenario records the snapshot hash', async () => {
    const rec = await runImpactScenario(chain, params(), 'Async');
    expect(rec.modelHash).toBe(await snapshotHash(chain));
    expect(rec).toMatchObject({ scenarioName: 'Async', status: 'completed' });
    expect(rec.id).toMatch(/^run-/);
  });

  it('mulberry32 is deterministic and in [0, 1)', () => {
    const a = mulberry32(1);
    const b = mulberry32(1);
    const xs = Array.from({ length: 100 }, () => a());
    expect(xs).toEqual(Array.from({ length: 100 }, () => b()));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(mulberry32(2)()).not.toBe(xs[0]);
  });
});
