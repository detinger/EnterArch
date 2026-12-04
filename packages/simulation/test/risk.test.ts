import { describe, expect, it } from 'vitest';
import type { Project } from '@enterarch/archimate-core';
import {
  createRiskRun,
  defaultRiskParams,
  RISK_ENGINE_VERSION,
  riskRunToCsv,
  runToCsv,
  validateRiskParams,
  type Distribution,
  type RiskParams,
  type RiskRunRecord,
} from '@enterarch/simulation';
import { quantileSorted } from '../src/stats.ts';
import { fixture, J, META, type El, type Rel } from './fixtures.ts';

const fixed = (value: number): Distribution => ({ kind: 'fixed', value });

const params = (overrides: Partial<RiskParams> = {}): RiskParams => ({
  risks: [],
  dependence: { kind: 'independent' },
  samples: 20_000,
  seed: 7,
  unit: 'EUR',
  quantiles: [0.5, 0.9, 0.95, 0.99],
  thresholds: [],
  ...overrides,
});

const runRisk = (project: Project, p: RiskParams): RiskRunRecord => {
  const run = createRiskRun(project, p, META);
  run.runToEnd();
  return run.result();
};

/** A → B, C → J1 → B, B → D, D → E (serving; impact flows source → target). */
const ELEMENTS: El[] = ['A', 'B', 'C', 'D', 'E', J('J1')];
const RELS: Rel[] = [
  ['r1', 'serving', 'A', 'B'],
  ['r2', 'serving', 'C', 'J1'],
  ['r3', 'serving', 'J1', 'B'],
  ['r4', 'serving', 'B', 'D'],
  ['r5', 'serving', 'D', 'E'],
];
const model = fixture(ELEMENTS, RELS);

const BERNOULLI = [
  { elementId: 'A', probability: 0.1, impact: fixed(10) },
  { elementId: 'B', probability: 0.3, impact: fixed(4) },
  { elementId: 'C', probability: 0.05, impact: fixed(100) },
];

