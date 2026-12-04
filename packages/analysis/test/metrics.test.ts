import { describe, expect, it } from 'vitest';
import { candidateBottlenecks, degreeMetrics, orphans } from '@enterarch/analysis';
import { fixture, J } from './fixtures.ts';

const project = fixture(['A', 'B', 'C', 'D', 'Lonely', J('J1'), ['G', 'grouping'], ['Z-orphan', 'node']], [
  ['r1', 'serving', 'A', 'B'],
  ['r2', 'serving', 'B', 'J1'],
  ['r3', 'serving', 'J1', 'C'],
  ['r4', 'serving', 'J1', 'D'],
]);

describe('metrics', () => {
  it('orphans excludes junctions and groupings and is sorted', () => {
    expect(orphans(project)).toEqual(['Lonely', 'Z-orphan']);
  });

  it('degreeMetrics counts model degrees and downstream reach, junctions excluded', () => {
    const rows = degreeMetrics(project);
    expect(rows.find((r) => r.elementId === 'J1')).toBeUndefined();
    expect(rows.slice(0, 3)).toEqual([
      { elementId: 'A', inDegree: 0, outDegree: 1, downstreamReach: 3 },
      { elementId: 'B', inDegree: 1, outDegree: 1, downstreamReach: 2 },
      { elementId: 'C', inDegree: 1, outDegree: 0, downstreamReach: 0 },
    ]);
    expect(rows.map((r) => r.elementId)).toEqual(['A', 'B', 'C', 'D', 'G', 'Lonely', 'Z-orphan']);
  });

  it('candidateBottlenecks ranks by downstream reach with an explanatory reason', () => {
    const top = candidateBottlenecks(project);
    expect(top.map((r) => r.elementId)).toEqual(['A', 'B']);
    expect(top[0].reason).toBe('affects 3 elements under policy enterarch-impact-v1');
    expect(candidateBottlenecks(project, 1)).toHaveLength(1);
    expect(candidateBottlenecks(fixture(['A', 'B'], [['r', 'serving', 'A', 'B']]))[0].reason).toBe(
      'affects 1 element under policy enterarch-impact-v1',
    );
  });
});
