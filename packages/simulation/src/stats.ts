import { DRAWS_PER_SAMPLE, distributionProblems } from './distributions.ts';
import type { Distribution } from './types.ts';

/**
 * Statistics and stream helpers shared by the Monte Carlo risk and capacity engines.
 * Everything here is deterministic and free of wall-clock or locale dependence.
 */

/** Normal-approximation multiplier for 95% intervals (stated as 1.96 in conventions). */
export const Z95 = 1.96;

/**
 * Seed of an independent mulberry32 stream: murmur3's 32-bit finaliser applied to
 * seed XOR ((stream + 1) × 0x9E3779B9). Streams with different numbers are decorrelated,
 * so one purpose (e.g. impact draws) never shifts the draws of another (e.g. occurrence).
 */
export function streamSeed(seed: number, stream: number): number {
  let h = (seed ^ Math.imul(stream + 1, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Two-pass mean and sample standard deviation (n − 1); sd is 0 for fewer than two values. */
export function meanAndSd(values: ArrayLike<number>): { mean: number; sd: number } {
  const n = values.length;
  if (n === 0) return { mean: 0, sd: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) sum += values[i];
  const mean = sum / n;
  if (n < 2) return { mean, sd: 0 };
  let ss = 0;
  for (let i = 0; i < n; i++) {
    const d = values[i] - mean;
    ss += d * d;
  }
  return { mean, sd: Math.sqrt(ss / (n - 1)) };
}

/**
 * Quantile of ascending-sorted values by linear interpolation between order statistics
 * (Hyndman–Fan type 7; R's default and NumPy's 'linear'): h = (n − 1)·p,
 * q = x[⌊h⌋] + (h − ⌊h⌋)·(x[⌊h⌋ + 1] − x[⌊h⌋]). Returns 0 for an empty input.
 */
export function quantileSorted(sorted: ArrayLike<number>, p: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const h = (n - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(h);
  const hi = Math.min(n - 1, lo + 1);
  const frac = h - lo;
  return frac === 0 ? sorted[lo] : sorted[lo] + frac * (sorted[hi] - sorted[lo]);
}

/** Number of sorted values ≤ x (index of the first value > x). */
export function upperBound(sorted: ArrayLike<number>, x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Ascending numeric sort of a copy (typed-array sort is numeric and deterministic). */
export function sortedCopy(values: ArrayLike<number>): Float64Array {
  return Float64Array.from(values).sort();
}

const KINDS = new Set(Object.keys(DRAWS_PER_SAMPLE));

/** distributionProblems with guards for missing values and unknown kinds (never throws). */
export function checkDistribution(d: unknown, label: string): string[] {
  if (!d || typeof d !== 'object') return [`${label}: a distribution is required.`];
  const kind = (d as { kind?: unknown }).kind;
  if (typeof kind !== 'string' || !KINDS.has(kind)) return [`${label}: unknown distribution kind “${String(kind)}”.`];
  return distributionProblems(d as Distribution, label);
}

/** True when a draw from `d` can be below zero. */
export function canBeNegative(d: Distribution): boolean {
  switch (d.kind) {
    case 'fixed':
      return d.value < 0;
    case 'uniform':
    case 'triangular':
      return d.min < 0;
    case 'normal':
      return !d.nonNegative && (d.sd > 0 || d.mean < 0);
    case 'lognormal':
    case 'exponential':
      return false;
  }
}

/** Short form of a probability or fraction for labels, e.g. 0.95 → "95%". */
export function percentLabel(p: number): string {
  return `${Number((p * 100).toPrecision(6))}%`;
}

/** Ascending, de-duplicated copy of finite numbers. */
export function sortedUnique(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}
