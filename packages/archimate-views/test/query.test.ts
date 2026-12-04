import { describe, expect, it } from 'vitest';
import { runQuery, sortInQueryOrder, QUERY_SEMANTICS } from '../src/index.ts';
import { library, mini, shuffled } from './fixture.ts';

const p = library();

describe('runQuery: selection (steps 1–3)', () => {
  it('empty query selects every non-junction element, plus junctions that join selected elements', () => {
    const r = runQuery(p, {});
    expect(r.elementIds).toHaveLength(42);
    expect(r.relationshipIds).toHaveLength(58);
    expect(r.inclusion['j-and']).toEqual({ reason: 'junction' });
    expect(Object.values(r.inclusion).filter((i) => i.reason === 'match')).toHaveLength(41);
    expect(QUERY_SEMANTICS).toMatch(/junctions/);
  });

  it('orders elements by domain band, aspect, name, then id, and uses the declared domain context', () => {
    const r = runQuery(p, { domains: ['business'] });
    expect(r.elementIds).toEqual([
      // active structure: Borrower, Front desk team, IT team, Member, Member portal
      'role-borrower', 'act-desk', 'act-it', 'act-member', 'bif-portal',
      // behaviour: Item overdue, Lend item, Lending service, Return item
      'evt-overdue', 'proc-lend', 'svc-lending', 'proc-return',
      'bo-loan', 'prod-membership',
      'j-and',
    ]);
    expect(r.relationshipIds).toEqual([...r.relationshipIds].sort());
    expect(r.warnings).toEqual([]);
  });

  it('useDomainContext: false keeps Common Domain instances out of the business domain', () => {
    const r = runQuery(p, { domains: ['business'], useDomainContext: false });
    expect(r.elementIds).toEqual(['act-desk', 'act-it', 'act-member', 'bif-portal', 'bo-loan', 'prod-membership']);
    const common = runQuery(p, { domains: ['common'], useDomainContext: false });
    expect(common.elementIds).toContain('proc-lend');
    expect(runQuery(p, { domains: ['common'] }).elementIds).toEqual(['proc-stocktake', 'loc-main']);
  });

  it('filters by aspect, element type, text and properties', () => {
    expect(runQuery(p, { aspects: ['passive-structure'], domains: ['application'] }).elementIds).toEqual(['do-loan']);
    expect(runQuery(p, { elementTypes: ['plateau'] }).elementIds).toEqual(['plat-base', 'plat-target']);
    // text: name, id or type name, case-insensitive
    expect(runQuery(p, { text: 'LOAN' }).elementIds).toEqual(['req-online', 'bo-loan', 'aif-api', 'svc-loans-api', 'fn-loans', 'do-loan']);
    expect(runQuery(p, { text: 'Device' }).elementIds).toEqual(['dev-kiosk']);
    expect(runQuery(p, { text: '  ' }).elementIds).toHaveLength(42);
    expect(runQuery(p, { properties: [{ key: 'cost', op: 'gt', value: '1000' }] }).elementIds).toEqual(['app-ils', 'app-portal']);
    expect(runQuery(p, { properties: [{ key: 'cost', op: 'exists' }, { key: 'cost', op: 'lt', value: '1000' }] }).elementIds).toEqual(['node-vm']);
  });

  it('an empty element list means no restriction', () => {
    expect(runQuery(p, { domains: [], aspects: [], elementTypes: [], properties: [] }).elementIds).toHaveLength(42);
  });

  it('warns about element types the edition does not know', () => {
    const r = runQuery(p, { elementTypes: ['capability', 'business-process'], expand: [{ relationshipTypes: ['serving'], direction: 'in', elementTypes: ['zzz'] }] });
    expect(r.warnings).toEqual(['Unknown element types in the query: business-process, zzz.']);
  });
});

describe('runQuery: architecture state (step 2)', () => {
  it('restricts candidates to the plateau and its members', () => {
    const r = runQuery(p, { architectureState: 'plat-base' });
    expect(r.elementIds).toEqual(['proc-lend', 'app-ils', 'node-vm', 'plat-base']);
    expect(r.relationshipIds).toEqual(['r-pb-ils', 'r-pb-lend', 'r-pb-vm']);
    expect(runQuery(p, { architectureState: 'plat-target', domains: ['application'] }).elementIds).toEqual(['app-ils', 'aif-api', 'app-portal']);
  });

  it('an unknown id or a non-plateau gives an empty result with a warning', () => {
    const unknown = runQuery(p, { architectureState: 'nope' });
    expect(unknown).toMatchObject({ elementIds: [], relationshipIds: [], inclusion: {}, unknownIds: ['nope'] });
    expect(unknown.warnings[0]).toMatch(/not in the model/);
    const wrong = runQuery(p, { architectureState: 'app-ils' });
    expect(wrong.elementIds).toEqual([]);
    expect(wrong.unknownIds).toEqual([]);
    expect(wrong.warnings).toEqual(['Architecture state “Integrated library system” (Application Component) is not a plateau; the view is empty.']);
  });
});