describe('Monte Carlo risk: analytic baselines', () => {
  it('independent Bernoulli × fixed impacts: mean = Σ p·c and P(any) = 1 − Π(1 − p) within 4 standard errors', () => {
    const n = 50_000;
    const rec = runRisk(model, params({ risks: BERNOULLI, samples: n }));
    const mean = 0.1 * 10 + 0.3 * 4 + 0.05 * 100; // 7.2
    const pAny = 1 - 0.9 * 0.7 * 0.95; // 0.4015
    expect(Math.abs(rec.summary.mean - mean)).toBeLessThan(4 * rec.summary.stdError);
    expect(Math.abs(rec.summary.pAnyLoss - pAny)).toBeLessThan(4 * Math.sqrt((pAny * (1 - pAny)) / n));
    // Analytic sd = √Σ c²p(1 − p) = √487.36 ≈ 22.08; the sample sd is within 3%.
    expect(Math.abs(rec.summary.sd / Math.sqrt(487.36) - 1)).toBeLessThan(0.03);
    expect(rec.summary.stdError).toBeCloseTo(rec.summary.sd / Math.sqrt(n), 12);
    expect(rec.summary.ci95[0]).toBeCloseTo(rec.summary.mean - 1.96 * rec.summary.stdError, 12);
    // Per-element attribution adds up exactly to the total mean.
    const byId = Object.fromEntries(rec.perElement.map((e) => [e.elementId, e]));
    expect(byId.A.meanLoss).toBeCloseTo(10 * byId.A.occurrenceRate, 12);
    expect(byId.A.meanLoss + byId.B.meanLoss + byId.C.meanLoss).toBeCloseTo(rec.summary.mean, 9);
    expect(rec.perElement.reduce((s, e) => s + e.share, 0)).toBeCloseTo(1, 12);
    expect(rec.perElement.map((e) => e.elementId)).toEqual(['C', 'B', 'A']); // by mean loss, descending
    expect(rec).toMatchObject({
      id: 'run-test', mode: 'monte-carlo-risk', status: 'completed', termination: 'sample-budget', samples: n,
      engineVersion: RISK_ENGINE_VERSION, clock: 'monte-carlo', timeUnit: 'EUR', seed: 7, modelHash: 'hash-test',
      projectId: 'prj-fixture', modelRevision: 0, startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:00:00.000Z',
      warnings: [],
    });
    expect(rec.conventions!.some((c) => c.includes('Hyndman–Fan type 7'))).toBe(true);
    expect(rec.conventions!.some((c) => c.includes('mean ± 1.96 × standard error'))).toBe(true);
    expect(rec.conventions!.some((c) => c.startsWith('Dependence: independent'))).toBe(true);
    expect(rec.conventions!.some((c) => c.startsWith('Random numbers: separate mulberry32 streams'))).toBe(true);
    const m = Object.fromEntries(rec.metrics.map((x) => [x.key, x.unit]));
    expect(m).toMatchObject({ samples: 'samples', 'mean-loss': 'EUR', q95: 'EUR', 'p-any-loss': 'probability' });
  });

  it.each<[string, Distribution, number]>([
    ['uniform(2, 6)', { kind: 'uniform', min: 2, max: 6 }, 4],
    ['triangular(1, 2, 6)', { kind: 'triangular', min: 1, mode: 2, max: 6 }, 3],
    ['exponential(mean 2)', { kind: 'exponential', mean: 2 }, 2],
    ['lognormal(0, 0.5)', { kind: 'lognormal', mu: 0, sigma: 0.5 }, Math.exp(0.125)],
  ])('sample mean of a certain %s impact matches the analytic mean within 4 standard errors', (_label, impact, expected) => {
    const rec = runRisk(model, params({ risks: [{ elementId: 'A', probability: 1, impact }], samples: 10_000 }));
    expect(Math.abs(rec.summary.mean - expected)).toBeLessThan(4 * rec.summary.stdError);
    expect(rec.summary.pAnyLoss).toBe(1);
  });

  it('a certain risk with a fixed impact gives exact quantiles, zero spread and a single histogram bin', () => {
    const rec = runRisk(model, params({ risks: [{ elementId: 'B', probability: 1, impact: fixed(7) }], samples: 500 }));
    expect(rec.quantiles).toEqual([{ p: 0.5, value: 7 }, { p: 0.9, value: 7 }, { p: 0.95, value: 7 }, { p: 0.99, value: 7 }]);
    expect(rec.summary).toEqual({ mean: 7, sd: 0, stdError: 0, ci95: [7, 7], min: 7, max: 7, pAnyLoss: 1 });
    expect(rec.histogram).toEqual([{ x0: 7, x1: 7, count: 500 }]);
    // Automatic thresholds: 21 evenly spaced points from 0 to the maximum; strict exceedance.
    expect(rec.exceedance).toHaveLength(21);
    expect(rec.exceedance[0]).toEqual({ threshold: 0, probability: 1 });
    expect(rec.exceedance[19].probability).toBe(1);
    expect(rec.exceedance[20]).toEqual({ threshold: 7, probability: 0 });
    expect(rec.perElement).toEqual([{ elementId: 'B', elementName: 'B', occurrenceRate: 1, meanLoss: 7, share: 1 }]);
    expect(rec.warnings).toEqual([]);
  });

  it('given thresholds are sorted, de-duplicated and use strict exceedance', () => {
    const rec = runRisk(model, params({ risks: [{ elementId: 'A', probability: 1, impact: fixed(5) }], samples: 10, thresholds: [20, 5, 0, 5] }));
    expect(rec.exceedance).toEqual([
      { threshold: 0, probability: 1 },
      { threshold: 5, probability: 0 },
      { threshold: 20, probability: 0 },
    ]);
  });
});

