import { describe, expect, it } from 'vitest';
import { addElement, createProject, type Property, type Project } from '@enterarch/archimate-core';
import { DEFAULT_HEAT_BINS, heatScale, parseNumericValue, propertyKeys, propertyMetric, type MetricResult } from '@enterarch/analysis';

function withProps(elements: [id: string, name: string, props: Property[], type?: string][]): Project {
  let p = createProject({ name: 'Props', id: 'prj-props', now: '2026-01-01T00:00:00.000Z' });
  for (const [id, name, properties, type] of elements) p = addElement(p, { id, name, type: type ?? 'application-component', properties }).project;
  return p;
}

const project = withProps([
  ['e1', 'Ledger', [{ key: 'cost', value: '1200', unit: 'EUR' }, { key: 'cost', value: '9', unit: 'EUR' }]],
  ['e2', 'Archive', [{ key: 'cost', value: ' 300 ', unit: ' EUR ' }, { key: 'owner', value: 'Finance' }]],
  ['e3', 'CRM', [{ key: 'cost', value: '45', unit: 'USD' }]],
  ['e4', 'Portal', [{ key: 'cost', value: 'tbd' }]],
  ['e5', 'Mailer', [{ key: 'cost', value: '   ' }]],
  ['e6', 'Search', []],
  ['e7', 'Infinite', [{ key: 'cost', value: 'Infinity' }]],
  ['j1', '', [{ key: 'cost', value: '1' }], 'junction'],
]);

describe('parseNumericValue', () => {
  it('accepts finite numbers only', () => {
    expect(parseNumericValue(' 12.5 ')).toBe(12.5);
    expect(parseNumericValue('1e3')).toBe(1000);
    expect(parseNumericValue('')).toBeNull();
    expect(parseNumericValue('  ')).toBeNull();
    expect(parseNumericValue('abc')).toBeNull();
    expect(parseNumericValue('Infinity')).toBeNull();
    expect(parseNumericValue('NaN')).toBeNull();
  });
});

describe('propertyMetric', () => {
  it('splits values, unknown and non-numeric; first property wins; junctions excluded', () => {
    const m = propertyMetric(project, 'cost');
    expect(m.values).toEqual([
      { elementId: 'e2', value: 300, unit: 'EUR' },
      { elementId: 'e3', value: 45, unit: 'USD' },
      { elementId: 'e1', value: 1200, unit: 'EUR' },
    ]);
    expect(m.nonNumeric).toEqual(['e7', 'e5', 'e4']);
    expect(m.unknown).toEqual(['e6']);
    expect(m.units).toEqual(['EUR', 'USD']);
    expect(m.mixedUnits).toBe(true);
    expect([m.min, m.max]).toEqual([45, 1200]);
  });

  it('honours the scope and ignores unknown or duplicate ids', () => {
    const m = propertyMetric(project, 'cost', ['e1', 'e2', 'nope', 'e1', 'j1', 'e6']);
    expect(m.values.map((v) => v.elementId)).toEqual(['e2', 'e1']);
    expect(m.unknown).toEqual(['e6']);
    expect(m.mixedUnits).toBe(false);
  });

  it('a value without a unit next to values with one counts as mixed units', () => {
    const p = withProps([
      ['a', 'A', [{ key: 'k', value: '1', unit: 'h' }]],
      ['b', 'B', [{ key: 'k', value: '2' }]],
    ]);
    const m = propertyMetric(p, 'k');
    expect(m.units).toEqual(['h']);
    expect(m.mixedUnits).toBe(true);
    expect(m.values[1]).toEqual({ elementId: 'b', value: 2 });
  });

  it('no values: empty lists and null bounds', () => {
    const m = propertyMetric(project, 'owner', ['e1']);
    expect(m).toEqual({ key: 'owner', values: [], unknown: ['e1'], nonNumeric: [], units: [], mixedUnits: false, min: null, max: null });
  });
});

describe('propertyKeys', () => {
  it('counts elements per key (first property only), numeric values and their units', () => {
    expect(propertyKeys(project)).toEqual([
      { key: 'cost', total: 6, numeric: 3, units: ['EUR', 'USD'] },
      { key: 'owner', total: 1, numeric: 0, units: [] },
    ]);
  });
});

describe('heatScale', () => {
  const metric = (values: number[]): MetricResult => ({
    key: 'k',
    values: values.map((value, i) => ({ elementId: `e${i}`, value })),
    unknown: [],
    nonNumeric: [],
    units: [],
    mixedUnits: false,
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
  });

  it('equal-interval bins with inclusive upper bounds', () => {
    const s = heatScale(metric([0, 10]))!;
    expect(DEFAULT_HEAT_BINS).toBe(5);
    expect(s).toMatchObject({ method: 'equal-interval', bins: 5, thresholds: [2, 4, 6, 8] });
    expect([0, 2, 2.01, 5, 8, 9.99, 10].map((v) => s.binOf(v))).toEqual([0, 0, 1, 2, 3, 4, 4]);
    expect([-5, 50, Number.NaN].map((v) => s.binOf(v))).toEqual([0, 4, 0]);
    expect(heatScale(propertyMetric(project, 'cost'), 3)!.thresholds).toEqual([45 + 1155 / 3, 45 + (2 * 1155) / 3]);
  });

  it('edge cases: no values, min === max, one bin, odd bin counts', () => {
    expect(heatScale(metric([]))).toBeNull();
    const flat = heatScale(metric([7, 7, 7]))!;
    expect(flat.thresholds).toEqual([7, 7, 7, 7]);
    expect([6, 7, 8].map((v) => flat.binOf(v))).toEqual([0, 0, 0]);
    const one = heatScale(metric([1, 2]), 1)!;
    expect(one).toMatchObject({ bins: 1, thresholds: [] });
    expect(one.binOf(2)).toBe(0);
    expect(heatScale(metric([1, 2]), 0)!.bins).toBe(1);
    expect(heatScale(metric([1, 2]), 2.9)!.bins).toBe(2);
    expect(heatScale(metric([1, 2]), Number.NaN)!.bins).toBe(5);
  });
});
