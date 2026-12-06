import { JUNCTION_TYPE, type Project } from '@hexarch/archimate-core';
import { compareElementNames, compareIds, getPolicy, reach } from '@hexarch/analysis';
import { csvField, provenanceLines } from './csv.ts';
import { describeDistribution, sample } from './distributions.ts';
import { mulberry32 } from './random.ts';
import {
  canBeNegative,
  checkDistribution,
  meanAndSd,
  percentLabel,
  quantileSorted,
  sortedCopy,
  sortedUnique,
  streamSeed,
  upperBound,
  Z95,
} from './stats.ts';
import type { Distribution, RiskParams, RiskRunRecord, RunMeta, RunMetric, SimulationRun, Termination } from './types.ts';

/**
 * Monte Carlo risk mode (PLAN.md 2.6): seeded sampling of loss events, quantiles, exceedance
 * and convergence. Every convention the engine applies is returned in `conventions` as a
 * plain sentence; the important ones:
 * - Risks are processed in canonical order (element id, then position in the list), so the
 *   result does not depend on object-key or model insertion order.
 * - Three mulberry32 streams derived from the seed (stats.ts `streamSeed`): stream 1 draws
 *   occurrences (exactly one uniform per risk per sample), stream 2 draws the impacts of
 *   occurring risks, stream 3 the losses of affected elements (propagation only). Changing an
 *   impact distribution therefore never changes which risks occur.
 * - Per-sample totals are kept in a Float64Array (bounded by MAX_SAMPLES); statistics are
 *   recomputed from them on result(), over the samples drawn so far.
 */
/** Keeps the former product name, like ENGINE_VERSION in types.ts. */
export const RISK_ENGINE_VERSION = 'enterarch-risk-engine/0.1.0';

const MAX_SAMPLES = 1_000_000;
const DEFAULT_STEP = 1000;
const HISTOGRAM_BINS = 20;
const AUTO_THRESHOLD_POINTS = 21;
const CONVERGENCE_POINTS = 20;
const CONVERGENCE_START = 10;
const UNIT_UNIFORM: Distribution = { kind: 'uniform', min: 0, max: 1 };
const STREAM_OCCURRENCE = 1;
const STREAM_IMPACT = 2;
const STREAM_AFFECTED = 3;

const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const elementOf = (project: Project, id: unknown) =>
  typeof id === 'string' && Object.hasOwn(project.elements, id) ? project.elements[id] : undefined;
const nameOf = (project: Project, id: string) => `“${elementOf(project, id)?.name || id}”`;
const fmt = (x: number) => String(Number(x.toPrecision(4)));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Fatal problems that prevent a run (empty when the parameters are usable). */
export function validateRiskParams(project: Project, params: RiskParams): string[] {
  try {
    return riskProblems(project, params);
  } catch (e) {
    return [`Risk parameters could not be read (${message(e)}).`];
  }
}

