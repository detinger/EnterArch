import { describe, expect, it } from 'vitest';
import type { Project } from '@enterarch/archimate-core';
import {
  CAPACITY_ENGINE_VERSION,
  capacityRunToCsv,
  createCapacityRun,
  defaultCapacityParams,
  runToCsv,
  suggestStations,
  validateCapacityParams,
  type CapacityParams,
  type CapacityRunRecord,
  type Distribution,
} from '@enterarch/simulation';
import { fixture, J, META, type El, type Rel } from './fixtures.ts';

type StationSpec = CapacityParams['stations'][number];

const fixed = (value: number): Distribution => ({ kind: 'fixed', value });
const expo = (mean: number): Distribution => ({ kind: 'exponential', mean });
const station = (elementId: string, overrides: Partial<StationSpec> = {}): StationSpec => ({
  elementId,
  servers: 1,
  service: fixed(0.5),
  discipline: 'fifo',
  ...overrides,
});

/** Deterministic D/D/1 by default: one request every 2 min, 0.5 min of service. */
const params = (overrides: Partial<CapacityParams> = {}): CapacityParams => ({
  stations: [station('A')],
  arrivals: { kind: 'fixed-interval', interval: 2 },
  warmup: 0,
  maxTime: 100,
  maxEvents: 1_000_000,
  seed: 3,
  timeUnit: 'min',
  seriesPoints: 11,
  ...overrides,
});

const model = fixture(['A', 'B', 'C']);

const runCap = (p: CapacityParams, project: Project = model): CapacityRunRecord => {
  const run = createCapacityRun(project, p, META);
  run.runToEnd();
  return run.result();
};

/** Conservation must hold exactly in every run. */
const expectConserved = (rec: CapacityRunRecord) => {
  const c = rec.conservation;
  expect(c.holds).toBe(true);
  expect(c.arrived).toBe(c.completed + c.inSystem + c.dropped);
  expect(c.dropped).toBe(rec.stations.reduce((s, st) => s + st.dropped, 0));
  expect(c.completed).toBe(rec.endToEnd.completed);
};

const mm1 = (overrides: Partial<CapacityParams> = {}) =>
  params({ stations: [station('A', { service: expo(1) })], arrivals: { kind: 'poisson', rate: 0.5 }, ...overrides });

describe('capacity: deterministic queues', () => {
  it('D/D/1 with interval > service: zero wait and utilization = service / interval exactly', () => {
    const rec = runCap(params());
    expect(rec.stations).toEqual([
      { elementId: 'A', elementName: 'A', servers: 1, arrived: 50, completed: 50, dropped: 0, utilization: 0.25, meanQueue: 0, maxQueue: 0, meanWait: 0, p95Wait: 0, throughput: 0.5 },
    ]);
    expect(rec.endToEnd).toEqual({ completed: 50, meanLatency: 0.5, p50: 0.5, p95: 0.5, max: 0.5 });
    expect(rec.conservation).toEqual({ arrived: 50, completed: 50, inSystem: 0, dropped: 0, holds: true });
    expect(rec).toMatchObject({
      id: 'run-test', mode: 'capacity', status: 'completed', termination: 'queue-empty', engineVersion: CAPACITY_ENGINE_VERSION,
      clock: 'discrete-event', timeUnit: 'min', seed: 3, modelHash: 'hash-test', warnings: [],
    });
    // Series: 11 points over [0, 100]; a request is in service at every multiple of 10 except 100.
    expect(rec.series.map((s) => s.time)).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(rec.series.map((s) => s.busy[0])).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0]);
    expect(rec.series.every((s) => s.queues.length === 1 && s.queues[0] === 0)).toBe(true);
    const m = Object.fromEntries(rec.metrics.map((x) => [x.key, [x.value, x.unit]]));
    expect(m).toMatchObject({ arrived: [50, 'requests'], throughput: [0.5, 'requests/min'], 'mean-latency': [0.5, 'min'], 'max-utilization': [0.25, 'fraction'], 'simulated-time': [100, 'min'] });
    expect(rec.conventions!.some((c) => c.startsWith('Events at the same time: service completions first'))).toBe(true);
  });

  it('D/D/1 at ρ = 1: completions before arrivals at equal times, so still no wait; utilization exactly 1 and an unstable-load warning', () => {
    const rec = runCap(params({ arrivals: { kind: 'fixed-interval', interval: 1 }, stations: [station('A', { service: fixed(1) })] }));
    expect(rec.stations[0]).toMatchObject({ arrived: 100, completed: 100, utilization: 1, meanWait: 0, maxQueue: 0 });
    expect(rec.warnings).toEqual(['Station 1 (“A”): offered load ρ = arrival rate × mean service time ÷ servers = 1 ≥ 1; the queue is unstable and grows without bound, so waits and latency depend on max time.']);
    expectConserved(rec);
  });

  it('tandem D/D stations: per-station utilization, flow between stations and end-to-end latency', () => {
    const rec = runCap(params({ stations: [station('A'), station('B', { service: fixed(1) })] }));
    expect(rec.stations.map((s) => [s.arrived, s.completed, s.utilization, s.meanWait])).toEqual([
      [50, 50, 0.25, 0],
      [50, 50, 0.5, 0],
    ]);
    expect(rec.endToEnd).toEqual({ completed: 50, meanLatency: 1.5, p50: 1.5, p95: 1.5, max: 1.5 });
    expect(rec.series[0]).toEqual({ time: 0, queues: [0, 0], busy: [1, 0] });
    expectConserved(rec);
  });

  it('warm-up: per-request statistics count later arrivals only; time-based statistics include earlier requests still in service', () => {
    // Arrivals every 2 min, service 1.5 min, warm-up 9: the request that arrived at 8 is busy until 9.5.
    const rec = runCap(params({ warmup: 9, stations: [station('A', { service: fixed(1.5) })] }));
    expect(rec.stations[0]).toMatchObject({ arrived: 45, completed: 45, meanWait: 0 });
    expect(rec.stations[0].utilization).toBeCloseTo((45 * 1.5 + 0.5) / 91, 12);
    expect(rec.stations[0].throughput).toBeCloseTo(46 / 91, 12);
    expect(rec.conservation).toEqual({ arrived: 45, completed: 45, inSystem: 0, dropped: 0, holds: true });
    expect(rec.conventions!.some((c) => c.startsWith('Warm-up 9 min: per-request statistics'))).toBe(true);
  });
});