describe('Monte Carlo risk: propagation', () => {
  const affectedImpact: Record<string, Distribution> = { B: fixed(5), D: fixed(1), E: fixed(100), ghost: fixed(3), J1: fixed(2) };

  it('adds each affected loss once per sample even when several risks reach the element', () => {
    const risks = [
      { elementId: 'A', probability: 1, impact: fixed(10) },
      { elementId: 'C', probability: 1, impact: fixed(10) },
    ];
    const depth2 = runRisk(model, params({ risks, samples: 100, dependence: { kind: 'propagate', policyId: 'enterarch-impact-v1', maxDepth: 2, affectedImpact } }));
    // A and C both reach B (C via the junction) and D; E is three steps away.
    expect(depth2.summary).toMatchObject({ mean: 26, sd: 0, min: 26, max: 26 });
    expect(depth2.perElement.map((e) => [e.elementId, e.occurrenceRate, e.meanLoss])).toEqual([
      ['A', 1, 10],
      ['C', 1, 10],
      ['B', 1, 5],
      ['D', 1, 1],
    ]);
    expect(depth2.perElement[2].share).toBeCloseTo(5 / 26, 12);
    expect(depth2.warnings).toEqual([
      'Affected losses for ids not found in this model were ignored: ghost.',
      'Affected losses for junctions were ignored (junctions only pass impact through): J1.',
      'Propagation stopped at depth 2 from “A”, “C”; elements further downstream are not affected.',
      'Affected losses for elements no risk reaches within depth 2 contribute nothing: “E”.',
    ]);
    expect(depth2.conventions!.some((c) => c.startsWith('Dependence: propagate') && c.includes('even when several occurring risks reach it'))).toBe(true);

    const depth3 = runRisk(model, params({ risks, samples: 100, dependence: { kind: 'propagate', policyId: 'enterarch-impact-v1', maxDepth: 3, affectedImpact } }));
    expect(depth3.summary.mean).toBe(126);
  });

  it('keeps occurrences independent: total = 10·[A] + 10·[C] + 6·[A or C], with the same occurrences as the independent run', () => {
    const risks = [
      { elementId: 'A', probability: 0.3, impact: fixed(10) },
      { elementId: 'C', probability: 0.4, impact: fixed(10) },
    ];
    const prop = runRisk(model, params({ risks, dependence: { kind: 'propagate', policyId: 'enterarch-impact-v1', maxDepth: 2, affectedImpact: { B: fixed(5), D: fixed(1) } } }));
    const indep = runRisk(model, params({ risks }));
    const rate = (r: RiskRunRecord, id: string) => r.perElement.find((e) => e.elementId === id)!.occurrenceRate;
    expect(prop.summary.mean).toBeCloseTo(10 * rate(prop, 'A') + 10 * rate(prop, 'C') + 6 * prop.summary.pAnyLoss, 9);
    expect(rate(prop, 'B')).toBe(prop.summary.pAnyLoss);
    // Separate streams: changing the dependence does not change which risks occur.
    expect([rate(prop, 'A'), rate(prop, 'C'), prop.summary.pAnyLoss]).toEqual([rate(indep, 'A'), rate(indep, 'C'), indep.summary.pAnyLoss]);
    expect(Math.abs(prop.summary.pAnyLoss - (1 - 0.7 * 0.6))).toBeLessThan(4 * Math.sqrt((0.58 * 0.42) / 20_000));
  });
});