function riskProblems(project: Project, params: RiskParams): string[] {
  if (!isRecord(params)) return ['Risk parameters are missing.'];
  const fatal: string[] = [];
  const risks: unknown = params.risks;
  if (!Array.isArray(risks)) fatal.push('Risks must be a list.');
  else if (risks.length === 0) fatal.push('Add at least one risk (an element with a probability and an impact distribution).');
  else {
    let usable = 0;
    let malformed = false;
    risks.forEach((r: unknown, i) => {
      if (!isRecord(r)) {
        fatal.push(`Risk ${i + 1} is not a valid entry.`);
        malformed = true;
        return;
      }
      const label = typeof r.elementId === 'string' && r.elementId ? `Risk ${i + 1} on ${nameOf(project, r.elementId)}` : `Risk ${i + 1}`;
      if (typeof r.elementId !== 'string' || r.elementId === '') {
        fatal.push(`${label}: element id is missing.`);
        malformed = true;
      }
      if (typeof r.probability !== 'number' || !Number.isFinite(r.probability)) {
        fatal.push(`${label}: probability must be a number between 0 and 1.`);
      }
      fatal.push(...checkDistribution(r.impact, `${label} impact`));
      const el = elementOf(project, r.elementId);
      if (el && el.type !== JUNCTION_TYPE) usable++;
    });
    if (usable === 0 && !malformed) fatal.push('None of the risks refers to an element of this model (junctions do not count).');
  }

  const dep: unknown = params.dependence;
  if (!isRecord(dep) || (dep.kind !== 'independent' && dep.kind !== 'propagate')) {
    fatal.push('Dependence must be “independent” or “propagate”.');
  } else if (dep.kind === 'propagate') {
    if (typeof dep.policyId !== 'string' || !getPolicy(dep.policyId)) fatal.push(`Unknown traversal policy “${String(dep.policyId)}”.`);
    if (typeof dep.maxDepth !== 'number' || !Number.isInteger(dep.maxDepth) || dep.maxDepth < 1) {
      fatal.push(`Propagation depth must be a whole number ≥ 1 (got ${String(dep.maxDepth)}).`);
    }
    if (!isRecord(dep.affectedImpact)) fatal.push('Affected losses must map element ids to distributions.');
    else {
      const affected = dep.affectedImpact;
      for (const id of Object.keys(affected).sort(compareIds)) {
        fatal.push(...checkDistribution(affected[id], `Affected loss for ${nameOf(project, id)}`));
      }
    }
  }

  const samples: unknown = params.samples;
  if (typeof samples !== 'number' || !Number.isInteger(samples) || samples < 1 || samples > MAX_SAMPLES) {
    fatal.push(`Samples must be a whole number from 1 to 1,000,000 (got ${String(samples)}).`);
  }
  if (typeof params.seed !== 'number' || !Number.isInteger(params.seed)) fatal.push(`Random seed must be an integer (got ${String(params.seed)}).`);
  if (typeof params.unit !== 'string' || params.unit.trim() === '') fatal.push('Give a loss unit, e.g. EUR or h.');

  const quantiles: unknown = params.quantiles;
  if (!Array.isArray(quantiles)) fatal.push('Quantile levels must be a list of probabilities.');
  else {
    const bad = quantiles.filter((q) => typeof q !== 'number' || !Number.isFinite(q) || q < 0 || q > 1);
    if (bad.length > 0) fatal.push(`Quantile levels must lie between 0 and 1 (got ${bad.map(String).join(', ')}).`);
  }
  const thresholds: unknown = params.thresholds;
  if (!Array.isArray(thresholds)) fatal.push('Thresholds must be a list of numbers.');
  else if (thresholds.some((t) => typeof t !== 'number' || !Number.isFinite(t))) fatal.push('Thresholds must be finite numbers.');
  return fatal;
}

/** Sensible starting parameters for the project, using the current selection where relevant. */
export function defaultRiskParams(project: Project, selection: string[]): RiskParams {
  const ids: string[] = [];
  for (const id of selection) {
    const el = elementOf(project, id);
    if (el && el.type !== JUNCTION_TYPE && !ids.includes(id)) ids.push(id);
  }
  return {
    risks: ids.map((elementId) => ({ elementId, probability: 0.1, impact: { kind: 'triangular', min: 1, mode: 2, max: 5 } })),
    dependence: { kind: 'independent' },
    samples: 10_000,
    seed: 1,
    unit: 'EUR',
    quantiles: [0.5, 0.9, 0.95, 0.99],
    thresholds: [],
  };
}

/* ───────────────────────────── engine ───────────────────────────── */

interface PreparedRisk {
  elementId: string;
  probability: number;
  impact: Distribution;
  /** Index into `elements`. */
  el: number;
  /** Indices into `candidates` this risk affects when it occurs (propagation only). */
  affects: number[];
}

interface RiskModel {
  risks: PreparedRisk[];
  /** Element ids that can carry loss (risk elements and reachable affected elements), sorted by id. */
  elements: string[];
  /** Names captured from the snapshot at run time. */
  names: string[];
  /** Affected elements with a loss distribution that some risk reaches, sorted by id. */
  candidates: { el: number; dist: Distribution }[];
}

