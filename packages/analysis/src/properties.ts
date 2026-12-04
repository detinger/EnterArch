import { JUNCTION_TYPE, type Element, type Project } from '@enterarch/archimate-core';
import { compareIds } from './graph.ts';
import { compareElementNames } from './states.ts';

/**
 * Property metrics for heatmaps and portfolio analysis (PLAN.md 2.5, 2.8: keep metric
 * units, thresholds and sources visible; flag unknown values).
 *
 * Conventions:
 * - Only element properties are read (relationship properties are ignored); junctions are
 *   never in scope.
 * - Keys match exactly (case-sensitive). When an element has several properties with the
 *   same key, the FIRST one wins and the others are ignored.
 * - A value is numeric when `v.trim() !== ''` and `Number(v.trim())` is finite. Units are
 *   reported as declared and never converted.
 */

export interface MetricValue {
  elementId: string;
  value: number;
  unit?: string;
}

export interface MetricResult {
  key: string;
  /** Elements in scope whose property `key` parses as a finite number; sorted by name, then id. */
  values: MetricValue[];
  /** Elements in scope without the property (unknown value); sorted by name, then id. */
  unknown: string[];
  /** Elements in scope with the property but a non-numeric value; sorted by name, then id. */
  nonNumeric: string[];
  /** Distinct declared units among `values` (sorted). */
  units: string[];
  /** True when `values` carry more than one unit; a value without a unit counts as its own (unit-less) unit. */
  mixedUnits: boolean;
  min: number | null;
  max: number | null;
}

/** Parse a property value as a finite number, or null. */
export function parseNumericValue(value: string): number | null {
  const v = value.trim();
  if (v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** First property with `key` on an element (later duplicates are ignored). */
export function firstProperty(element: Element, key: string): Element['properties'][number] | undefined {
  return element.properties.find((p) => p.key === key);
}

const cleanUnit = (unit: string | undefined): string | undefined => {
  const u = unit?.trim();
  return u ? u : undefined;
};

function scopeElements(project: Project, scopeIds?: string[]): Element[] {
  const ids = scopeIds ?? Object.keys(project.elements);
  const seen = new Set<string>();
  const out: Element[] = [];
  for (const id of ids) {
    if (seen.has(id) || !Object.hasOwn(project.elements, id)) continue;
    seen.add(id);
    const e = project.elements[id];
    if (e.type !== JUNCTION_TYPE) out.push(e);
  }
  return out.sort((a, b) => compareElementNames(project, a.id, b.id));
}

/**
 * Read property `key` as a metric over `scopeIds` (default: every non-junction element).
 * Scope ids that are not elements, and junctions, are ignored.
 */
export function propertyMetric(project: Project, key: string, scopeIds?: string[]): MetricResult {
  const values: MetricValue[] = [];
  const unknown: string[] = [];
  const nonNumeric: string[] = [];
  for (const e of scopeElements(project, scopeIds)) {
    const prop = firstProperty(e, key);
    if (!prop) {
      unknown.push(e.id);
      continue;
    }
    const n = parseNumericValue(prop.value);
    if (n === null) {
      nonNumeric.push(e.id);
      continue;
    }
    const unit = cleanUnit(prop.unit);
    values.push(unit ? { elementId: e.id, value: n, unit } : { elementId: e.id, value: n });
  }
  const units = [...new Set(values.flatMap((v) => (v.unit ? [v.unit] : [])))].sort(compareIds);
  const unitSlots = new Set(values.map((v) => v.unit ?? ''));
  return {
    key,
    values,
    unknown,
    nonNumeric,
    units,
    mixedUnits: unitSlots.size > 1,
    min: values.length ? Math.min(...values.map((v) => v.value)) : null,
    max: values.length ? Math.max(...values.map((v) => v.value)) : null,
  };
}

/**
 * Property keys used on non-junction elements, sorted by key. `total` counts elements that
 * carry the key, `numeric` those whose (first) value is numeric, `units` the distinct units
 * among the numeric values.
 */
export function propertyKeys(project: Project): { key: string; total: number; numeric: number; units: string[] }[] {
  const stats = new Map<string, { total: number; numeric: number; units: Set<string> }>();
  for (const e of Object.values(project.elements)) {
    if (e.type === JUNCTION_TYPE) continue;
    const seen = new Set<string>();
    for (const p of e.properties) {
      if (seen.has(p.key)) continue;
      seen.add(p.key);
      const s = stats.get(p.key) ?? stats.set(p.key, { total: 0, numeric: 0, units: new Set() }).get(p.key)!;
      s.total += 1;
      if (parseNumericValue(p.value) !== null) {
        s.numeric += 1;
        const unit = cleanUnit(p.unit);
        if (unit) s.units.add(unit);
      }
    }
  }
  return [...stats.entries()]
    .sort(([a], [b]) => compareIds(a, b))
    .map(([key, s]) => ({ key, total: s.total, numeric: s.numeric, units: [...s.units].sort(compareIds) }));
}

export interface HeatScale {
  method: 'equal-interval';
  bins: number;
  /** bins-1 ascending upper bounds (inclusive): bin i holds values ≤ thresholds[i] and > thresholds[i-1]. */
  thresholds: number[];
  /** Bin index 0..bins-1 (values outside [min, max] are clamped; NaN → 0). */
  binOf(value: number): number;
}

/** Default number of heatmap bins. */
export const DEFAULT_HEAT_BINS = 5;

/**
 * Equal-interval scale over [min, max] of a metric. `null` when the metric has no numeric
 * values. When min === max every value falls in bin 0 (thresholds all equal min).
 * `bins` is rounded down and clamped to 1..100.
 */
export function heatScale(metric: MetricResult, bins: number = DEFAULT_HEAT_BINS): HeatScale | null {
  if (metric.min === null || metric.max === null || metric.values.length === 0) return null;
  const n = Number.isFinite(bins) ? Math.min(100, Math.max(1, Math.floor(bins))) : DEFAULT_HEAT_BINS;
  const min = metric.min;
  const max = metric.max;
  const span = max - min;
  const thresholds = Array.from({ length: n - 1 }, (_, i) => (span === 0 ? min : min + (span * (i + 1)) / n));
  return {
    method: 'equal-interval',
    bins: n,
    thresholds,
    binOf(value: number): number {
      if (span === 0 || Number.isNaN(value)) return 0;
      for (let i = 0; i < thresholds.length; i++) if (value <= thresholds[i]) return i;
      return n - 1;
    },
  };
}
