import { describe, expect, it } from 'vitest';
import {
  DEPENDENCY_POLICY,
  getPolicy,
  IMPACT_POLICY,
  POLICIES,
  reach,
  relationshipDirection,
} from '@enterarch/analysis';
import { fixture, J, type Rel } from './fixtures.ts';

const ids = (r: ReturnType<typeof reach>) => r.reached.map((x) => [x.elementId, x.depth]);

describe('policies', () => {
  it('exposes both labelled policies', () => {
    expect(POLICIES.map((p) => p.id)).toEqual(['enterarch-impact-v1', 'enterarch-structural-v1']);
    expect(getPolicy('enterarch-impact-v1')).toBe(IMPACT_POLICY);
    expect(getPolicy('nope')).toBeUndefined();
    expect(IMPACT_POLICY.description).toMatch(/EnterArch convention/);
    expect(IMPACT_POLICY.description).toMatch(/composition/);
  });

  it('encodes the impact convention', () => {
    const dir = (type: Rel[1], accessMode?: 'access' | 'read' | 'write' | 'readwrite') =>
      relationshipDirection(IMPACT_POLICY, {
        id: 'r', type, source: 'A', target: 'B', name: '', documentation: '', properties: [],
        provenance: { origin: 'user', createdAt: '' }, ...(accessMode ? { accessMode } : {}),
      });
    expect(['serving', 'realization', 'assignment', 'triggering', 'flow'].map((t) => dir(t as Rel[1]))).toEqual(
      Array(5).fill('forward'),
    );
    expect([dir('composition'), dir('aggregation')]).toEqual(['reverse', 'reverse']);
    expect([dir('access', 'read'), dir('access', 'write'), dir('access', 'readwrite'), dir('access', 'access'), dir('access')]).toEqual([
      'reverse', 'forward', 'both', 'reverse', 'reverse',
    ]);
    expect([dir('influence'), dir('specialization'), dir('association')]).toEqual(['none', 'none', 'none']);
  });
});