describe('Monte Carlo risk: convergence and quantiles', () => {
  it('the convergence interval narrows and contains the analytic mean at the end', () => {
    const rec = runRisk(model, params({ risks: BERNOULLI, samples: 50_000 }));
    const conv = rec.convergence;
    expect(conv[0].n).toBe(10);
    expect(conv.at(-1)!.n).toBe(50_000);
    expect(conv.length).toBeGreaterThanOrEqual(15);
    expect(conv.length).toBeLessThanOrEqual(21);
    for (let i = 1; i < conv.length; i++) expect(conv[i].n).toBeGreaterThan(conv[i - 1].n);
    const width = (c: (typeof conv)[number]) => c.high - c.low;
    const fromHundred = conv.filter((c) => c.n >= 100);
    expect(width(conv.at(-1)!)).toBeLessThan(width(fromHundred[0]) / 10);
    expect(conv.at(-1)!.mean).toBeCloseTo(rec.summary.mean, 9);
    expect(conv.at(-1)!.low).toBeLessThan(7.2);
    expect(conv.at(-1)!.high).toBeGreaterThan(7.2);
  });

  it('quantiles use linear interpolation between order statistics (type 7)', () => {
    expect([0, 0.25, 0.5, 0.9, 1].map((p) => quantileSorted([1, 2, 3, 4], p))).toEqual([1, 1.75, 2.5, expect.closeTo(3.7, 12), 4]);
    expect(quantileSorted([5], 0.37)).toBe(5);
    expect(quantileSorted([], 0.5)).toBe(0);
    // In the engine: a single risk p = 0.5 with loss 10 gives k tens and n − k zeros.
    const n = 101;
    const rec = runRisk(model, params({ risks: [{ elementId: 'A', probability: 0.5, impact: fixed(10) }], samples: n, quantiles: [0.99, 0.5, 0.25, 0.5] }));
    const k = Math.round(rec.summary.pAnyLoss * n);
    const sorted = [...Array(n - k).fill(0), ...Array(k).fill(10)];
    expect(rec.quantiles).toEqual([0.25, 0.5, 0.99].map((p) => ({ p, value: quantileSorted(sorted, p) })));
  });

  it('warns when the 95% interval is wide relative to the mean, and when nothing occurred', () => {
    const wide = runRisk(model, params({ risks: [{ elementId: 'A', probability: 0.1, impact: fixed(1) }], samples: 50 }));
    expect(wide.warnings.join(' ')).toMatch(/wider than 5% of the mean .* after 50 samples/);
    const none = runRisk(model, params({ risks: [{ elementId: 'A', probability: 0, impact: fixed(1) }], samples: 50 }));
    expect(none.warnings).toEqual(['No risk occurred in any of the 50 samples, so every statistic is 0.']);
  });
});

describe('Monte Carlo risk: determinism, stepping and cancellation', () => {
  const propagate = (): RiskParams =>
    params({
      risks: [
        { elementId: 'A', probability: 0.2, impact: { kind: 'triangular', min: 1, mode: 2, max: 5 } },
        { elementId: 'C', probability: 0.3, impact: { kind: 'normal', mean: 3, sd: 1, nonNegative: true } },
        { elementId: 'D', probability: 0.1, impact: { kind: 'lognormal', mu: 1, sigma: 0.4 } },
      ],
      dependence: { kind: 'propagate', policyId: 'enterarch-impact-v1', maxDepth: 3, affectedImpact: { B: { kind: 'uniform', min: 1, max: 2 }, E: { kind: 'exponential', mean: 4 } } },
      samples: 5000,
    });

  it('the same project, parameters and seed give an identical record', () => {
    expect(runRisk(model, propagate())).toEqual(runRisk(model, propagate()));
  });

  it('is independent of model insertion order, risk list order and object-key order', () => {
    const shuffled = fixture([...ELEMENTS].reverse(), [...RELS].reverse());
    const p = propagate();
    const q: RiskParams = {
      ...p,
      risks: [...p.risks].reverse(),
      dependence: { kind: 'propagate', policyId: 'enterarch-impact-v1', maxDepth: 3, affectedImpact: { E: { kind: 'exponential', mean: 4 }, B: { kind: 'uniform', min: 1, max: 2 } } },
    };
    const { params: _a, ...a } = runRisk(model, p);
    const { params: _b, ...b } = runRisk(shuffled, q);
    expect(b).toEqual(a);
  });

  it('a different seed gives different draws', () => {
    const a = runRisk(model, propagate());
    const b = runRisk(model, { ...propagate(), seed: 8 });
    expect(b.summary.mean).not.toBe(a.summary.mean);
    expect(b.seed).toBe(8);
  });

  it('steps by samples, reports progress, and computes statistics over the samples drawn so far', () => {
    const run = createRiskRun(model, propagate(), META);
    expect(run.step(100)).toBe(100);
    expect(run.progress()).toEqual({ processed: 100, total: 5000 });
    const partial = run.result();
    expect(partial).toMatchObject({ status: 'running', termination: null, finishedAt: '', samples: 100 });
    // Draws do not depend on the budget: the first 100 samples equal a 100-sample run.
    const short = runRisk(model, { ...propagate(), samples: 100 });
    expect(partial.summary).toEqual(short.summary);
    expect(partial.quantiles).toEqual(short.quantiles);
    expect(run.step(10_000)).toBe(4900);
    expect(run.done).toBe(true);
    expect(run.step()).toBe(0);
    expect(run.result()).toMatchObject({ status: 'completed', termination: 'sample-budget', samples: 5000 });
  });

  it('cancel stops the run with termination “cancelled”', () => {
    const run = createRiskRun(model, propagate(), META);
    run.step(10);
    run.cancel();
    expect(run.done).toBe(true);
    expect(run.step(10)).toBe(0);
    expect(run.result()).toMatchObject({ status: 'cancelled', termination: 'cancelled', samples: 10, finishedAt: '2026-01-01T00:00:00.000Z' });
  });
});