function buildModel(project: Project, p: RiskParams, warnings: string[]): RiskModel {
  const valid: { risk: RiskParams['risks'][number]; index: number }[] = [];
  p.risks.forEach((risk, index) => {
    const el = elementOf(project, risk.elementId);
    if (!el) warnings.push(`Risk ${index + 1} ignored: “${risk.elementId}” is not an element in this model.`);
    else if (el.type === JUNCTION_TYPE) warnings.push(`Risk ${index + 1} ignored: “${risk.elementId}” is a junction; junctions carry no risk.`);
    else valid.push({ risk, index });
  });
  for (const { risk, index } of valid) {
    const label = `Risk ${index + 1} on ${nameOf(project, risk.elementId)}`;
    if (risk.probability < 0 || risk.probability > 1) {
      warnings.push(`${label} has probability ${risk.probability} outside [0, 1]; it was clamped to ${risk.probability < 0 ? 0 : 1}.`);
    }
    if (canBeNegative(risk.impact)) {
      warnings.push(`${label}: impact ${describeDistribution(risk.impact)} can be negative; negative draws reduce the total loss.`);
    }
  }
  valid.sort((a, b) => compareIds(a.risk.elementId, b.risk.elementId) || a.index - b.index);

  // Propagation: reach sets once per distinct risk element, deterministic (reach sorts by depth, id).
  const reachOf = new Map<string, string[]>();
  const affectedDist = new Map<string, Distribution>();
  const dep = p.dependence;
  if (dep.kind === 'propagate') {
    const policy = getPolicy(dep.policyId)!;
    const unknown: string[] = [];
    const junctions: string[] = [];
    for (const id of Object.keys(dep.affectedImpact).sort(compareIds)) {
      const el = elementOf(project, id);
      if (!el) unknown.push(id);
      else if (el.type === JUNCTION_TYPE) junctions.push(id);
      else affectedDist.set(id, dep.affectedImpact[id]);
    }
    if (unknown.length > 0) warnings.push(`Affected losses for ids not found in this model were ignored: ${unknown.join(', ')}.`);
    if (junctions.length > 0) warnings.push(`Affected losses for junctions were ignored (junctions only pass impact through): ${junctions.join(', ')}.`);
    for (const [id, d] of affectedDist) {
      if (canBeNegative(d)) warnings.push(`Affected loss for ${nameOf(project, id)} (${describeDistribution(d)}) can be negative; negative draws reduce the total loss.`);
    }
    const cut: string[] = [];
    let skipped: string[] = [];
    const riskElements = [...new Set(valid.map((v) => v.risk.elementId))];
    for (const id of riskElements) {
      const r = reach(project, { seeds: [id], policy, direction: 'downstream', maxDepth: dep.maxDepth });
      reachOf.set(
        id,
        r.reached.map((x) => x.elementId).filter((x) => affectedDist.has(x)),
      );
      if (r.cutoff) cut.push(id);
      skipped = r.skippedRelationships;
    }
    if (cut.length > 0) {
      warnings.push(
        `Propagation stopped at depth ${dep.maxDepth} from ${cut.map((id) => nameOf(project, id)).join(', ')}; elements further downstream are not affected.`,
      );
    }
    if (skipped.length > 0) {
      warnings.push(`${skipped.length} relationship(s) attached to other relationships (or to missing concepts) were skipped by traversal: ${skipped.join(', ')}.`);
    }
    const reached = new Set([...reachOf.values()].flat());
    const unreached = [...affectedDist.keys()].filter((id) => !reached.has(id));
    if (affectedDist.size === 0) warnings.push('Propagation is on, but no affected losses are given; it adds nothing to the total.');
    else if (unreached.length > 0) {
      warnings.push(
        `Affected losses for elements no risk reaches within depth ${dep.maxDepth} contribute nothing: ${unreached.map((id) => nameOf(project, id)).join(', ')}.`,
      );
    }
  }

  const candidateIds = [...new Set([...reachOf.values()].flat())].sort(compareIds);
  const elements = [...new Set([...valid.map((v) => v.risk.elementId), ...candidateIds])].sort(compareIds);
  const elIndex = new Map(elements.map((id, i) => [id, i]));
  const candIndex = new Map(candidateIds.map((id, i) => [id, i]));
  return {
    risks: valid.map(({ risk }) => ({
      elementId: risk.elementId,
      probability: Math.min(1, Math.max(0, risk.probability)),
      impact: risk.impact,
      el: elIndex.get(risk.elementId)!,
      affects: (reachOf.get(risk.elementId) ?? []).map((id) => candIndex.get(id)!),
    })),
    elements,
    names: elements.map((id) => project.elements[id].name),
    candidates: candidateIds.map((id) => ({ el: elIndex.get(id)!, dist: affectedDist.get(id)! })),
  };
}