describe('capacity: stochastic queues against queueing theory', () => {
  // Tolerances are ≈ 4–5 standard deviations of the estimate, measured over 30 seeds.
  it('M/M/1 with ρ = 0.5: utilization ≈ ρ, mean wait in queue ≈ ρ/(μ − λ) = 1, Lq ≈ λ·Wq, W ≈ 1/(μ − λ)', () => {
    const rec = runCap(mm1({ maxTime: 100_000, warmup: 100, seriesPoints: 50 }));
    const s = rec.stations[0];
    expect(Math.abs(s.utilization - 0.5)).toBeLessThan(0.015);
    expect(Math.abs(s.meanWait - 1)).toBeLessThan(0.1);
    expect(Math.abs(s.meanQueue - 0.5)).toBeLessThan(0.06);
    expect(Math.abs(rec.endToEnd.meanLatency - 2)).toBeLessThan(0.12);
    expect(Math.abs(s.throughput - 0.5)).toBeLessThan(0.01);
    expect(rec.series).toHaveLength(50);
    // Either the system was empty at max time or requests were still in it.
    expect(['queue-empty', 'time-limit']).toContain(rec.termination);
    expectConserved(rec);
  });

  it('M/M/2 with λ = 1, μ = 1: utilization ≈ 0.5 and Erlang-C mean wait ≈ 1/3', () => {
    const rec = runCap(mm1({ stations: [station('A', { servers: 2, service: expo(1) })], arrivals: { kind: 'poisson', rate: 1 }, maxTime: 50_000, warmup: 100 }));
    const s = rec.stations[0];
    expect(Math.abs(s.utilization - 0.5)).toBeLessThan(0.015);
    expect(Math.abs(s.meanWait - 1 / 3)).toBeLessThan(0.04);
    expectConserved(rec);
  });

  it('M/M/1/1 loss system (queue limit 0): Erlang-B blocking 1/2, nobody waits', () => {
    const rec = runCap(mm1({ stations: [station('A', { service: expo(1), queueLimit: 0 })], arrivals: { kind: 'poisson', rate: 1 }, maxTime: 20_000 }));
    const s = rec.stations[0];
    expect(Math.abs(s.dropped / s.arrived - 0.5)).toBeLessThan(0.03);
    expect(s).toMatchObject({ maxQueue: 0, meanQueue: 0, meanWait: 0, p95Wait: 0 });
    expect(s.dropped).toBeGreaterThan(0);
    expectConserved(rec);
  });

  it('tandem M/M/1 stations: each behaves like M/M/1 and flow is conserved between stations', () => {
    const rec = runCap(mm1({ stations: ['A', 'B', 'C'].map((id) => station(id, { service: expo(1) })), maxTime: 20_000 }));
    for (const s of rec.stations) expect(Math.abs(s.utilization - 0.5)).toBeLessThan(0.03);
    for (let i = 1; i < 3; i++) expect(rec.stations[i].arrived).toBe(rec.stations[i - 1].completed);
    // Jackson network: latency ≈ 3 × 1/(μ − λ) = 6.
    expect(Math.abs(rec.endToEnd.meanLatency - 6)).toBeLessThan(0.6);
    expect(rec.series.every((pt) => pt.queues.length === 3 && pt.busy.length === 3)).toBe(true);
    expectConserved(rec);
  });

  it('lifo vs fifo with equal service times: identical queue-length process (so equal mean wait by Little’s law); lifo has the longer tail', () => {
    const p = (discipline: StationSpec['discipline']) =>
      mm1({ stations: [station('A', { service: fixed(1), discipline })], arrivals: { kind: 'poisson', rate: 0.8 }, maxTime: 20_000, seed: 5 });
    const fifo = runCap(p('fifo'));
    const lifo = runCap(p('lifo'));
    const [f, l] = [fifo.stations[0], lifo.stations[0]];
    expect(l.meanQueue).toBe(f.meanQueue);
    expect(l.utilization).toBe(f.utilization);
    expect(l.maxQueue).toBe(f.maxQueue);
    expect(l.completed).toBe(f.completed);
    expect(lifo.series).toEqual(fifo.series);
    expect(Math.abs(l.meanWait / f.meanWait - 1)).toBeLessThan(0.03);
    expect(lifo.endToEnd.max).toBeGreaterThan(fifo.endToEnd.max);
    expectConserved(fifo);
    expectConserved(lifo);
  });

  it('shortest-first reduces the mean wait against fifo on the same seed (same service times per request)', () => {
    const p = (discipline: StationSpec['discipline']) =>
      mm1({ stations: [station('A', { service: expo(1), discipline })], arrivals: { kind: 'poisson', rate: 0.8 }, maxTime: 20_000, seed: 5 });
    const fifo = runCap(p('fifo'));
    const sf = runCap(p('shortest-first'));
    expect(sf.stations[0].meanWait).toBeLessThan(0.8 * fifo.stations[0].meanWait);
    expect(sf.stations[0].utilization).toBeCloseTo(fifo.stations[0].utilization, 9);
    expect(sf.stations[0].arrived).toBe(fifo.stations[0].arrived);
    expectConserved(sf);
  });
});