describe('runQuery: focus (step 4)', () => {
  it('keeps focus elements (depth 0) and matching elements within depth; reports unknown ids', () => {
    const r = runQuery(p, { focus: { elementIds: ['app-ils', 'ghost', 'app-ils'], direction: 'downstream', depth: 1 } });
    expect(r.inclusion).toEqual({
      'cap-catalogue': { reason: 'match', depth: 1 },
      'app-ils': { reason: 'focus', depth: 0 },
      'app-portal': { reason: 'match', depth: 1 },
      'fn-loans': { reason: 'match', depth: 1 },
      'plat-base': { reason: 'match', depth: 1 },
      'plat-target': { reason: 'match', depth: 1 },
    });
    expect(r.unknownIds).toEqual(['ghost']);
    expect(r.warnings).toContain('Focus element not in the model: ghost.');
    expect(r.warnings.some((w) => w.startsWith('Depth limit 1 reached downstream'))).toBe(true);
  });

  it('focus elements are included even when they do not match; reached elements must match', () => {
    const r = runQuery(p, { domains: ['implementation-migration'], focus: { elementIds: ['app-ils'], direction: 'downstream', depth: 1 } });
    expect(r.elementIds).toEqual(['app-ils', 'plat-base', 'plat-target']);
    expect(r.inclusion['app-ils']).toEqual({ reason: 'focus', depth: 0 });
  });

  it('depth 0 keeps only the focus; upstream follows the policy backwards', () => {
    expect(runQuery(p, { focus: { elementIds: ['app-ils'], direction: 'upstream', depth: 0 } }).elementIds).toEqual(['app-ils']);
    const up = runQuery(p, { focus: { elementIds: ['app-ils'], direction: 'upstream', depth: 1 } });
    expect(up.elementIds).toEqual(['app-ils', 'aif-api', 'app-portal', 'svc-hosting', 'art-ils']);
  });

  it("'both' is the union of downstream and upstream and keeps the smaller depth", () => {
    const ring = mini(['A', 'B', 'C', 'D'], [
      ['r1', 'serving', 'A', 'B'],
      ['r2', 'serving', 'B', 'C'],
      ['r3', 'serving', 'C', 'A'],
      ['r4', 'serving', 'D', 'C'],
    ]);
    const down = runQuery(ring, { focus: { elementIds: ['A'], direction: 'downstream', depth: 2 } });
    expect(down.inclusion).toEqual({ A: { reason: 'focus', depth: 0 }, B: { reason: 'match', depth: 1 }, C: { reason: 'match', depth: 2 } });
    const both = runQuery(ring, { focus: { elementIds: ['A'], direction: 'both', depth: 2 } });
    expect(both.inclusion).toEqual({
      A: { reason: 'focus', depth: 0 },
      B: { reason: 'match', depth: 1 },
      C: { reason: 'match', depth: 1 },
      D: { reason: 'match', depth: 2 },
    });
  });

  it('uses the named policy and falls back to the impact policy with a warning', () => {
    const structural = runQuery(p, { focus: { elementIds: ['proc-return'], direction: 'upstream', depth: 1, policyId: 'enterarch-structural-v1' } });
    expect(structural.elementIds).toEqual(['act-desk', 'proc-return']);
    const impact = runQuery(p, { focus: { elementIds: ['proc-return'], direction: 'upstream', depth: 1 } });
    expect(impact.elementIds).toEqual(['act-desk', 'evt-overdue', 'proc-return', 'bo-loan']);
    const unknown = runQuery(p, { focus: { elementIds: ['proc-return'], direction: 'upstream', depth: 1, policyId: 'nope' } });
    expect(unknown.elementIds).toEqual(impact.elementIds);
    expect(unknown.warnings[0]).toMatch(/Traversal policy “nope” is unknown/);
  });
});