function conventionsFor(p: RiskParams, model: RiskModel): string[] {
  const out: string[] = [];
  const dep = p.dependence;
  out.push(
    `Each sample draws every risk once: a risk occurs when a uniform draw u in [0, 1) is below its probability, and then adds one draw from its impact distribution to the sample's total loss (in ${p.unit}).`,
  );
  if (dep.kind === 'independent') {
    out.push('Dependence: independent. Risks occur independently of each other, and only their own impacts count.');
  } else {
    const policy = getPolicy(dep.policyId)!;
    out.push(
      `Dependence: propagate. Occurrences stay independent, but an occurring risk also affects every element reached downstream from its element under “${policy.name}” within ${dep.maxDepth} step(s) (junctions are crossed and not counted). ` +
        'Each affected element that has an affected-loss distribution adds one draw of it per sample, even when several occurring risks reach it. A risk never adds affected loss to its own element.',
    );
  }
  const streams =
    `Random numbers: separate mulberry32 streams derived from seed ${p.seed}. Stream 1 gives the occurrence draws (one per risk per sample), stream 2 the impact draws of the risks that occur` +
    (dep.kind === 'propagate' ? ', stream 3 the affected-element losses (one per affected element, in element-id order)' : '') +
    '. Within a sample, risks are taken in element-id order, then in list order, so model insertion order does not matter; uniform, triangular and exponential draws use one random number, normal and lognormal two.';
  out.push(streams);
  out.push(
    'Summary: mean and sample standard deviation (n − 1) of the total loss per sample; standard error = sd / √n; the 95% interval of the mean uses the normal approximation mean ± 1.96 × standard error.',
  );
  out.push(
    'Quantiles use linear interpolation between order statistics (Hyndman–Fan type 7, the default in R and NumPy): with the n sample totals sorted, the p-quantile lies at position (n − 1) × p, counted from 0.',
  );
  out.push(
    p.thresholds.length > 0
      ? 'Exceedance is P(total loss > threshold), strictly greater, estimated as the share of samples above each given threshold.'
      : `Exceedance is P(total loss > threshold), strictly greater, estimated as the share of samples above each threshold; with no thresholds given, ${AUTO_THRESHOLD_POINTS} evenly spaced thresholds run from 0 (or the minimum, if negative) to the maximum sampled total.`,
  );
  out.push(
    `Convergence: running mean ± 1.96 × running standard error at about ${CONVERGENCE_POINTS} sample counts spaced geometrically from ${CONVERGENCE_START} to the sample budget, plus the number drawn so far.`,
  );
  out.push(
    `Histogram: ${HISTOGRAM_BINS} equal-width bins from the minimum to the maximum sampled total; each bin includes its lower edge, and the last bin also its upper edge.`,
  );
  out.push('P(any loss) is the share of samples in which at least one risk occurred (a loss event, even if its sampled loss is 0).');
  out.push(
    'Per element: occurrence rate is the share of samples in which the element incurred a loss event (its own risk' +
      (dep.kind === 'propagate' ? ', or being affected by an occurring risk' : '') +
      '); mean loss averages the loss attributed to it over all samples (0 where nothing happened), so the shares of the total mean add up to 1.',
  );
  const dists = [...model.risks.map((r) => r.impact), ...model.candidates.map((c) => c.dist)];
  if (dists.some((d) => d.kind === 'normal' && d.nonNegative)) {
    out.push('Normal distributions marked non-negative set negative draws to 0, which raises their mean slightly above the stated mean.');
  }
  return out;
}

interface RiskStats {
  summary: RiskRunRecord['summary'];
  quantiles: RiskRunRecord['quantiles'];
  exceedance: RiskRunRecord['exceedance'];
  convergence: RiskRunRecord['convergence'];
  histogram: RiskRunRecord['histogram'];
}

/** Sample counts for convergence evidence: geometric from 10 to the budget, rounded and de-duplicated. */
function convergencePlan(budget: number): number[] {
  const start = Math.min(budget, CONVERGENCE_START);
  const out = new Set<number>();
  for (let k = 0; k < CONVERGENCE_POINTS; k++) {
    out.add(k === CONVERGENCE_POINTS - 1 ? budget : Math.round(start * (budget / start) ** (k / (CONVERGENCE_POINTS - 1))));
  }
  return [...out].sort((a, b) => a - b);
}