describe('capacity: bounds, stepping and cancellation', () => {
  it('a run cut by max time keeps unfinished requests in the system; ρ ≥ 1 is warned about', () => {
    const rec = runCap(mm1({ arrivals: { kind: 'poisson', rate: 2 }, stations: [station('A', { service: expo(1) })], maxTime: 200 }));
    expect(rec.termination).toBe('time-limit');
    expect(rec.conservation.inSystem).toBeGreaterThan(100);
    expect(rec.warnings[0]).toMatch(/offered load ρ = .* = 2 ≥ 1; the queue is unstable/);
    expectConserved(rec);
    const limited = runCap(mm1({ arrivals: { kind: 'poisson', rate: 2 }, stations: [station('A', { service: expo(1), queueLimit: 3 })], maxTime: 200 }));
    expect(limited.warnings[0]).toMatch(/drops requests whenever its queue is full/);
    expect(limited.stations[0].maxQueue).toBe(3);
    expectConserved(limited);
  });

  it('a run cut by max events stops early, says so, and still conserves requests', () => {
    const run = createCapacityRun(model, mm1({ maxTime: 100_000, maxEvents: 500 }), META);
    run.runToEnd();
    const rec = run.result();
    expect(rec.termination).toBe('event-limit');
    expect(run.progress()).toMatchObject({ processed: 500, total: 500 });
    expect(rec.metrics.find((m) => m.key === 'events')!.value).toBe(500);
    expect(rec.warnings.join(' ')).toMatch(/Stopped at the event limit \(500 events\)/);
    expect(rec.series.length).toBeLessThan(11);
    expectConserved(rec);
  });

  it('steps by events with progress; conservation holds mid-run; cancel ends with “cancelled”', () => {
    const run = createCapacityRun(model, mm1({ maxTime: 1000 }), META);
    expect(run.step(10)).toBe(10);
    const pr = run.progress();
    expect(pr.processed).toBe(10);
    expect(pr.total).toBe(1_000_000);
    expect(pr.time).toBeGreaterThan(0);
    const mid = run.result();
    expect(mid).toMatchObject({ status: 'running', termination: null, finishedAt: '' });
    expectConserved(mid);
    run.cancel();
    expect(run.done).toBe(true);
    expect(run.step(10)).toBe(0);
    expect(run.result()).toMatchObject({ status: 'cancelled', termination: 'cancelled', finishedAt: '2026-01-01T00:00:00.000Z' });
  });

  it('is deterministic, independent of model insertion order, and seed-dependent', () => {
    const p = mm1({ stations: [station('A', { service: expo(1) }), station('B', { servers: 2, service: { kind: 'triangular', min: 0.5, mode: 1, max: 2 }, discipline: 'shortest-first' })], maxTime: 2000 });
    const a = runCap(p);
    expect(runCap(p)).toEqual(a);
    expect(runCap(p, fixture(['C', 'B', 'A']))).toEqual(a);
    const b = runCap({ ...p, seed: 4 });
    expect(b.stations[0].meanWait).not.toBe(a.stations[0].meanWait);
  });
});