describe('reach', () => {
  const chain = fixture(['A', 'B', 'C'], [
    ['r1', 'serving', 'A', 'B'],
    ['r2', 'serving', 'B', 'C'],
  ]);

  it('chain: downstream with depths and supporting path', () => {
    const r = reach(chain, { seeds: ['A'], policy: IMPACT_POLICY });
    expect(ids(r)).toEqual([['B', 1], ['C', 2]]);
    expect(r.reached[1].path).toEqual([
      { relationshipId: 'r1', from: 'A', to: 'B', relationshipType: 'serving' },
      { relationshipId: 'r2', from: 'B', to: 'C', relationshipType: 'serving' },
    ]);
    expect(r.reached[1].seed).toBe('A');
    expect(r).toMatchObject({ policyId: 'enterarch-impact-v1', direction: 'downstream', cutoff: false, cycles: [] });
  });

  it('upstream follows the policy backwards', () => {
    const up = reach(chain, { seeds: ['C'], policy: IMPACT_POLICY, direction: 'upstream' });
    expect(ids(up)).toEqual([['B', 1], ['A', 2]]);
    expect(up.reached[1].path.map((s) => [s.from, s.to])).toEqual([['C', 'B'], ['B', 'A']]);
    expect(reach(chain, { seeds: ['C'], policy: IMPACT_POLICY }).reached).toEqual([]);
    expect(reach(chain, { seeds: ['A'], policy: IMPACT_POLICY, direction: 'upstream' }).reached).toEqual([]);
  });

  it('diamond: D reached once with a deterministic shortest path', () => {
    const d = fixture(['A', 'B', 'C', 'D'], [
      ['r-ab', 'serving', 'A', 'B'],
      ['r-ac', 'serving', 'A', 'C'],
      ['r-bd', 'serving', 'B', 'D'],
      ['r-cd', 'serving', 'C', 'D'],
    ]);
    const r = reach(d, { seeds: ['A'], policy: IMPACT_POLICY });
    expect(ids(r)).toEqual([['B', 1], ['C', 1], ['D', 2]]);
    expect(r.reached[2].path.map((s) => s.relationshipId)).toEqual(['r-ab', 'r-bd']);
    expect(r.cycles).toEqual([]);
  });

  it('cycle: terminates and reports the cycle once, rotation-normalised', () => {
    const c = fixture(['A', 'B', 'C'], [
      ['r1', 'triggering', 'B', 'C'],
      ['r2', 'triggering', 'C', 'A'],
      ['r3', 'triggering', 'A', 'B'],
    ]);
    const r = reach(c, { seeds: ['B'], policy: IMPACT_POLICY });
    expect(ids(r)).toEqual([['C', 1], ['A', 2]]);
    expect(r.cycles).toEqual([['A', 'B', 'C']]);
    expect(r.cyclesTruncated).toBe(false);
  });

  it('composition propagates part → whole (reverse)', () => {
    const p = fixture(['Whole', 'Part'], [['r1', 'composition', 'Whole', 'Part']]);
    expect(ids(reach(p, { seeds: ['Part'], policy: IMPACT_POLICY }))).toEqual([['Whole', 1]]);
    expect(reach(p, { seeds: ['Whole'], policy: IMPACT_POLICY }).reached).toEqual([]);
  });

  it('access: read flows data → reader, write flows writer → data, readwrite both', () => {
    const p = fixture(
      [['Reader', 'process'], ['Writer', 'process'], ['Both', 'process'], ['Data', 'data-object']],
      [
        ['r-read', 'access', 'Reader', 'Data', { accessMode: 'read' }],
        ['r-write', 'access', 'Writer', 'Data', { accessMode: 'write' }],
      ],
    );
    expect(ids(reach(p, { seeds: ['Data'], policy: IMPACT_POLICY }))).toEqual([['Reader', 1]]);
    expect(ids(reach(p, { seeds: ['Reader'], policy: IMPACT_POLICY }))).toEqual([]);
    expect(ids(reach(p, { seeds: ['Writer'], policy: IMPACT_POLICY }))).toEqual([['Data', 1], ['Reader', 2]]);

    const rw = fixture([['P', 'process'], ['D', 'data-object']], [['r', 'access', 'P', 'D', { accessMode: 'readwrite' }]]);
    expect(ids(reach(rw, { seeds: ['P'], policy: IMPACT_POLICY }))).toEqual([['D', 1]]);
    expect(ids(reach(rw, { seeds: ['D'], policy: IMPACT_POLICY }))).toEqual([['P', 1]]);
  });

  it('influence, association and specialization do not propagate impact', () => {
    const p = fixture(['A', 'B', 'C', 'D'], [
      ['r1', 'influence', 'A', 'B'],
      ['r2', 'association', 'A', 'C'],
      ['r3', 'specialization', 'A', 'D'],
    ]);
    expect(reach(p, { seeds: ['A'], policy: IMPACT_POLICY }).reached).toEqual([]);
  });

  it('junctions are pass-through: not reported, no extra depth, legs in the path', () => {
    const p = fixture(['A', J('J1'), J('J2'), 'B', 'C'], [
      ['r1', 'serving', 'A', 'J1'],
      ['r2', 'serving', 'J1', 'J2'],
      ['r3', 'serving', 'J2', 'B'],
      ['r4', 'serving', 'J1', 'C'],
    ]);
    const r = reach(p, { seeds: ['A'], policy: IMPACT_POLICY });
    expect(ids(r)).toEqual([['B', 1], ['C', 1]]);
    expect(r.reached[0].path.map((s) => s.relationshipId)).toEqual(['r1', 'r2', 'r3']);
    expect(reach(p, { seeds: ['A'], policy: IMPACT_POLICY, maxDepth: 1 }).cutoff).toBe(false);
  });

  it('maxDepth sets the cutoff flag only when unexplored elements remain', () => {
    const p = fixture(['A', 'B', 'C'], [
      ['r1', 'serving', 'A', 'B'],
      ['r2', 'serving', 'B', 'C'],
    ]);
    const cut = reach(p, { seeds: ['A'], policy: IMPACT_POLICY, maxDepth: 1 });
    expect(ids(cut)).toEqual([['B', 1]]);
    expect(cut).toMatchObject({ cutoff: true, maxDepth: 1 });
    expect(reach(p, { seeds: ['A'], policy: IMPACT_POLICY, maxDepth: 2 }).cutoff).toBe(false);
    expect(reach(p, { seeds: ['A'], policy: IMPACT_POLICY, maxDepth: 0 })).toMatchObject({ reached: [], cutoff: true });

    // A back edge to an already reached element is not a cutoff.
    const loop = fixture(['A', 'B'], [
      ['r1', 'triggering', 'A', 'B'],
      ['r2', 'triggering', 'B', 'A'],
    ]);
    const r = reach(loop, { seeds: ['A'], policy: IMPACT_POLICY, maxDepth: 1 });
    expect(r.cutoff).toBe(false);
    expect(r.cycles).toEqual([['A', 'B']]);
  });

  it('ignores unknown seeds, reports them, and de-duplicates seeds', () => {
    const r = reach(fixture(['A', 'B'], [['r1', 'serving', 'A', 'B']]), {
      seeds: ['A', 'ghost', 'A', 'r1'],
      policy: IMPACT_POLICY,
    });
    expect(r.seeds).toEqual(['A']);
    expect(r.unknownSeeds).toEqual(['ghost', 'r1']);
    expect(ids(r)).toEqual([['B', 1]]);
  });

  it('skips relationship-on-relationship and counts it', () => {
    const p = fixture(['A', 'B', ['G', 'grouping']], [
      ['r1', 'serving', 'A', 'B'],
      ['r2', 'aggregation', 'G', 'r1'],
      ['r3', 'association', 'G', 'r1'],
    ]);
    const r = reach(p, { seeds: ['A'], policy: IMPACT_POLICY });
    expect(r.skippedRelationships).toEqual(['r2']); // association is not eligible under the policy anyway
    expect(ids(r)).toEqual([['B', 1]]);
  });

  it('filters relationship types and honours the structural policy', () => {
    const p = fixture(['A', 'B', 'C'], [
      ['r1', 'serving', 'A', 'B'],
      ['r2', 'triggering', 'B', 'C'],
    ]);
    expect(ids(reach(p, { seeds: ['A'], policy: IMPACT_POLICY, relationshipTypes: ['serving'] }))).toEqual([['B', 1]]);
    expect(ids(reach(p, { seeds: ['A'], policy: DEPENDENCY_POLICY }))).toEqual([['B', 1]]);
    expect(reach(p, { seeds: ['A'], policy: DEPENDENCY_POLICY }).policyId).toBe('enterarch-structural-v1');
  });

  it('multi-seed results are independent of seed and insertion order', () => {
    const rels: Rel[] = [
      ['r-x', 'serving', 'S2', 'T'],
      ['r-y', 'serving', 'S1', 'T'],
      ['r-z', 'serving', 'T', 'U'],
    ];
    const p1 = fixture(['S1', 'S2', 'T', 'U'], rels);
    const p2 = fixture(['U', 'T', 'S2', 'S1'], [...rels].reverse());
    const r1 = reach(p1, { seeds: ['S1', 'S2'], policy: IMPACT_POLICY });
    const r2 = reach(p2, { seeds: ['S2', 'S1'], policy: IMPACT_POLICY });
    expect(r2.reached).toEqual(r1.reached);
    expect(r1.reached[0]).toMatchObject({ elementId: 'T', seed: 'S1' });
  });
});