function computeStats(totals: Float64Array, n: number, anyCount: number, p: RiskParams, plan: number[]): RiskStats {
  const xs = totals.subarray(0, n);
  const { mean, sd } = meanAndSd(xs);
  const stdError = n > 0 ? sd / Math.sqrt(n) : 0;
  const sorted = sortedCopy(xs);
  const min = n > 0 ? sorted[0] : 0;
  const max = n > 0 ? sorted[n - 1] : 0;
  const summary = {
    mean,
    sd,
    stdError,
    ci95: [mean - Z95 * stdError, mean + Z95 * stdError] as [number, number],
    min,
    max,
    pAnyLoss: n > 0 ? anyCount / n : 0,
  };
  if (n === 0) return { summary, quantiles: [], exceedance: [], convergence: [], histogram: [] };

  const quantiles = sortedUnique(p.quantiles).map((q) => ({ p: q, value: quantileSorted(sorted, q) }));

  let thresholds: number[];
  if (p.thresholds.length > 0) thresholds = sortedUnique(p.thresholds);
  else {
    const lo = Math.min(0, min);
    thresholds =
      max > lo
        ? Array.from({ length: AUTO_THRESHOLD_POINTS }, (_, k) => (k === AUTO_THRESHOLD_POINTS - 1 ? max : lo + ((max - lo) * k) / (AUTO_THRESHOLD_POINTS - 1)))
        : [lo];
  }
  const exceedance = thresholds.map((threshold) => ({ threshold, probability: (n - upperBound(sorted, threshold)) / n }));

  // Running mean and sd by Welford's method, read off at the checkpoints.
  const points = plan.filter((c) => c <= n);
  if (points.at(-1) !== n) points.push(n);
  const convergence: RiskRunRecord['convergence'] = [];
  let m = 0;
  let s = 0;
  for (let i = 0, next = 0; i < n && next < points.length; i++) {
    const x = xs[i];
    const d = x - m;
    m += d / (i + 1);
    s += d * (x - m);
    if (i + 1 === points[next]) {
      const c = i + 1;
      const se = c > 1 ? Math.sqrt(s / (c - 1)) / Math.sqrt(c) : 0;
      convergence.push({ n: c, mean: m, low: m - Z95 * se, high: m + Z95 * se });
      next++;
    }
  }

  let histogram: RiskRunRecord['histogram'];
  if (max === min) histogram = [{ x0: min, x1: max, count: n }];
  else {
    const width = (max - min) / HISTOGRAM_BINS;
    const counts = new Array<number>(HISTOGRAM_BINS).fill(0);
    for (let i = 0; i < n; i++) counts[Math.min(HISTOGRAM_BINS - 1, Math.floor((xs[i] - min) / width))]++;
    histogram = counts.map((count, b) => ({ x0: min + width * b, x1: b === HISTOGRAM_BINS - 1 ? max : min + width * (b + 1), count }));
  }
  return { summary, quantiles, exceedance, convergence, histogram };
}

