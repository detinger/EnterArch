import { describe, expect, it } from 'vitest';
import { addElement, addRelationship, createProject, updateElement, type Project } from '@enterarch/archimate-core';
import {
  BEHAVIOUR_ENGINE_VERSION,
  behaviourRunToCsv,
  createBehaviourRun,
  createRun,
  defaultBehaviourParams,
  mulberry32,
  runToCsv,
  validateBehaviourParams,
  type BehaviourParams,
  type BehaviourRunRecord,
} from '@enterarch/simulation';
import { fixture, META, type El, type Rel } from './fixtures.ts';

const P = (...ids: string[]): El[] => ids.map((id) => [id, 'process', id]);
const J = (id: string): El => [id, 'junction'];
const orJunction = (project: Project, id: string) => updateElement(project, id, { junctionType: 'or' });

function bp(overrides: Partial<BehaviourParams> = {}): BehaviourParams {
  return {
    starts: [{ elementId: 'A', time: 0 }],
    relationshipTypes: ['triggering', 'flow'],
    durations: {},
    defaultDuration: { kind: 'fixed', value: 1 },
    linkDelays: {},
    branchRules: {},
    defaultSplit: 'all',
    joinRules: {},
    defaultJoin: 'any',
    maxTime: 1000,
    maxEvents: 10_000,
    seed: 42,
    timeUnit: 'h',
    ...overrides,
  };
}

function run(project: Project, params: BehaviourParams): BehaviourRunRecord {
  const r = createBehaviourRun(project, params, META);
  r.runToEnd();
  return r.result();
}

/** Compact trace: seq:kind:element@time#instance (+ <-from via relationship). */
const lines = (rec: BehaviourRunRecord) =>
  rec.trace.map((e) => `${e.kind}:${e.elementId}@${e.time}#${e.instance}${e.relationshipId ? ` ${e.fromElementId ?? ''}/${e.relationshipId}` : ''}`);
const acts = (rec: BehaviourRunRecord) => rec.activations.map((a) => [a.elementId, a.count, a.firstStart, a.lastComplete]);
const metric = (rec: BehaviourRunRecord, key: string) => rec.metrics.find((m) => m.key === key)?.value;

const diamond: Rel[] = [
  ['r-ab', 'triggering', 'A', 'B'],
  ['r-ac', 'triggering', 'A', 'C'],
  ['r-bd', 'triggering', 'B', 'D'],
  ['r-cd', 'triggering', 'C', 'D'],
];

