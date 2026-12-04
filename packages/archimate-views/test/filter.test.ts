import { describe, expect, it } from 'vitest';
import type { Element, PropertyFilter } from '@enterarch/archimate-core';
import { applyViewFilter, classify, materializeView, matchesProperty, type HiddenNodeReason } from '../src/index.ts';
import { library } from './fixture.ts';

const p = library();
const view = materializeView(p, { name: 'All', query: {}, layout: { kind: 'grid' } }, 'v').view;
const occ = (id: string) => `v~${id}`;
const reasonOf = (r: ReturnType<typeof applyViewFilter>, id: string): HiddenNodeReason | undefined => r.hiddenNodes.find((h) => h.id === occ(id))?.reason;

describe('classify', () => {
  it('uses the edition type, the declared context, and other/connector for junctions and unknown types', () => {
    expect(classify(p, p.elements['proc-lend'])).toEqual({ domain: 'business', aspect: 'behavior' });
    expect(classify(p, p.elements['proc-lend'], false)).toEqual({ domain: 'common', aspect: 'behavior' });
    expect(classify(p, p.elements['proc-stocktake'])).toEqual({ domain: 'common', aspect: 'behavior' });
    expect(classify(p, p.elements['app-ils'])).toEqual({ domain: 'application', aspect: 'active-structure' });
    expect(classify(p, p.elements['j-and'])).toEqual({ domain: 'other', aspect: 'connector' });
    const odd = { ...p.elements['app-ils'], type: 'mystery' };
    expect(classify(p, odd)).toEqual({ domain: 'other', aspect: 'connector' });
    // A context on a non-Common type is ignored.
    expect(classify(p, { ...p.elements['app-ils'], domainContext: 'business' })).toEqual({ domain: 'application', aspect: 'active-structure' });
  });
});

describe('matchesProperty', () => {
  const el = (properties: Element['properties']): Element => ({ id: 'x', type: 'node', name: 'X', documentation: '', properties });
  const m = (properties: Element['properties'], f: PropertyFilter) => matchesProperty(el(properties), f);
  const cost = (value: string) => [{ key: 'cost', value }];

  it('exists / missing', () => {
    expect(m(cost(''), { key: 'cost', op: 'exists' })).toBe(true);
    expect(m([], { key: 'cost', op: 'exists' })).toBe(false);
    expect(m([], { key: 'cost', op: 'missing' })).toBe(true);
    expect(m(cost('1'), { key: 'Cost', op: 'missing' })).toBe(true);
  });

  it('eq / neq compare numbers when both sides are numeric, else trimmed case-insensitive text', () => {
    expect(m(cost('10'), { key: 'cost', op: 'eq', value: '10.0' })).toBe(true);
    expect(m(cost(' High '), { key: 'cost', op: 'eq', value: 'high' })).toBe(true);
    expect(m(cost('high'), { key: 'cost', op: 'neq', value: 'low' })).toBe(true);
    expect(m(cost('10'), { key: 'cost', op: 'neq', value: '10' })).toBe(false);
    expect(m([], { key: 'cost', op: 'neq', value: '10' })).toBe(false);
    expect(m(cost('10'), { key: 'cost', op: 'eq' })).toBe(false);
  });

  it('contains is a case-insensitive substring', () => {
    expect(m(cost('Shared Platform'), { key: 'cost', op: 'contains', value: 'platform' })).toBe(true);
    expect(m(cost('x'), { key: 'cost', op: 'contains', value: 'y' })).toBe(false);
  });

  it('numeric comparisons never match non-numeric values', () => {
    expect(m(cost('5'), { key: 'cost', op: 'gt', value: '4' })).toBe(true);
    expect(m(cost('5'), { key: 'cost', op: 'gte', value: '5' })).toBe(true);
    expect(m(cost('5'), { key: 'cost', op: 'lt', value: '5' })).toBe(false);
    expect(m(cost('5'), { key: 'cost', op: 'lte', value: '5' })).toBe(true);
    expect(m(cost('n/a'), { key: 'cost', op: 'lt', value: '5' })).toBe(false);
    expect(m(cost('n/a'), { key: 'cost', op: 'gt', value: '5' })).toBe(false);
    expect(m(cost(''), { key: 'cost', op: 'lte', value: '0' })).toBe(false);
    expect(m(cost('5'), { key: 'cost', op: 'gt', value: 'five' })).toBe(false);
  });

  it('uses the first property with the key', () => {
    expect(m([{ key: 'cost', value: '1' }, { key: 'cost', value: '100' }], { key: 'cost', op: 'gt', value: '50' })).toBe(false);
  });
});