export function createRiskRun(project: Project, params: RiskParams, meta: RunMeta): SimulationRun<RiskRunRecord> {
  const now = meta.now ?? (() => new Date().toISOString());
  const startedAt = now();
  const id = meta.runId ?? `run-${globalThis.crypto.randomUUID()}`;
  const warnings: string[] = [];
  let conventions: string[] = [];
  let failure: string | undefined;
  let p: RiskParams;
  try {
    p = structuredClone(params);
  } catch (e) {
    p = {} as RiskParams;
    failure = `Risk parameters could not be copied (${message(e)}).`;
  }
  if (failure === undefined && !isRecord(p)) {
    p = {} as RiskParams;
    failure = 'Risk parameters are missing.';
  }

  let model: RiskModel | null = null;
  if (failure === undefined) {
    const fatal = validateRiskParams(project, p);
    if (fatal.length > 0) failure = fatal.join(' ');
    else {
      try {
        model = buildModel(project, p, warnings);
        conventions = conventionsFor(p, model);
      } catch (e) {
        failure = `The risk model could not be prepared (${message(e)}).`;
        model = null;
      }
    }
  }

  const budget = model ? p.samples : 0;
  const totals = new Float64Array(budget);
  const elSum = new Float64Array(model?.elements.length ?? 0);
  const elCount = new Int32Array(model?.elements.length ?? 0);
  const elStamp = new Int32Array(model?.elements.length ?? 0);
  const candStamp = new Int32Array(model?.candidates.length ?? 0);
  const occRng = mulberry32(streamSeed(model ? p.seed : 0, STREAM_OCCURRENCE));
  const impactRng = mulberry32(streamSeed(model ? p.seed : 0, STREAM_IMPACT));
  const affectedRng = mulberry32(streamSeed(model ? p.seed : 0, STREAM_AFFECTED));
  const plan = model ? convergencePlan(budget) : [];
  let n = 0;
  let anyCount = 0;
  let done = false;
  let cancelled = false;
  let termination: Termination | null = null;
  let finishedAt = '';
  let cache: { n: number; stats: RiskStats } | null = null;

  const finish = (t: Termination | null) => {
    done = true;
    termination = t;
    finishedAt = now();
  };

  const addLoss = (el: number, loss: number, stamp: number) => {
    elSum[el] += loss;
    if (elStamp[el] !== stamp) {
      elStamp[el] = stamp;
      elCount[el]++;
    }
  };

  /** One sample: fixed draw order (see conventions). */
  const drawSample = (m: RiskModel) => {
    const stamp = n + 1;
    let total = 0;
    let any = false;
    for (const r of m.risks) {
      if (sample(UNIT_UNIFORM, occRng) >= r.probability) continue;
      any = true;
      const loss = sample(r.impact, impactRng);
      total += loss;
      addLoss(r.el, loss, stamp);
      for (const c of r.affects) candStamp[c] = stamp;
    }
    for (let c = 0; c < m.candidates.length; c++) {
      if (candStamp[c] !== stamp) continue;
      const loss = sample(m.candidates[c].dist, affectedRng);
      total += loss;
      addLoss(m.candidates[c].el, loss, stamp);
    }
    totals[n] = total;
    if (any) anyCount++;
    n++;
  };

  if (!model) finish(null);

  const step = (units = DEFAULT_STEP): number => {
    if (done || !model) return 0;
    const limit = Math.max(0, Math.floor(units));
    let count = 0;
    while (count < limit && n < budget) {
      drawSample(model);
      count++;
    }
    if (n >= budget) finish('sample-budget');
    return count;
  };

  const stats = (): RiskStats => {
    if (!cache || cache.n !== n) cache = { n, stats: computeStats(totals, n, anyCount, p, plan) };
    return cache.stats;
  };

  const result = (): RiskRunRecord => {
    // With no model n stays 0, and computeStats returns zeros before reading any parameter.
    const st = stats();
    const unit = typeof p.unit === 'string' ? p.unit : '';
    const allWarnings = [...warnings];
    if (model && n >= 2) {
      const half = Z95 * st.summary.stdError;
      if (anyCount === 0) allWarnings.push(`No risk occurred in any of the ${n} samples, so every statistic is 0.`);
      else if (half > 0.05 * Math.abs(st.summary.mean)) {
        allWarnings.push(
          `The 95% interval of the mean (± ${fmt(half)} ${unit}) is wider than 5% of the mean (${fmt(st.summary.mean)} ${unit}) after ${n} samples; draw more samples for a stable estimate.`,
        );
      }
    }
    const mean = st.summary.mean;
    const perElement = model
      ? model.elements
          .map((elementId, i) => ({
            elementId,
            elementName: model!.names[i],
            occurrenceRate: n > 0 ? elCount[i] / n : 0,
            meanLoss: n > 0 ? elSum[i] / n : 0,
            share: n > 0 && mean !== 0 ? elSum[i] / n / mean : 0,
          }))
          .sort((a, b) => b.meanLoss - a.meanLoss || compareElementNames(project, a.elementId, b.elementId))
      : [];
    const metrics: RunMetric[] = model
      ? [
          { key: 'samples', label: 'Samples drawn', value: n, unit: 'samples' },
          { key: 'mean-loss', label: 'Mean total loss', value: mean, unit },
          { key: 'sd-loss', label: 'Standard deviation of total loss', value: st.summary.sd, unit },
          { key: 'ci95-half-width', label: '95% interval half-width of the mean', value: Z95 * st.summary.stdError, unit },
          ...st.quantiles.map((q) => ({ key: `q${Number((q.p * 100).toPrecision(6))}`, label: `${percentLabel(q.p)} quantile of total loss`, value: q.value, unit })),
          { key: 'max-loss', label: 'Largest sampled total loss', value: st.summary.max, unit },
          { key: 'p-any-loss', label: 'P(at least one risk occurs)', value: st.summary.pAnyLoss, unit: 'probability' },
        ]
      : [];
    return {
      id,
      mode: 'monte-carlo-risk',
      scenarioName: meta.scenarioName,
      projectId: project.id,
      projectName: project.name,
      modelRevision: project.revision,
      modelHash: meta.modelHash,
      edition: project.edition,
      rulesRevision: project.rulesRevision,
      engineVersion: RISK_ENGINE_VERSION,
      seed: typeof p.seed === 'number' ? p.seed : 0,
      timeUnit: unit,
      clock: 'monte-carlo',
      startedAt,
      finishedAt,
      status: failure !== undefined ? 'failed' : cancelled ? 'cancelled' : done ? 'completed' : 'running',
      termination,
      ...(failure !== undefined ? { failure } : {}),
      metrics,
      warnings: allWarnings,
      conventions: [...conventions],
      params: structuredClone(p),
      samples: n,
      summary: { ...st.summary, ci95: [...st.summary.ci95] as [number, number] },
      quantiles: st.quantiles.map((q) => ({ ...q })),
      exceedance: st.exceedance.map((e) => ({ ...e })),
      convergence: st.convergence.map((c) => ({ ...c })),
      histogram: st.histogram.map((h) => ({ ...h })),
      perElement,
    };
  };

  return {
    get done() {
      return done;
    },
    step,
    runToEnd: () => {
      while (!done) step(budget);
    },
    cancel: () => {
      if (done) return;
      cancelled = true;
      finish('cancelled');
    },
    progress: () => ({ processed: n, total: budget }),
    result,
  };
}