describe('suggestStations', () => {
  const elements: El[] = [
    ['P', 'business-process', 'Enrol'],
    ['S1', 'application-service', 'Zeta service'],
    ['S2', 'application-service', 'Alpha service'],
    ['C', 'application-component', 'Portal'],
    ['ACT', 'business-actor', 'Clerk'],
    ['N', 'node', 'Server'],
    J('J1'),
    ['X', 'application-component', 'X'],
    ['Y', 'application-component', 'Y'],
  ];
  const rels: Rel[] = [
    ['r1', 'serving', 'S1', 'P'],
    ['r2', 'serving', 'S2', 'P'],
    ['r3', 'realization', 'C', 'S2'],
    ['r4', 'assignment', 'ACT', 'C'],
    ['r5', 'serving', 'J1', 'C'],
    ['r6', 'serving', 'N', 'J1'],
    ['r7', 'serving', 'X', 'Y'],
    ['r8', 'serving', 'Y', 'X'],
    ['r9', 'serving', 'C', 'C'],
  ];
  const project = fixture(elements, rels);

  it('follows serving, then realization, then assignment providers; ties by name; crosses junctions', () => {
    // P ← S2 (Alpha before Zeta) ← C (realization) ← N (serving via J1 wins over the assignment by ACT).
    expect(suggestStations(project, 'P')).toEqual(['P', 'S2', 'C', 'N']);
    expect(suggestStations(fixture([...elements].reverse(), [...rels].reverse()), 'P')).toEqual(['P', 'S2', 'C', 'N']);
  });

  it('stops at max length, on a cycle, and for unknown or junction entries', () => {
    expect(suggestStations(project, 'P', 2)).toEqual(['P', 'S2']);
    expect(suggestStations(project, 'Y')).toEqual(['Y', 'X']);
    expect(suggestStations(project, 'ghost')).toEqual([]);
    expect(suggestStations(project, 'J1')).toEqual([]);
    expect(suggestStations(project, 'N')).toEqual(['N']);
  });

  it('defaultCapacityParams builds runnable stations from the first selected element', () => {
    const p = defaultCapacityParams(project, ['ghost', 'J1', 'P', 'C']);
    expect(p).toEqual({
      stations: ['P', 'S2', 'C', 'N'].map((elementId) => ({ elementId, servers: 1, service: { kind: 'exponential', mean: 1 }, discipline: 'fifo' })),
      arrivals: { kind: 'poisson', rate: 0.5 },
      warmup: 0,
      maxTime: 1000,
      maxEvents: 200_000,
      seed: 1,
      timeUnit: 'min',
      seriesPoints: 100,
    });
    expect(validateCapacityParams(project, p)).toEqual([]);
    const rec = runCap(p, project);
    expect(rec.status).toBe('completed');
    expect(rec.stations.map((s) => s.elementName)).toEqual(['Enrol', 'Alpha service', 'Portal', 'Server']);
    expectConserved(rec);
    const empty = defaultCapacityParams(project, []);
    expect(empty.stations).toEqual([]);
    expect(validateCapacityParams(project, empty)).toEqual(['Add at least one station (for example a process and the services, components and nodes that serve it).']);
  });
});