describe('applyViewFilter', () => {
  it('reports the first failing criterion for every hidden occurrence', () => {
    const r = applyViewFilter(p, view, {
      domains: ['application', 'technology'],
      aspects: ['active-structure', 'behavior'],
      elementTypes: ['application-component', 'node', 'service', 'device', 'function'],
      text: 'a',
      properties: [{ key: 'cost', op: 'exists' }],
    });
    expect(reasonOf(r, 'act-member')).toBe('domain'); // fails domain and more: the first one is reported
    expect(reasonOf(r, 'do-loan')).toBe('aspect');
    expect(reasonOf(r, 'aif-api')).toBe('element-type');
    expect(reasonOf(r, 'dev-kiosk')).toBe('text');
    expect(reasonOf(r, 'svc-hosting')).toBe('text');
    expect(reasonOf(r, 'fn-loans')).toBe('property');
    expect([...r.visibleNodeIds].sort()).toEqual([occ('app-ils'), occ('app-portal'), occ('node-vm')]);
    expect(r.hiddenNodes).toHaveLength(view.nodes.length - 3);
    expect(r.hiddenNodeCount).toBe(view.nodes.length - 3);
  });

  it('architecture state and dependency depth', () => {
    const state = applyViewFilter(p, view, { architectureState: 'plat-base', domains: ['application', 'technology', 'implementation-migration'] });
    expect([...state.visibleNodeIds].sort()).toEqual([occ('app-ils'), occ('node-vm'), occ('plat-base')]);
    expect(reasonOf(state, 'proc-lend')).toBe('domain');
    expect(reasonOf(state, 'aif-api')).toBe('architecture-state');
    // Not a plateau: everything is hidden for the state.
    expect(applyViewFilter(p, view, { architectureState: 'app-ils' }).hiddenNodes.every((h) => h.reason === 'architecture-state')).toBe(true);

    const spec = { elementIds: ['svc-loans-api'], direction: 'downstream' as const, depth: 2 };
    const focus = applyViewFilter(p, view, { focus: spec });
    expect(focus.visibleNodeIds.has(occ('svc-loans-api'))).toBe(true);
    expect(focus.visibleNodeIds.has(occ('proc-lend'))).toBe(true); // depth 1
    expect(focus.visibleNodeIds.has(occ('svc-lending'))).toBe(true); // depth 2, through the junction
    expect(focus.visibleNodeIds.has(occ('j-and'))).toBe(true); // junction on a supporting path
    expect(focus.visibleConnectionIds.has('v~r-j3')).toBe(true);
    expect(reasonOf(focus, 'app-ils')).toBe('dependency-depth');
    const withDomains = applyViewFilter(p, view, { domains: ['business', 'application'], focus: spec });
    expect(reasonOf(withDomains, 'cap-lending')).toBe('domain');
    expect(reasonOf(withDomains, 'j-and')).toBe('domain'); // junctions are classified as 'other'
    expect(withDomains.visibleNodeIds.has(occ('svc-lending'))).toBe(true);
  });

  it('focus elements are never hidden', () => {
    const r = applyViewFilter(p, view, { domains: ['motivation'], focus: { elementIds: ['app-ils'], direction: 'upstream', depth: 0 } });
    expect([...r.visibleNodeIds]).toEqual([occ('app-ils')]);
  });

  it('reports filter warnings instead of falling back silently', () => {
    expect(applyViewFilter(p, view, { domains: ['business'] }).warnings).toEqual([]);
    const r = applyViewFilter(p, view, { architectureState: 'app-ils', focus: { elementIds: ['ghost', 'app-ils'], direction: 'downstream', depth: 1, policyId: 'nope' } });
    expect(r.warnings).toEqual([
      'Architecture state app-ils is not a plateau of the model; every occurrence is hidden.',
      'Focus element not in the model: ghost.',
      expect.stringMatching(/Traversal policy “nope” is unknown/),
      expect.stringMatching(/^Depth limit 1 reached downstream/),
    ]);
    expect(applyViewFilter(p, view, { architectureState: '  ' }).hiddenNodes).toEqual([]);
  });

  it('explains connection hiding and keeps the original options working', () => {
    const r = applyViewFilter(p, view, { domains: ['application'], relationshipTypes: ['serving', 'assignment'] });
    const byId = Object.fromEntries(r.hiddenConnections.map((c) => [c.id, c.reason]));
    expect(r.visibleConnectionIds.has('v~r-serve-ils-portal')).toBe(true);
    expect(byId['v~r-comp-ils-aif']).toBe('relationship-type');
    expect(byId['v~r-serve-host-ils']).toBe('endpoint-hidden');
    // Junctions are 'other' / 'connector'.
    expect(reasonOf(r, 'j-and')).toBe('domain');
    expect(applyViewFilter(p, view, { domains: ['other'] }).visibleNodeIds).toEqual(new Set([occ('j-and')]));
  });

  it('useDomainContext: false classifies Common Domain occurrences as common', () => {
    const r = applyViewFilter(p, view, { domains: ['common'], useDomainContext: false });
    expect(r.visibleNodeIds.has(occ('proc-lend'))).toBe(true);
    expect(applyViewFilter(p, view, { domains: ['common'] }).visibleNodeIds.has(occ('proc-lend'))).toBe(false);
  });

  it('occurrences of missing elements are hidden but not listed', () => {
    const broken = { ...view, nodes: [...view.nodes, { id: 'ghost', conceptId: 'missing', x: 0, y: 0, w: 10, h: 10, variant: 'box' as const, locked: false }] };
    const r = applyViewFilter(p, broken, {});
    expect(r.hiddenNodeCount).toBe(1);
    expect(r.hiddenNodes).toEqual([]);
  });
});