/**
 * Main result table as CSV, preceded by provenanceLines(run). Long format, one value per row:
 * section (summary, quantile, exceedance, convergence, histogram, per_element), statistic,
 * element id/name (per_element only), x (quantile level, threshold, sample count or bin start),
 * x_to (bin end), value and unit.
 */
export function riskRunToCsv(run: RiskRunRecord): string {
  const unit = run.params?.unit ?? run.timeUnit;
  const rows: (string | number)[][] = [];
  const row = (section: string, statistic: string, value: number, u: string, x: number | '' = '', xTo: number | '' = '', elementId = '', elementName = '') =>
    rows.push([section, statistic, elementId, elementName, x, xTo, value, u]);
  const s = run.summary;
  row('summary', 'mean', s.mean, unit);
  row('summary', 'sd', s.sd, unit);
  row('summary', 'std_error', s.stdError, unit);
  row('summary', 'ci95_low', s.ci95[0], unit);
  row('summary', 'ci95_high', s.ci95[1], unit);
  row('summary', 'min', s.min, unit);
  row('summary', 'max', s.max, unit);
  row('summary', 'p_any_loss', s.pAnyLoss, 'probability');
  for (const q of run.quantiles) row('quantile', 'quantile', q.value, unit, q.p);
  for (const e of run.exceedance) row('exceedance', 'p_exceed', e.probability, 'probability', e.threshold);
  for (const c of run.convergence) {
    row('convergence', 'running_mean', c.mean, unit, c.n);
    row('convergence', 'ci95_low', c.low, unit, c.n);
    row('convergence', 'ci95_high', c.high, unit, c.n);
  }
  for (const h of run.histogram) row('histogram', 'count', h.count, 'samples', h.x0, h.x1);
  for (const e of run.perElement) {
    row('per_element', 'occurrence_rate', e.occurrenceRate, 'probability', '', '', e.elementId, e.elementName);
    row('per_element', 'mean_loss', e.meanLoss, unit, '', '', e.elementId, e.elementName);
    row('per_element', 'share', e.share, 'fraction', '', '', e.elementId, e.elementName);
  }
  const dep = run.params?.dependence;
  const extra: [string, string | number][] = [
    ['loss unit', unit],
    ['samples', `${run.samples} of ${run.params?.samples ?? run.samples}`],
    ['dependence', dep?.kind === 'propagate' ? `propagate (${dep.policyId}, depth ${dep.maxDepth})` : 'independent'],
  ];
  const header = ['section', 'statistic', 'element_id', 'element_name', 'x', 'x_to', 'value', 'unit'];
  return [...provenanceLines(run, extra), header.join(','), ...rows.map((r) => r.map(csvField).join(','))].join('\n') + '\n';
}