describe('Monte Carlo risk: validation, defaults and CSV', () => {
  it('accepts valid parameters', () => {
    expect(validateRiskParams(model, params({ risks: BERNOULLI }))).toEqual([]);
  });

  it('lists fatal problems in plain language', () => {
    expect(
      validateRiskParams(
        model,
        params({
          risks: [],
          dependence: { kind: 'propagate', policyId: 'nope', maxDepth: 0, affectedImpact: { B: { kind: 'exponential', mean: 0 } } },
          samples: 2_000_000,
          seed: 1.5,
          unit: ' ',
          quantiles: [0.5, 1.5],
          thresholds: [Number.NaN],
        }),
      ),
    ).toEqual([
      'Add at least one risk (an element with a probability and an impact distribution).',
      'Unknown traversal policy “nope”.',
      'Propagation depth must be a whole number ≥ 1 (got 0).',
      'Affected loss for “B”: mean must be greater than 0.',
      'Samples must be a whole number from 1 to 1,000,000 (got 2000000).',
      'Random seed must be an integer (got 1.5).',
      'Give a loss unit, e.g. EUR or h.',
      'Quantile levels must lie between 0 and 1 (got 1.5).',
      'Thresholds must be finite numbers.',
    ]);
    expect(
      validateRiskParams(
        model,
        params({
          risks: [
            { elementId: 'A', probability: Number.NaN, impact: { kind: 'triangular', min: 5, mode: 1, max: 2 } },
            { elementId: 'ghost', probability: 0.5, impact: { kind: 'weird' } as unknown as Distribution },
          ],
        }),
      ),
    ).toEqual([
      'Risk 1 on “A”: probability must be a number between 0 and 1.',
      'Risk 1 on “A” impact: requires min ≤ mode ≤ max.',
      'Risk 2 on “ghost” impact: unknown distribution kind “weird”.',
    ]);
    expect(validateRiskParams(model, params({ risks: [{ elementId: 'ghost', probability: 0.5, impact: fixed(1) }] }))).toEqual([
      'None of the risks refers to an element of this model (junctions do not count).',
    ]);
  });

  it('ignores unknown and junction risks and clamps probabilities, with warnings', () => {
    const rec = runRisk(
      model,
      params({
        samples: 200,
        risks: [
          { elementId: 'A', probability: 1.5, impact: fixed(1) },
          { elementId: 'ghost', probability: 0.5, impact: fixed(1) },
          { elementId: 'J1', probability: 0.5, impact: fixed(1) },
          { elementId: 'B', probability: -0.2, impact: { kind: 'normal', mean: 0, sd: 1 } },
        ],
      }),
    );
    expect(rec.status).toBe('completed');
    expect(rec.warnings).toEqual([
      'Risk 2 ignored: “ghost” is not an element in this model.',
      'Risk 3 ignored: “J1” is a junction; junctions carry no risk.',
      'Risk 1 on “A” has probability 1.5 outside [0, 1]; it was clamped to 1.',
      'Risk 4 on “B” has probability -0.2 outside [0, 1]; it was clamped to 0.',
      'Risk 4 on “B”: impact normal(0, sd 1) can be negative; negative draws reduce the total loss.',
    ]);
    expect(rec.summary).toMatchObject({ mean: 1, sd: 0, pAnyLoss: 1 });
  });

  it('records a failed run instead of throwing for invalid parameters', () => {
    const run = createRiskRun(model, params({ risks: BERNOULLI, samples: 0 }), META);
    expect(run.done).toBe(true);
    expect(run.step(10)).toBe(0);
    expect(run.progress()).toEqual({ processed: 0, total: 0 });
    const rec = run.result();
    expect(rec).toMatchObject({ status: 'failed', termination: null, samples: 0, metrics: [], quantiles: [], perElement: [] });
    expect(rec.failure).toBe('Samples must be a whole number from 1 to 1,000,000 (got 0).');
    for (const bad of [null, {}, { risks: 'x' }]) {
      const r = createRiskRun(model, bad as unknown as RiskParams, META);
      r.runToEnd();
      expect(r.result().status).toBe('failed');
    }
  });

  it('defaults: one risk per selected element, runnable when the selection has elements', () => {
    const p = defaultRiskParams(model, ['J1', 'B', 'ghost', 'A', 'B']);
    expect(p).toEqual({
      risks: [
        { elementId: 'B', probability: 0.1, impact: { kind: 'triangular', min: 1, mode: 2, max: 5 } },
        { elementId: 'A', probability: 0.1, impact: { kind: 'triangular', min: 1, mode: 2, max: 5 } },
      ],
      dependence: { kind: 'independent' },
      samples: 10_000,
      seed: 1,
      unit: 'EUR',
      quantiles: [0.5, 0.9, 0.95, 0.99],
      thresholds: [],
    });
    expect(validateRiskParams(model, p)).toEqual([]);
    expect(runRisk(model, p).status).toBe('completed');
    const empty = defaultRiskParams(model, []);
    expect(empty.risks).toEqual([]);
    expect(validateRiskParams(model, empty)).toContain('Add at least one risk (an element with a probability and an impact distribution).');
  });

  it('CSV: provenance comments, then one statistic per row with units', () => {
    const named = fixture([['A', 'application-component', 'Billing, "Core"']]);
    const rec = runRisk(named, params({ risks: [{ elementId: 'A', probability: 1, impact: fixed(5) }], samples: 200 }));
    const csv = riskRunToCsv(rec);
    expect(runToCsv(rec)).toBe(csv);
    const lines = csv.trimEnd().split('\n');
    for (const expected of [
      '# mode: monte-carlo-risk',
      '# engine: enterarch-risk-engine/0.1.0',
      '# loss unit: EUR',
      '# samples: 200 of 200',
      '# dependence: independent',
      '# seed: 7',
      '# termination: sample-budget',
      '# metric mean-loss: 5 EUR',
    ]) {
      expect(lines).toContain(expected);
    }
    expect(lines.some((l) => l.startsWith('# time unit:'))).toBe(false);
    expect(lines.some((l) => l.startsWith('# convention: Quantiles use linear interpolation'))).toBe(true);
    const header = lines.indexOf('section,statistic,element_id,element_name,x,x_to,value,unit');
    expect(header).toBeGreaterThan(0);
    expect(lines.slice(0, header).every((l) => l.startsWith('# '))).toBe(true);
    const rows = lines.slice(header + 1);
    expect(rows.slice(0, 2)).toEqual(['summary,mean,,,,,5,EUR', 'summary,sd,,,,,0,EUR']);
    expect(rows).toContain('summary,p_any_loss,,,,,1,probability');
    expect(rows).toContain('quantile,quantile,,,0.95,,5,EUR');
    expect(rows).toContain('histogram,count,,,5,5,200,samples');
    expect(rows).toContain('per_element,occurrence_rate,A,"Billing, ""Core""",,,1,probability');
    expect(rows).toContain('convergence,running_mean,,,200,,5,EUR');
  });
});