describe('behaviour engine', () => {
  it('linear chain: durations, link delays, trace, activations and provenance', () => {
    const project = fixture(P('A', 'B', 'C'), [
      ['r1', 'triggering', 'A', 'B'],
      ['r2', 'triggering', 'B', 'C'],
    ]);
    const rec = run(project, bp({ durations: { A: { kind: 'fixed', value: 2 }, B: { kind: 'fixed', value: 3 } }, linkDelays: { triggering: { kind: 'fixed', value: 1 } } }));
    expect(lines(rec)).toEqual([
      'start:A@0#1',
      'complete:A@2#1',
      'send:B@2#1 A/r1',
      'start:B@3#1 A/r1',
      'complete:B@6#1',
      'send:C@6#2 B/r2',
      'start:C@7#1 B/r2',
      'complete:C@8#1',
    ]);
    expect(rec.trace.map((e) => e.seq)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(rec.trace[0].note).toBe('initial start');
    expect(rec.trace[2].note).toBe('link delay 1; arrives at 3');
    expect(rec.activations).toEqual([
      { elementId: 'A', elementName: 'A', elementType: 'process', count: 1, firstStart: 0, lastComplete: 2 },
      { elementId: 'B', elementName: 'B', elementType: 'process', count: 1, firstStart: 3, lastComplete: 6 },
      { elementId: 'C', elementName: 'C', elementType: 'process', count: 1, firstStart: 7, lastComplete: 8 },
    ]);
    expect(rec).toMatchObject({
      id: 'run-test', mode: 'behaviour', status: 'completed', termination: 'queue-empty', engineVersion: BEHAVIOUR_ENGINE_VERSION,
      modelHash: 'hash-test', projectId: 'prj-fixture', projectName: 'Fixture', modelRevision: 0, edition: 'archimate-4',
      clock: 'discrete-event', timeUnit: 'h', seed: 42, startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:00:00.000Z', warnings: [],
    });
    expect(Object.fromEntries(rec.metrics.map((m) => [m.key, [m.value, m.unit]]))).toEqual({
      events: [6, 'events'], activations: [3, 'activations'], completions: [3, 'activations'], 'elements-activated': [3, 'elements'],
      'tokens-sent': [2, 'tokens'], 'tokens-waiting': [0, 'tokens'], makespan: [8, 'h'], clock: [8, 'h'],
    });
    expect(rec.conventions!.length).toBeGreaterThan(5);
    expect(rec.conventions!.some((c) => c.startsWith('Equal-time order: scheduled starts, then completions, then token arrivals'))).toBe(true);
  });

  it('AND fan-out: both branches start at the same time, arrivals ordered by element id', () => {
    // Relationship ids deliberately sort C before B: sends follow relationship id, arrivals follow element id.
    const project = fixture(P('A', 'B', 'C'), [
      ['r1', 'triggering', 'A', 'C'],
      ['r2', 'triggering', 'A', 'B'],
    ]);
    const rec = run(project, bp({ branchRules: { A: { kind: 'all' } } }));
    expect(lines(rec)).toEqual([
      'start:A@0#1',
      'complete:A@1#1',
      'send:C@1#1 A/r1',
      'send:B@1#2 A/r2',
      'start:B@1#1 A/r2',
      'start:C@1#1 A/r1',
      'complete:B@2#1',
      'complete:C@2#1',
    ]);
    expect(rec.warnings).toEqual([]);

    // Without a rule the default split applies and is reported.
    const dflt = run(project, bp());
    expect(lines(dflt)).toEqual(lines(rec));
    expect(dflt.warnings).toEqual(['Default split “all” applied to 1 element(s) with several eligible outgoing relationships and no branch rule: “A” (A).']);

    // An AND junction always splits in parallel, without a warning.
    const viaJunction = fixture([...P('A', 'B', 'C'), J('J1')], [
      ['r0', 'triggering', 'A', 'J1'],
      ['r1', 'triggering', 'J1', 'C'],
      ['r2', 'triggering', 'J1', 'B'],
    ]);
    const j = run(viaJunction, bp());
    expect(lines(j)).toEqual([
      'start:A@0#1',
      'complete:A@1#1',
      'send:J1@1#1 A/r0',
      'send:C@1#2 J1/r1',
      'send:B@1#3 J1/r2',
      'start:B@1#1 J1/r2',
      'start:C@1#1 J1/r1',
      'complete:B@2#1',
      'complete:C@2#1',
    ]);
    expect(j.warnings).toEqual([]);
    expect(j.activations.map((a) => a.elementId)).toEqual(['A', 'B', 'C']);
  });

  it('AND join waits for the slower branch and activates once', () => {
    const project = fixture(P('A', 'B', 'C', 'D'), diamond);
    const rec = run(project, bp({ durations: { C: { kind: 'fixed', value: 5 } }, joinRules: { D: 'all' }, branchRules: { A: { kind: 'all' } } }));
    expect(lines(rec)).toEqual([
      'start:A@0#1',
      'complete:A@1#1',
      'send:B@1#1 A/r-ab',
      'send:C@1#2 A/r-ac',
      'start:B@1#1 A/r-ab',
      'start:C@1#1 A/r-ac',
      'complete:B@2#1',
      'send:D@2#3 B/r-bd',
      'wait:D@2#3 B/r-bd',
      'complete:C@6#1',
      'send:D@6#4 C/r-cd',
      'start:D@6#1 C/r-cd',
      'complete:D@7#1',
    ]);
    expect(rec.trace.find((e) => e.kind === 'wait')!.note).toBe('join (all) waits for r-cd');
    expect(rec.trace.find((e) => e.kind === 'start' && e.elementId === 'D')!.note).toBe('join (all) complete: tokens 3, 4');
    expect(acts(rec).at(-1)).toEqual(['D', 1, 6, 7]);
    expect(rec.warnings).toEqual([]);

    // The same synchronisation through an AND junction (junction joins default to 'all').
    const viaJunction = fixture([...P('A', 'B', 'C', 'D'), J('J1')], [
      ...diamond.slice(0, 2),
      ['r-bj', 'triggering', 'B', 'J1'],
      ['r-cj', 'triggering', 'C', 'J1'],
      ['r-jd', 'triggering', 'J1', 'D'],
    ]);
    const j = run(viaJunction, bp({ durations: { C: { kind: 'fixed', value: 5 } }, branchRules: { A: { kind: 'all' } } }));
    expect(lines(j).slice(6)).toEqual([
      'complete:B@2#1',
      'send:J1@2#3 B/r-bj',
      'wait:J1@2#3 B/r-bj',
      'complete:C@6#1',
      'send:J1@6#4 C/r-cj',
      'send:D@6#5 J1/r-jd',
      'start:D@6#1 J1/r-jd',
      'complete:D@7#1',
    ]);
    expect(j.warnings).toEqual([]);
  });

  it('a join that never completes leaves its token waiting and says so', () => {
    const project = fixture(P('A', 'B', 'C', 'X'), [
      ['r-ab', 'triggering', 'A', 'B'],
      ['r-bc', 'triggering', 'B', 'C'],
      ['r-xc', 'triggering', 'X', 'C'],
    ]);
    const rec = run(project, bp({ joinRules: { C: 'all' } }));
    expect(rec.termination).toBe('queue-empty');
    expect(acts(rec)).toEqual([['A', 1, 0, 1], ['B', 1, 1, 2]]);
    expect(metric(rec, 'tokens-waiting')).toBe(1);
    expect(rec.warnings).toEqual([
      'Tokens were still waiting at “all” joins when the run ended: “C” (C) holds r-bc ×1.',
      '2 element(s) on eligible relationships were never activated: “C” (C), “X” (X).',
    ]);
  });

  it('OR / any join activates once per arriving token', () => {
    const project = fixture(P('A', 'B', 'C', 'D'), diamond);
    const params = bp({ durations: { C: { kind: 'fixed', value: 5 } }, branchRules: { A: { kind: 'all' } } });
    const anyRule = run(project, { ...params, joinRules: { D: 'any' } });
    expect(acts(anyRule).at(-1)).toEqual(['D', 2, 2, 7]);
    expect(lines(anyRule).filter((l) => l.startsWith('start:D'))).toEqual(['start:D@2#1 B/r-bd', 'start:D@6#2 C/r-cd']);
    expect(anyRule.warnings).toEqual([]);

    // Default join 'any' is applied and reported.
    const dflt = run(project, params);
    expect(lines(dflt)).toEqual(lines(anyRule));
    expect(dflt.warnings).toEqual(['Default join “any” applied to 1 element(s) with several eligible incoming relationships and no join rule: “D” (D).']);

    // OR junction joins 'any' without a rule and without a warning.
    let viaOr = fixture([...P('A', 'B', 'C', 'D'), J('J1')], [
      ...diamond.slice(0, 2),
      ['r-bj', 'triggering', 'B', 'J1'],
      ['r-cj', 'triggering', 'C', 'J1'],
      ['r-jd', 'triggering', 'J1', 'D'],
    ]);
    viaOr = orJunction(viaOr, 'J1');
    const j = run(viaOr, params);
    expect(acts(j).at(-1)).toEqual(['D', 2, 2, 7]);
    expect(j.warnings).toEqual([]);
  });

  it('exclusive split: weighted, seeded and reproducible', () => {
    const project = fixture(P('A', 'B', 'C'), [
      ['r1', 'triggering', 'A', 'B'],
      ['r2', 'triggering', 'A', 'C'],
    ]);
    const starts = Array.from({ length: 200 }, (_, i) => ({ elementId: 'A', time: i }));
    const params = bp({ starts, seed: 7, branchRules: { A: { kind: 'exclusive', weights: { r1: 1, r2: 3 } } } });
    const rec = run(project, params);
    const chosen = rec.trace.filter((e) => e.kind === 'choose').map((e) => e.relationshipId);
    expect(chosen).toHaveLength(200);
    // Only the choices draw (fixed durations and zero link delays use no draw): the k-th
    // completion of A uses the k-th number of mulberry32(7).
    const rng = mulberry32(7);
    expect(chosen).toEqual(Array.from({ length: 200 }, () => (rng() * 4 < 1 ? 'r1' : 'r2')));
    const share = chosen.filter((r) => r === 'r1').length / 200;
    expect(share).toBeGreaterThan(0.15);
    expect(share).toBeLessThan(0.35);
    expect(rec.trace.find((e) => e.kind === 'choose')!.note).toMatch(/^exclusive split: weight [13] of 4$/);
    expect(run(project, params)).toEqual(rec);
    expect(run(project, { ...params, seed: 8 }).trace).not.toEqual(rec.trace);

    // Choose precedes the send of the same token.
    const firstChoose = rec.trace.findIndex((e) => e.kind === 'choose');
    expect(rec.trace[firstChoose + 1]).toMatchObject({ kind: 'send', instance: rec.trace[firstChoose].instance, relationshipId: rec.trace[firstChoose].relationshipId });
  });

  it('exclusive split edge cases: zero and missing weights, first, uniform default, all-zero', () => {
    const project = fixture(P('A', 'B', 'C'), [
      ['r1', 'triggering', 'A', 'B'],
      ['r2', 'triggering', 'A', 'C'],
    ]);
    const starts = Array.from({ length: 20 }, (_, i) => ({ elementId: 'A', time: i }));
    const zero = run(project, bp({ starts, branchRules: { A: { kind: 'exclusive', weights: { r1: 0, r2: 1 } } } }));
    expect(new Set(zero.trace.filter((e) => e.kind === 'choose').map((e) => e.relationshipId))).toEqual(new Set(['r2']));
    expect(zero.warnings).toEqual(['1 element(s) on eligible relationships were never activated: “B” (B).']);

    const missing = run(project, bp({ starts, branchRules: { A: { kind: 'exclusive', weights: { r1: 2, ghost: 1 } } } }));
    expect(new Set(missing.trace.filter((e) => e.kind === 'choose').map((e) => e.relationshipId))).toEqual(new Set(['r1']));
    expect(missing.warnings).toEqual([
      'Branch rule for “A”: weights for “ghost” ignored (not eligible outgoing relationships of this element).',
      'Branch rule for “A”: “r2” has no weight and is never chosen.',
      '1 element(s) on eligible relationships were never activated: “C” (C).',
    ]);

    const first = run(project, bp({ branchRules: { A: { kind: 'first' } } }));
    expect(first.trace.filter((e) => e.kind === 'choose').map((e) => [e.relationshipId, e.note])).toEqual([['r1', 'first eligible relationship in id order']]);
    expect(acts(first).map((a) => a[0])).toEqual(['A', 'B']);

    const uniform = run(project, bp({ starts, defaultSplit: 'exclusive-uniform' }));
    const picks = uniform.trace.filter((e) => e.kind === 'choose');
    expect(picks).toHaveLength(20);
    expect(picks[0].note).toBe('exclusive split: 1 of 2 equally likely');
    expect(new Set(picks.map((e) => e.relationshipId))).toEqual(new Set(['r1', 'r2']));
    expect(uniform.warnings).toEqual(['Default split “exclusive-uniform” applied to 1 element(s) with several eligible outgoing relationships and no branch rule: “A” (A).']);

    const allZero = bp({ branchRules: { A: { kind: 'exclusive', weights: { r1: 0, r2: 0 } } } });
    expect(validateBehaviourParams(project, allZero)).toEqual(['Branch rule for “A”: at least one eligible outgoing relationship needs a weight greater than 0.']);
    const failed = createBehaviourRun(project, allZero, META);
    expect(failed.done).toBe(true);
    expect(failed.result()).toMatchObject({ status: 'failed', termination: null, failure: 'Branch rule for “A”: at least one eligible outgoing relationship needs a weight greater than 0.', trace: [] });
  });

  it('equal-time tie-breaking: starts, then completions, then arrivals; then element id, relationship id, insertion', () => {
    const project = fixture(P('A', 'B', 'C', 'X', 'Y'), [
      ['r2', 'triggering', 'A', 'C'],
      ['r9', 'triggering', 'A', 'B'],
      ['r1', 'triggering', 'Y', 'B'],
    ]);
    const rec = run(project, bp({
      // Listed out of order on purpose: queue order, not list order, decides.
      starts: [{ elementId: 'X', time: 1 }, { elementId: 'Y', time: 0 }, { elementId: 'A', time: 0 }],
      joinRules: { B: 'any' },
      branchRules: { A: { kind: 'all' } },
    }));
    expect(lines(rec)).toEqual([
      'start:A@0#1', // starts at t=0 by element id
      'start:Y@0#1',
      'start:X@1#1', // a scheduled start comes before completions at the same time
      'complete:A@1#1',
      'send:C@1#1 A/r2', // outgoing relationships in id order
      'send:B@1#2 A/r9',
      'complete:Y@1#1',
      'send:B@1#3 Y/r1',
      'start:B@1#1 Y/r1', // arrivals: element id B before C; at B relationship r1 before r9 although r9 was sent first
      'start:B@1#2 A/r9',
      'start:C@1#1 A/r2',
      'complete:B@2#1', // completions: element id, then insertion order
      'complete:B@2#2',
      'complete:C@2#1',
      'complete:X@2#1',
    ]);
  });

  it('cycles end at the event limit or the time limit with a limit event', () => {
    const project = fixture(P('A', 'B'), [
      ['r1', 'triggering', 'A', 'B'],
      ['r2', 'triggering', 'B', 'A'],
    ]);
    const events = createBehaviourRun(project, bp({ maxEvents: 10 }), META);
    events.runToEnd();
    const rec = events.result();
    expect(rec).toMatchObject({ status: 'completed', termination: 'event-limit' });
    expect(events.progress()).toEqual({ processed: 10, total: 10, time: 5 });
    expect(rec.trace.at(-1)).toMatchObject({ kind: 'limit', elementId: 'B', fromElementId: 'A', relationshipId: 'r1', instance: 5, time: 5 });
    expect(rec.trace.at(-1)!.note).toBe('max events (10) reached; first unprocessed event: token 5 arriving at “B” along “r1” at 5');
    expect(rec.trace.filter((e) => e.kind === 'limit')).toHaveLength(1);

    const time = run(project, bp({ maxTime: 3.5 }));
    expect(time.termination).toBe('time-limit');
    expect(time.trace.at(-1)).toMatchObject({ kind: 'limit', elementId: 'B', time: 4 });
    expect(time.trace.at(-1)!.note).toMatch(/^max time 3.5 h reached; first unprocessed event: completion 2 of “B” at 4$/);
    expect(Math.max(...time.trace.slice(0, -1).map((e) => e.time))).toBeLessThanOrEqual(3.5);
  });

  it('only the chosen relationship types carry tokens', () => {
    const project = fixture(P('A', 'B', 'C', 'D'), [
      ['r-t', 'triggering', 'A', 'B'],
      ['r-f', 'flow', 'A', 'C'],
      ['r-s', 'serving', 'A', 'D'],
    ]);
    const ids = (rec: BehaviourRunRecord) => rec.activations.map((a) => a.elementId);
    expect(ids(run(project, bp({ relationshipTypes: ['triggering'] })))).toEqual(['A', 'B']);
    expect(ids(run(project, bp({ relationshipTypes: ['flow'] })))).toEqual(['A', 'C']);
    const both = run(project, bp({ relationshipTypes: ['flow', 'triggering'], linkDelays: { flow: { kind: 'fixed', value: 2 } } }));
    expect(both.activations.map((a) => [a.elementId, a.firstStart])).toEqual([['A', 0], ['B', 1], ['C', 3]]);
  });

  it('junctions pass tokens on without taking time and are not activations', () => {
    const project = fixture([...P('A', 'B'), J('J1'), J('J2')], [
      ['r1', 'triggering', 'A', 'J1'],
      ['r2', 'triggering', 'J1', 'B'],
      ['r3', 'triggering', 'A', 'J2'],
    ]);
    const rec = run(project, bp({ linkDelays: { triggering: { kind: 'fixed', value: 2 } }, durations: { J1: { kind: 'fixed', value: 50 } }, branchRules: { A: { kind: 'all' } } }));
    expect(lines(rec)).toEqual([
      'start:A@0#1',
      'complete:A@1#1',
      'send:J1@1#1 A/r1',
      'send:J2@1#2 A/r3',
      'send:B@3#3 J1/r2', // J1 passes on at once at the arrival time
      'drop:J2@3#2 A/r3', // J2 has nowhere to go
      'start:B@5#1 J1/r2',
      'complete:B@6#1',
    ]);
    expect(rec.activations.map((a) => a.elementId)).toEqual(['A', 'B']);
    expect(rec.warnings).toEqual([
      'Duration for junction “J1” ignored: junctions take no time.',
      'Tokens were dropped at junction(s) without eligible outgoing relationships: “J2” (J2).',
    ]);
  });

  it('validation lists every fatal problem in plain language', () => {
    const project = fixture([...P('A', 'B', 'C'), J('J1')], [
      ['r1', 'triggering', 'A', 'B'],
      ['r2', 'triggering', 'A', 'C'],
    ]);
    expect(validateBehaviourParams(project, bp())).toEqual([]);
    expect(
      validateBehaviourParams(
        project,
        bp({
          starts: [],
          relationshipTypes: [],
          defaultDuration: { kind: 'fixed', value: -1 },
          durations: { B: { kind: 'uniform', min: 5, max: 2 } },
          linkDelays: { serving: { kind: 'fixed', value: 1 } } as BehaviourParams['linkDelays'],
          defaultSplit: 'some' as BehaviourParams['defaultSplit'],
          defaultJoin: 'none' as BehaviourParams['defaultJoin'],
          branchRules: { A: { kind: 'exclusive', weights: { r1: -1, r2: Number.NaN } } },
          joinRules: { B: 'both' as 'all' },
          maxTime: 0,
          maxEvents: 1.5,
          seed: 0.5,
        }),
      ),
    ).toEqual([
      'Add at least one start element.',
      'Choose at least one relationship type (triggering or flow) for tokens to travel along.',
      'Default duration must not be negative (got -1).',
      'Duration of “B”: min (5) is greater than max (2).',
      'Link delay given for unknown relationship type “serving”.',
      'Default split must be all, first or exclusive-uniform (got “some”).',
      'Default join must be all or any (got “none”).',
      'Branch rule for “A”: the weight of “r1” must be a finite number ≥ 0 (got -1).',
      'Branch rule for “A”: the weight of “r2” must be a finite number ≥ 0 (got NaN).',
      'Join rule for “B” must be all or any (got “both”).',
      'Max time must be greater than 0 (got 0).',
      'Max events must be a positive integer (got 1.5).',
      'Random seed must be an integer (got 0.5).',
    ]);
    expect(validateBehaviourParams(project, bp({ starts: [{ elementId: 'ghost', time: -1 }, { elementId: 'J1', time: 0 }] }))).toEqual([
      'Start “ghost” time must be a finite number ≥ 0 (got -1).',
      'None of the start elements can start: use elements of this model that are not junctions.',
    ]);
    // Bad parameters never throw: the run is recorded as failed.
    const failed = createBehaviourRun(project, bp({ maxEvents: 0 }), META);
    expect(failed.result()).toMatchObject({ status: 'failed', failure: 'Max events must be a positive integer (got 0).', conventions: [] });
    expect(failed.step(5)).toBe(0);
  });

  it('ignored ids and rules become warnings', () => {
    const project = fixture([...P('A', 'B'), J('J1')], [['r1', 'triggering', 'A', 'B']]);
    const rec = run(project, bp({
      starts: [{ elementId: 'A', time: 0 }, { elementId: 'ghost', time: 0 }, { elementId: 'J1', time: 0 }],
      durations: { nope: { kind: 'fixed', value: 1 } },
      branchRules: { A: { kind: 'first' }, zz: { kind: 'all' } },
      joinRules: { B: 'all' },
    }));
    expect(rec.status).toBe('completed');
    expect(rec.warnings).toEqual([
      'Start “ghost” ignored: it is not an element in this model.',
      'Start “J1” ignored: junctions only pass tokens on.',
      'Duration for “nope” ignored: it is not an element in this model.',
      'Branch rule for “A” ignored: it has 1 eligible outgoing relationship(s), so there is nothing to split.',
      'Branch rule for “zz” ignored: it is not an element in this model.',
      'Join rule for “B” ignored: it has 1 eligible incoming relationship(s), so there is nothing to join.',
    ]);
  });

  it('is deterministic, also when elements and relationships are inserted in another order', () => {
    const elements: El[] = [...P('A', 'B', 'C', 'D', 'E'), J('J1')];
    const rels: Rel[] = [
      ['r-ab', 'triggering', 'A', 'B'],
      ['r-ac', 'triggering', 'A', 'C'],
      ['r-bj', 'flow', 'B', 'J1'],
      ['r-cj', 'flow', 'C', 'J1'],
      ['r-jd', 'triggering', 'J1', 'D'],
      ['r-je', 'triggering', 'J1', 'E'],
      ['r-da', 'triggering', 'D', 'A'],
    ];
    const params = bp({
      starts: [{ elementId: 'A', time: 0 }, { elementId: 'A', time: 0.5 }],
      defaultDuration: { kind: 'uniform', min: 0.5, max: 2 },
      linkDelays: { flow: { kind: 'uniform', min: 0, max: 1 } },
      defaultSplit: 'exclusive-uniform',
      joinRules: { J1: 'any' },
      maxEvents: 300,
      seed: 99,
    });
    const forward = run(fixture(elements, rels), params);
    const again = run(fixture(elements, rels), params);
    const shuffled = run(fixture([...elements].reverse(), [rels[3], rels[6], rels[0], rels[5], rels[2], rels[4], rels[1]]), params);
    expect(again).toEqual(forward);
    expect(shuffled).toEqual(forward);
    expect(forward.termination).toBe('event-limit');
    expect(forward.trace.length).toBeGreaterThan(300);
  });

  it('steps, reports progress, can be cancelled and is readable while running', () => {
    const project = fixture(P('A', 'B', 'C'), [
      ['r1', 'triggering', 'A', 'B'],
      ['r2', 'triggering', 'B', 'C'],
    ]);
    const r = createBehaviourRun(project, bp(), META);
    expect(r.progress()).toEqual({ processed: 0, total: 10_000, time: 0 });
    expect(r.step(3)).toBe(3);
    expect(r.progress()).toEqual({ processed: 3, total: 10_000, time: 1 });
    expect(r.result()).toMatchObject({ status: 'running', termination: null, finishedAt: '' });
    expect(r.step(100)).toBe(3);
    expect(r.done).toBe(true);
    expect(r.step(1)).toBe(0);

    const c = createBehaviourRun(project, bp(), META);
    c.step(2);
    c.cancel();
    expect(c.result()).toMatchObject({ status: 'cancelled', termination: 'cancelled' });
    expect(c.step(1)).toBe(0);

    // Generic dispatcher.
    const g = createRun(project, { mode: 'behaviour', params: bp() }, META);
    g.runToEnd();
    expect(g.result().mode).toBe('behaviour');
  });

  it('default parameters start from the selection, else from source events', () => {
    let project = createProject({ name: 'Defaults', id: 'prj-d', now: '2026-01-01T00:00:00.000Z' });
    for (const [id, type, name] of [['e1', 'event', 'Order received'], ['p1', 'process', 'Handle'], ['p0', 'process', 'Prepare'], ['p2', 'process', 'Ship']]) {
      project = addElement(project, { id, type, name }).project;
    }
    for (const [id, source, target] of [['r1', 'e1', 'p1'], ['r2', 'p0', 'p1'], ['r3', 'p1', 'p2']]) {
      project = addRelationship(project, { id, type: 'triggering', source, target }).project;
    }
    const d = defaultBehaviourParams(project, []);
    expect(d).toMatchObject({
      starts: [{ elementId: 'e1', time: 0 }], relationshipTypes: ['triggering', 'flow'], defaultDuration: { kind: 'fixed', value: 1 },
      defaultSplit: 'all', defaultJoin: 'any', maxTime: 1000, maxEvents: 10_000, seed: 1, timeUnit: 'h',
    });
    expect(validateBehaviourParams(project, d)).toEqual([]);
    expect(defaultBehaviourParams(project, ['p2', 'ghost', 'p0']).starts).toEqual([{ elementId: 'p0', time: 0 }, { elementId: 'p2', time: 0 }]);
    const r = createBehaviourRun(project, d, META);
    r.runToEnd();
    expect(r.result().activations.map((a) => a.elementId)).toEqual(['e1', 'p1', 'p2']);
  });

  it('CSV: provenance, conventions and the trace with quoting and formula neutralisation', () => {
    const project = fixture([['=A', 'process', 'Start, "quoted"'], ...P('B', 'C')], [
      ['r1', 'triggering', '=A', 'B'],
      ['r2', 'triggering', 'B', 'C'],
      ['r3', 'triggering', '=A', 'C'],
    ]);
    const r = createBehaviourRun(project, bp({ starts: [{ elementId: '=A', time: 0 }], joinRules: { C: 'all' }, branchRules: { '=A': { kind: 'all' } } }), { ...META, scenarioName: 'Happy\npath' });
    r.runToEnd();
    const rec = r.result();
    const csv = runToCsv(rec);
    expect(csv).toBe(behaviourRunToCsv(rec));
    const out = csv.trimEnd().split('\n');
    for (const expected of [
      '# scenario: Happy path',
      '# mode: behaviour',
      `# engine: ${BEHAVIOUR_ENGINE_VERSION}`,
      '# relationship types: triggering flow',
      '# starts: =A@0',
      '# default split: all',
      '# default join: any',
      '# seed: 42',
      '# time unit: h',
      '# termination: queue-empty',
      '# metric events: 7 events',
    ]) {
      expect(out).toContain(expected);
    }
    expect(out.filter((l) => l.startsWith('# convention: ')).length).toBe(rec.conventions!.length);
    const header = out.findIndex((l) => l.startsWith('seq,'));
    expect(out[header]).toBe('seq,time_h,kind,element_id,element_name,from_element_id,relationship_id,instance,note');
    expect(out.slice(0, header).every((l) => l.startsWith('# '))).toBe(true);
    expect(out.slice(header + 1)).toEqual([
      `0,0,start,'=A,"Start, ""quoted""",,,1,initial start`,
      `1,1,complete,'=A,"Start, ""quoted""",,,1,`,
      "2,1,send,B,B,'=A,r1,1,",
      "3,1,send,C,C,'=A,r3,2,",
      "4,1,start,B,B,'=A,r1,1,",
      "5,1,wait,C,C,'=A,r3,2,join (all) waits for r2",
      '6,2,complete,B,B,,,1,',
      '7,2,send,C,C,B,r2,3,',
      '8,2,start,C,C,B,r2,1,"join (all) complete: tokens 3, 2"',
      '9,3,complete,C,C,,,1,',
    ]);
  });
});
