import { describe, expect, it } from 'vitest';
import { STATE_MEMBERSHIP, STATE_MEMBERSHIP_NOTE, architectureStateMembers, compareStates, plateaus } from '@enterarch/analysis';
import { fixture, J, type Rel } from './fixtures.ts';

// Names are chosen so that name order differs from id order.
const project = fixture(
  [
    ['p2', 'plateau', 'Baseline'],
    ['p1', 'plateau', 'Target'],
    ['p3', 'plateau', 'Baseline'],
    ['a', 'application-component', 'Zeta'],
    ['b', 'application-component', 'Alpha'],
    ['c', 'application-component', 'Mu'],
    ['d', 'node', 'Delta'],
    ['g', 'goal', 'Not a plateau'],
    J('j'),
  ],
  [
    ['r1', 'composition', 'p2', 'a'],
    ['r2', 'aggregation', 'p2', 'b'],
    ['r3', 'composition', 'p1', 'b'],
    ['r4', 'aggregation', 'p1', 'c'],
    ['r5', 'aggregation', 'p1', 'b'], // duplicate membership
    ['r6', 'association', 'p2', 'd'], // not a membership type
    ['r7', 'aggregation', 'p2', 'p1'], // a plateau can be a member
    ['r8', 'aggregation', 'p1', 'p1'], // self-membership is ignored
    ['r9', 'serving', 'a', 'c'],
    ['r10', 'association', 'p2', 'j'],
  ],
);

describe('architecture states', () => {
  it('lists plateaus by name then id', () => {
    expect(plateaus(project)).toEqual(['p2', 'p3', 'p1']);
  });

  it('members are direct composition/aggregation targets of the plateau, sorted by name then id', () => {
    expect(STATE_MEMBERSHIP).toEqual(['composition', 'aggregation']);
    expect(STATE_MEMBERSHIP_NOTE).toMatch(/not transitive/);
    expect(architectureStateMembers(project, 'p2')).toEqual(['b', 'p1', 'a']);
    expect(architectureStateMembers(project, 'p1')).toEqual(['b', 'c']);
    expect(architectureStateMembers(project, 'p3')).toEqual([]);
    expect(architectureStateMembers(project, 'p2', ['association'])).toEqual(['d']); // junction excluded
    expect(architectureStateMembers(project, 'g')).toEqual([]);
    expect(architectureStateMembers(project, 'missing')).toEqual([]);
  });

  it('compares two states', () => {
    expect(compareStates(project, 'p2', 'p1')).toEqual({
      a: 'p2',
      b: 'p1',
      membership: ['composition', 'aggregation'],
      onlyA: ['p1', 'a'],
      onlyB: ['c'],
      both: ['b'],
      unknown: [],
    });
    expect(compareStates(project, 'p1', 'p1')).toMatchObject({ onlyA: [], onlyB: [], both: ['b', 'c'] });
  });

  it('reports ids that are not plateaus', () => {
    const r = compareStates(project, 'missing', 'g');
    expect(r).toMatchObject({ onlyA: [], onlyB: [], both: [], unknown: ['missing', 'g'] });
    expect(compareStates(project, 'x', 'x').unknown).toEqual(['x']);
    expect(compareStates(project, 'p1', 'x')).toMatchObject({ onlyA: ['b', 'c'], unknown: ['x'] });
  });

  it('does not depend on insertion order', () => {
    const reversed = fixture(
      [J('j'), ['g', 'goal', 'Not a plateau'], ['d', 'node', 'Delta'], ['c', 'application-component', 'Mu'], ['b', 'application-component', 'Alpha'], ['a', 'application-component', 'Zeta'], ['p3', 'plateau', 'Baseline'], ['p1', 'plateau', 'Target'], ['p2', 'plateau', 'Baseline']],
      Object.values(project.relationships)
        .reverse()
        .map((r): Rel => [r.id, r.type, r.source, r.target]),
    );
    expect(plateaus(reversed)).toEqual(plateaus(project));
    expect(compareStates(reversed, 'p2', 'p1')).toEqual(compareStates(project, 'p2', 'p1'));
  });
});
