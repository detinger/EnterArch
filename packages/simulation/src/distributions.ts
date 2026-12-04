import type { DelaySpec, Distribution } from './types.ts';

/**
 * Seeded sampling (PLAN.md 2.6). Every sample consumes a FIXED number of draws from the
 * mulberry32 stream so runs stay reproducible when parameters change elsewhere:
 * fixed 0 · uniform 1 · triangular 1 · exponential 1 · normal 2 · lognormal 2.
 * Normal uses Box–Muller (cosine branch only; the sine value is discarded, never cached).
 */
export const DRAWS_PER_SAMPLE: Record<Distribution['kind'], number> = { fixed: 0, uniform: 1, triangular: 1, exponential: 1, normal: 2, lognormal: 2 };

export type Rng = () => number;

function standardNormal(rng: Rng): number {
  // 1 - u keeps the argument of log in (0, 1].
  const u1 = 1 - rng();
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function sample(d: Distribution, rng: Rng): number {
  switch (d.kind) {
    case 'fixed':
      return d.value;
    case 'uniform':
      return d.min + (d.max - d.min) * rng();
    case 'triangular': {
      const u = rng();
      const { min: a, mode: c, max: b } = d;
      if (b === a) return a;
      const f = (c - a) / (b - a);
      return u < f ? a + Math.sqrt(u * (b - a) * (c - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - c));
    }
    case 'exponential':
      return -d.mean * Math.log(1 - rng());
    case 'normal': {
      const x = d.mean + d.sd * standardNormal(rng);
      return d.nonNegative ? Math.max(0, x) : x;
    }
    case 'lognormal':
      return Math.exp(d.mu + d.sigma * standardNormal(rng));
  }
}

/** Analytic mean of a distribution (normal ignores `nonNegative` clamping; see conventions). */
export function mean(d: Distribution): number {
  switch (d.kind) {
    case 'fixed':
      return d.value;
    case 'uniform':
      return (d.min + d.max) / 2;
    case 'triangular':
      return (d.min + d.mode + d.max) / 3;
    case 'exponential':
      return d.mean;
    case 'normal':
      return d.mean;
    case 'lognormal':
      return Math.exp(d.mu + (d.sigma * d.sigma) / 2);
  }
}

/** Problems with a distribution's parameters, as sentences (empty when valid). */
export function distributionProblems(d: Distribution, label: string): string[] {
  const bad = (msg: string) => [`${label}: ${msg}`];
  const finite = (...xs: number[]) => xs.every((x) => Number.isFinite(x));
  switch (d.kind) {
    case 'fixed':
      return finite(d.value) ? [] : bad('value must be a number.');
    case 'uniform':
      return !finite(d.min, d.max) ? bad('min and max must be numbers.') : d.min > d.max ? bad('min must not exceed max.') : [];
    case 'triangular':
      return !finite(d.min, d.mode, d.max) ? bad('min, mode and max must be numbers.') : d.min <= d.mode && d.mode <= d.max ? [] : bad('requires min ≤ mode ≤ max.');
    case 'exponential':
      return finite(d.mean) && d.mean > 0 ? [] : bad('mean must be greater than 0.');
    case 'normal':
      return finite(d.mean, d.sd) && d.sd >= 0 ? [] : bad('mean must be a number and sd ≥ 0.');
    case 'lognormal':
      return finite(d.mu, d.sigma) && d.sigma >= 0 ? [] : bad('mu must be a number and sigma ≥ 0.');
  }
}

/** Short human-readable form, e.g. "triangular(1, 2, 5)". */
export function describeDistribution(d: Distribution): string {
  switch (d.kind) {
    case 'fixed':
      return `${d.value}`;
    case 'uniform':
      return `uniform(${d.min}, ${d.max})`;
    case 'triangular':
      return `triangular(${d.min}, ${d.mode}, ${d.max})`;
    case 'exponential':
      return `exponential(mean ${d.mean})`;
    case 'normal':
      return `normal(${d.mean}, sd ${d.sd})${d.nonNegative ? ', clamped at 0' : ''}`;
    case 'lognormal':
      return `lognormal(μ ${d.mu}, σ ${d.sigma})`;
  }
}

/** DelaySpec (impact/behaviour) as a Distribution. */
export const delayToDistribution = (d: DelaySpec): Distribution => (d.kind === 'fixed' ? { kind: 'fixed', value: d.value } : { kind: 'uniform', min: d.min, max: d.max });