describe('capacity: validation and CSV', () => {
  it('lists fatal problems in plain language', () => {
    expect(validateCapacityParams(model, params())).toEqual([]);
    expect(
      validateCapacityParams(
        model,
        params({
          stations: [
            station('A', { servers: 0, service: fixed(-1), discipline: 'random' as StationSpec['discipline'], queueLimit: 1.5 }),
            station('B', { service: { kind: 'uniform', min: 3, max: 1 } }),
          ],
          arrivals: { kind: 'poisson', rate: 0 },
          warmup: 100,
          maxTime: 100,
          maxEvents: 0,
          seed: 0.5,
          seriesPoints: 1,
          timeUnit: '',
        }),
      ),
    ).toEqual([
      'Station 1 (“A”): servers must be a whole number from 1 to 10,000 (got 0).',
      'Station 1 (“A”) service time: must not be negative.',
      'Station 1 (“A”): discipline must be fifo, lifo or shortest-first (got random).',
      'Station 1 (“A”): queue limit must be a whole number ≥ 0 (got 1.5).',
      'Station 2 (“B”) service time: min must not exceed max.',
      'Arrival rate must be a number greater than 0 (got 0).',
      'Warm-up must be a number from 0 up to, but not including, max time (got 100).',
      'Max events must be a whole number from 1 to 10,000,000 (got 0).',
      'Random seed must be an integer (got 0.5).',
      'Series points must be a whole number from 2 to 10,000 (got 1).',
      'Give a time unit, e.g. min or h.',
    ]);
  });

  it('records a failed run instead of throwing; unknown station ids are simulated with a warning', () => {
    const run = createCapacityRun(model, params({ maxEvents: 0 }), META);
    expect(run.done).toBe(true);
    expect(run.step()).toBe(0);
    expect(run.result()).toMatchObject({ status: 'failed', termination: null, failure: 'Max events must be a whole number from 1 to 10,000,000 (got 0).', stations: [], series: [], metrics: [] });
    for (const bad of [null, {}, { stations: 'x' }]) {
      const r = createCapacityRun(model, bad as unknown as CapacityParams, META);
      r.runToEnd();
      expect(r.result().status).toBe('failed');
    }
    const ghost = runCap(params({ stations: [station('ghost')] }));
    expect(ghost.status).toBe('completed');
    expect(ghost.stations[0]).toMatchObject({ elementId: 'ghost', elementName: '' });
    expect(ghost.warnings).toEqual(['Station 1 “ghost” is not an element in this model; it is simulated under its id.']);
  });

  it('CSV: provenance comments, then one row per station', () => {
    const named = fixture([['A', 'application-component', 'Billing, "Core"'], 'B']);
    const rec = runCap(params({ stations: [station('A', { queueLimit: 2 }), station('B', { service: fixed(1), discipline: 'lifo' })] }), named);
    const csv = capacityRunToCsv(rec);
    expect(runToCsv(rec)).toBe(csv);
    const lines = csv.trimEnd().split('\n');
    for (const expected of [
      '# mode: capacity',
      '# engine: enterarch-capacity-engine/0.1.0',
      '# arrivals: every 2 min',
      '# warm-up: 0 min',
      '# conservation: arrived 50 = completed 50 + in system 0 + dropped 0 (holds)',
      '# termination: queue-empty',
      '# time unit: min',
    ]) {
      expect(lines).toContain(expected);
    }
    const header = lines.indexOf(
      'station,element_id,element_name,servers,discipline,queue_limit,service_time,arrived,completed,dropped,utilization,mean_queue,max_queue,mean_wait_min,p95_wait_min,throughput_per_min',
    );
    expect(header).toBeGreaterThan(0);
    expect(lines.slice(0, header).every((l) => l.startsWith('# '))).toBe(true);
    expect(lines.slice(header + 1)).toEqual([
      '1,A,"Billing, ""Core""",1,fifo,2,0.5,50,50,0,0.25,0,0,0,0,0.5',
      '2,B,B,1,lifo,,1,50,50,0,0.5,0,0,0,0,0.5',
    ]);
  });
});
