import type { Project, RelationshipType } from '@enterarch/archimate-core';
import { buildPropagationGraph, compareIds, type PropagationGraph } from './graph.ts';
import type { TraversalPolicy } from './policy.ts';

/** One traversal step. `from` → `to` is the traversal order (for upstream, against the policy flow). */
export interface PathStep {
  relationshipId: string;
  from: string;
  to: string;
  relationshipType: RelationshipType;
}

export interface Reached {
  elementId: string;
  /** Number of non-junction hops from the nearest seed. */
  depth: number;
  /** One shortest supporting path from a seed, deterministic (junction legs included). */
  path: PathStep[];
  seed: string;
}

export interface ReachResult {
  policyId: string;
  direction: 'downstream' | 'upstream';
  /** Known seeds, de-duplicated, in input order. */
  seeds: string[];
  /** Seed ids that are not elements of the project; ignored. */
  unknownSeeds: string[];
  maxDepth: number | null;
  /** Excludes seeds and junctions; sorted by depth, then elementId. */
  reached: Reached[];
  /** Elementary cycles among the explored part of the graph, junctions omitted, rotated to start at the smallest id. */
  cycles: string[][];
  /** True when cycle enumeration stopped at its safety bound (see MAX_CYCLES). */
  cyclesTruncated: boolean;
  /** True if maxDepth stopped expansion while unexplored edges remained. */
  cutoff: boolean;
  skippedRelationships: string[];
}

export interface ReachOptions {
  seeds: string[];
  policy: TraversalPolicy;
  /** downstream follows the policy direction; upstream follows it backwards ("what could affect the seeds"). */
  direction?: 'downstream' | 'upstream';
  maxDepth?: number | null;
  relationshipTypes?: RelationshipType[];
}

/** Safety bounds for elementary-cycle enumeration (exponential in the worst case). */
export const MAX_CYCLES = 200;
const MAX_CYCLE_SEARCH_STEPS = 200_000;

export function reach(project: Project, opts: ReachOptions): ReachResult {
  const graph = buildPropagationGraph(project, opts.policy, opts.relationshipTypes);
  return reachOnGraph(project, graph, opts, true);
}

/** @internal Reach over a graph built once by the caller. */
export function reachOnGraph(
  project: Project,
  graph: PropagationGraph,
  opts: ReachOptions,
  withCycles: boolean,
): ReachResult {
  const direction = opts.direction ?? 'downstream';
  const maxDepth = opts.maxDepth ?? null;
  const seeds: string[] = [];
  const unknownSeeds: string[] = [];
  for (const id of opts.seeds) {
    const list = Object.hasOwn(project.elements, id) ? seeds : unknownSeeds;
    if (!list.includes(id)) list.push(id);
  }

  // Traversal steps from a node, sorted by relationship id (adjacency lists already are).
  const steps = (id: string): PathStep[] =>
    direction === 'downstream'
      ? (graph.out.get(id) ?? []).map((e) => ({ ...e }))
      : (graph.in.get(id) ?? []).map((e) => ({ ...e, from: e.to, to: e.from }));

  // Level-synchronous BFS. Entering a junction costs 0 depth (appended to the current
  // level), entering any other element costs 1 (next level), so first discovery is minimal.
  const dist = new Map<string, number>();
  const via = new Map<string, PathStep>();
  const seedOf = new Map<string, string>();
  const cutTargets = new Set<string>();
  let current = [...seeds].sort(compareIds);
  for (const s of current) {
    dist.set(s, 0);
    seedOf.set(s, s);
  }
  for (let d = 0; current.length > 0; d++) {
    const next: string[] = [];
    for (let i = 0; i < current.length; i++) {
      const u = current[i];
      for (const step of steps(u)) {
        const v = step.to;
        if (dist.has(v)) continue;
        const nd = graph.isJunction(v) ? d : d + 1;
        if (maxDepth !== null && nd > maxDepth) {
          cutTargets.add(v);
          continue;
        }
        dist.set(v, nd);
        via.set(v, step);
        seedOf.set(v, seedOf.get(u)!);
        (nd === d ? current : next).push(v);
      }
    }
    current = next;
  }

  const seedSet = new Set(seeds);
  const reached: Reached[] = [];
  for (const [id, depth] of dist) {
    if (seedSet.has(id) || graph.isJunction(id)) continue;
    const path: PathStep[] = [];
    for (let step = via.get(id); step; step = via.get(step.from)) path.unshift(step);
    reached.push({ elementId: id, depth, path, seed: seedOf.get(id)! });
  }
  reached.sort((a, b) => a.depth - b.depth || compareIds(a.elementId, b.elementId));

  const { cycles, truncated } = withCycles
    ? findCycles([...dist.keys()], (id) => steps(id).map((s) => s.to), graph.isJunction)
    : { cycles: [], truncated: false };

  return {
    policyId: opts.policy.id,
    direction,
    seeds,
    unknownSeeds,
    maxDepth,
    reached,
    cycles,
    cyclesTruncated: truncated,
    cutoff: [...cutTargets].some((v) => !dist.has(v)),
    skippedRelationships: graph.skippedRelationships,
  };
}

/**
 * Enumerate elementary cycles in the subgraph induced by `nodes`. Each cycle is found once,
 * from its smallest node, by a DFS restricted to larger nodes. Junctions are then removed
 * from the reported list, the cycle rotated to its smallest id and de-duplicated.
 */
function findCycles(
  nodes: string[],
  neighbours: (id: string) => string[],
  isJunction: (id: string) => boolean,
): { cycles: string[][]; truncated: boolean } {
  const inSub = new Set(nodes);
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n, [...new Set(neighbours(n).filter((m) => inSub.has(m)))].sort(compareIds));
  const found = new Map<string, string[]>();
  let budget = MAX_CYCLE_SEARCH_STEPS;
  let truncated = false;

  const record = (raw: string[]) => {
    const kept = raw.filter((id) => !isJunction(id));
    if (kept.length === 0) return;
    let start = 0;
    for (let i = 1; i < kept.length; i++) if (compareIds(kept[i], kept[start]) < 0) start = i;
    const cycle = [...kept.slice(start), ...kept.slice(0, start)];
    found.set(cycle.join('\u0000'), cycle);
  };

  for (const start of [...nodes].sort(compareIds)) {
    const path = [start];
    const onPath = new Set(path);
    const dfs = (u: string): void => {
      for (const v of adj.get(u) ?? []) {
        if (truncated) return;
        if (--budget < 0 || found.size >= MAX_CYCLES) {
          truncated = true;
          return;
        }
        if (v === start) record(path);
        else if (compareIds(v, start) > 0 && !onPath.has(v)) {
          path.push(v);
          onPath.add(v);
          dfs(v);
          path.pop();
          onPath.delete(v);
        }
      }
    };
    dfs(start);
    if (truncated) break;
  }
  const cycles = [...found.values()].sort(
    (a, b) => a.length - b.length || compareIds(a.join('\u0000'), b.join('\u0000')),
  );
  return { cycles, truncated };
}