describe('runQuery: expansions (step 5)', () => {
  it('adds one hop with the relationship it came through, and does not recurse', () => {
    const r = runQuery(p, { elementTypes: ['service'], expand: [{ relationshipTypes: ['serving'], direction: 'out' }] });
    expect(r.inclusion['proc-lend']).toEqual({ reason: 'expand', via: 'r-serve-api-lend' });
    expect(r.inclusion['role-borrower']).toEqual({ reason: 'expand', via: 'r-serve-lending-role' });
    expect(r.inclusion['app-ils']).toEqual({ reason: 'expand', via: 'r-serve-host-ils' });
    // app-ils serves app-portal, but expansions are evaluated against the step-4 selection only.
    expect(r.elementIds).not.toContain('app-portal');
  });

  it('every rule is evaluated against the step-4 selection, not against earlier expansions', () => {
    const r = runQuery(p, {
      elementTypes: ['service'],
      expand: [
        { relationshipTypes: ['serving'], direction: 'out' },
        { relationshipTypes: ['assignment'], direction: 'in' },
      ],
    });
    // act-desk is assigned to proc-lend (added by the first rule), not to a service: not added.
    expect(r.elementIds).not.toContain('act-desk');
    expect(r.inclusion['bif-portal']).toEqual({ reason: 'expand', via: 'r-assign-portal-svc' });
    expect(r.inclusion['node-vm']).toEqual({ reason: 'expand', via: 'r-assign-vm-host' });
  });

  it("direction 'in' and 'both', element-type restriction, and junction pass-through", () => {
    const r = runQuery(p, { elementTypes: ['service'], expand: [{ relationshipTypes: ['realization'], direction: 'in' }] });
    // proc-lend and proc-return realize the Lending service through the and-junction.
    expect(r.inclusion['proc-lend']).toEqual({ reason: 'expand', via: 'r-j1' });
    expect(r.inclusion['proc-return']).toEqual({ reason: 'expand', via: 'r-j2' });
    expect(r.inclusion['fn-loans']).toEqual({ reason: 'expand', via: 'r-real-fn-api' });
    expect(r.inclusion['j-and']).toEqual({ reason: 'junction' });
    expect(r.relationshipIds).toEqual(expect.arrayContaining(['r-j1', 'r-j2', 'r-j3']));
    const restricted = runQuery(p, { elementTypes: ['service'], expand: [{ relationshipTypes: ['assignment'], direction: 'in', elementTypes: ['business-interface'] }] });
    expect(restricted.elementIds.filter((id) => restricted.inclusion[id].reason === 'expand')).toEqual(['bif-portal']);
    const both = runQuery(p, { elementTypes: ['data-object'], expand: [{ relationshipTypes: ['realization', 'access'], direction: 'both' }] });
    expect(both.inclusion).toMatchObject({ 'fn-loans': { reason: 'expand', via: 'r-access-fn-do' }, 'bo-loan': { reason: 'expand', via: 'r-real-do-bo' } });
  });
});

describe('runQuery: relationships and junctions (steps 6–7)', () => {
  it('draws relationships between selected elements, restricted by relationshipTypes', () => {
    const all = runQuery(p, { domains: ['application'] });
    expect(all.relationshipIds).toEqual(['r-access-fn-do', 'r-assign-aif-api', 'r-assign-ils-fn', 'r-comp-ils-aif', 'r-real-fn-api', 'r-serve-ils-portal', 'r-serve-portal-ils']);
    expect(runQuery(p, { domains: ['application'], relationshipTypes: ['serving'] }).relationshipIds).toEqual(['r-serve-ils-portal', 'r-serve-portal-ils']);
    expect(runQuery(p, { domains: ['application'], relationshipTypes: [] }).relationshipIds).toEqual([]);
  });

  it('includes a junction only with a selected element on each side and an allowed type', () => {
    const one = runQuery(p, { elementTypes: ['process'] });
    expect(one.elementIds).not.toContain('j-and');
    const r = runQuery(p, { elementTypes: ['process', 'service'] });
    expect(r.inclusion['j-and']).toEqual({ reason: 'junction' });
    expect(runQuery(p, { elementTypes: ['process', 'service'], relationshipTypes: ['serving'] }).elementIds).not.toContain('j-and');
    const outOnly = runQuery(p, { elementTypes: ['service'] });
    expect(outOnly.elementIds).not.toContain('j-and');
  });
});

describe('runQuery: determinism', () => {
  const queries = [
    {},
    { domains: ['business' as const], expand: [{ relationshipTypes: ['serving' as const], direction: 'both' as const }] },
    { focus: { elementIds: ['svc-loans-api'], direction: 'both' as const, depth: 2 } },
    { architectureState: 'plat-target' },
  ];
  it('gives identical output on repeated calls and for any model insertion order', () => {
    for (const q of queries) {
      const a = runQuery(p, q);
      expect(runQuery(p, q)).toEqual(a);
      for (const seed of [1, 7, 42]) {
        const b = runQuery(library(seed), q);
        expect(JSON.stringify(b)).toBe(JSON.stringify(a));
      }
    }
  });

  it('sortInQueryOrder is independent of input order and de-duplicates', () => {
    const ids = Object.keys(p.elements);
    expect(sortInQueryOrder(p, shuffled([...ids, ...ids], 3))).toEqual(sortInQueryOrder(p, ids));
  });
});
