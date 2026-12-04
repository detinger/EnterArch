import { JUNCTION_TYPE, type Project } from '@enterarch/archimate-core';
import { buildPropagationGraph, compareIds, type PropagationGraph } from './graph.ts';
import { IMPACT_POLICY } from './policy.ts';

export interface DegreeRow {
  elementId: string;
  /** Model relationships (any type) whose target is this element. */
  inDegree: number;
  /** Model relationships (any type) whose source is this element. */
  outDegree: number;
  /** Size of this element's downstream impact set under IMPACT_POLICY (seed and junctions excluded). */
  downstreamReach: number;
}

export interface BottleneckRow extends DegreeRow {
  reason: string;
}

const GROUPING_TYPE = 'grouping';

/** Degree and downstream-reach per element (junctions excluded); sorted desc by downstreamReach, then elementId. */
export function degreeMetrics(project: Project): DegreeRow[] {
  const graph = buildPropagationGraph(project, IMPACT_POLICY);
  const inDeg = new Map<string, number>();
  const outDeg = new Map<string, number>();
  for (const r of Object.values(project.relationships)) {
    outDeg.set(r.source, (outDeg.get(r.source) ?? 0) + 1);
    inDeg.set(r.target, (inDeg.get(r.target) ?? 0) + 1);
  }
  const rows: DegreeRow[] = [];
  for (const el of Object.values(project.elements)) {
    if (el.type === JUNCTION_TYPE) continue;
    rows.push({
      elementId: el.id,
      inDegree: inDeg.get(el.id) ?? 0,
      outDegree: outDeg.get(el.id) ?? 0,
      downstreamReach: downstreamCount(graph, el.id),
    });
  }
  return rows.sort((a, b) => b.downstreamReach - a.downstreamReach || compareIds(a.elementId, b.elementId));
}

/**
 * Size of the unbounded downstream reach of one seed (seed and junctions excluded): the same
 * number as `reach(...).reached.length`, without building paths or the sorted result.
 */
function downstreamCount(graph: PropagationGraph, seed: string): number {
  const seen = new Set([seed]);
  const queue = [seed];
  let count = 0;
  for (let i = 0; i < queue.length; i++) {
    for (const e of graph.out.get(queue[i]) ?? []) {
      if (seen.has(e.to)) continue;
      seen.add(e.to);
      queue.push(e.to);
      if (!graph.isJunction(e.to)) count += 1;
    }
  }
  return count;
}

/** Elements (not junctions, not groupings) that take part in no relationship at all; sorted. */
export function orphans(project: Project): string[] {
  const linked = new Set<string>();
  for (const r of Object.values(project.relationships)) {
    linked.add(r.source);
    linked.add(r.target);
  }
  return Object.values(project.elements)
    .filter((el) => el.type !== JUNCTION_TYPE && el.type !== GROUPING_TYPE && !linked.has(el.id))
    .map((el) => el.id)
    .sort(compareIds);
}

/**
 * Candidate bottlenecks: the elements with the largest downstream impact set under
 * IMPACT_POLICY. A candidate is a prompt for review, not a finding about the real system.
 */
export function candidateBottlenecks(project: Project, topN = 5): BottleneckRow[] {
  return degreeMetrics(project)
    .filter((row) => row.downstreamReach > 0)
    .slice(0, Math.max(0, topN))
    .map((row) => ({
      ...row,
      reason: `affects ${row.downstreamReach} element${row.downstreamReach === 1 ? '' : 's'} under policy ${IMPACT_POLICY.id}`,
    }));
}
