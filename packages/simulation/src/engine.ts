import { JUNCTION_TYPE, snapshotHash, type Project, type RelationshipType } from '@enterarch/archimate-core';
import { buildPropagationGraph, compareIds, getPolicy, type PropagationEdge, type PropagationGraph } from '@enterarch/analysis';
import { MinHeap, mulberry32 } from './random.ts';
import {
  ENGINE_VERSION,
  type AffectedRow,
  type ImpactRun,
  type ImpactScenarioParams,
  type RunMeta,
  type RunMetric,
  type ImpactRunRecord,
  type Termination,
  type TraceEvent,
} from './types.ts';
import { checkParams } from './validate.ts';

/**
 * Impact-propagation discrete-event engine (PLAN.md 2.6). Conventions:
 * - Queue order is (time, elementId, relationshipId ?? '', insertion seq): fully deterministic
 *   and independent of object-key order. Adjacency is sorted by relationship id.
 * - Each element settles at most once: the first arrival disrupts it (or is blocked if the
 *   element is resilient); later arrivals are dropped untraced, so cycles terminate.
 * - Junctions are pass-through: impact crosses them with no extra delay, using the delay of
 *   the first leg (the relationship leaving the disrupted element). They never appear in the
 *   trace or in `affected`.
 * - Random delays are drawn from mulberry32(params.seed), one draw per outgoing first-leg
 *   edge of each processed element, in queue-processing order then relationship-id order.
 * - maxEvents counts processed arrivals (disrupted + blocked); stale arrivals are not counted.
 * - No wall-clock reads except meta.now (startedAt / finishedAt).
 */

interface QueueItem {
  time: number;
  elementId: string;
  relationshipId?: string;
  fromElementId?: string;
  via?: string[];
  depth: number;
  seed: string;
  seq: number;
}

interface Target {
  to: string;
  via?: string[];
}

const compareItems = (a: QueueItem, b: QueueItem): number =>
  a.time - b.time ||
  compareIds(a.elementId, b.elementId) ||
  compareIds(a.relationshipId ?? '', b.relationshipId ?? '') ||
  a.seq - b.seq;

export function createImpactRun(project: Project, params: ImpactScenarioParams, meta: RunMeta): ImpactRun {
  const now = meta.now ?? (() => new Date().toISOString());
  const startedAt = now();
  const id = meta.runId ?? `run-${globalThis.crypto.randomUUID()}`;
  const p: ImpactScenarioParams = structuredClone(params);

  const trace: TraceEvent[] = [];
  const affected: AffectedRow[] = [];
  const warnings: string[] = [];
  const cycles = new Map<string, string[]>();
  const settled = new Map<string, 'disrupted' | 'blocked'>();
  const parent = new Map<string, string | undefined>();
  const heap = new MinHeap<QueueItem>(compareItems);
  const resilient = new Set(p.resilient ?? []);
  const rng = mulberry32(p.seed);
  const expansions = new Map<PropagationEdge, Target[]>();
  let insertSeq = 0;
  let processed = 0;
  let done = false;
  let cancelled = false;
  let termination: Termination | null = null;
  let finishedAt = '';
  let failure: string | undefined;
  let graph: PropagationGraph | undefined;

  const finish = (t: Termination | null) => {
    done = true;
    termination = t;
    finishedAt = now();
  };

  const emit = (ev: Omit<TraceEvent, 'seq'>, out: TraceEvent[]) => {
    const event = { seq: trace.length, ...ev } as TraceEvent;
    trace.push(event);
    out.push(event);
  };

  const sampleDelay = (type: RelationshipType): number => {
    const spec = p.delays?.[type];
    if (!spec) return 1;
    return spec.kind === 'fixed' ? spec.value : spec.min + (spec.max - spec.min) * rng();
  };

  /** Non-junction targets of a first-leg edge, crossing junction chains breadth-first. */
  const expand = (edge: PropagationEdge): Target[] => {
    const g = graph!;
    if (!g.isJunction(edge.to)) return [{ to: edge.to }];
    let targets = expansions.get(edge);
    if (targets) return targets;
    targets = [];
    const seenJunctions = new Set([edge.to]);
    const seenTargets = new Set<string>();
    const queue: [string, string[]][] = [[edge.to, [edge.relationshipId]]];
    for (let i = 0; i < queue.length; i++) {
      const [junction, chain] = queue[i];
      for (const e of g.out.get(junction) ?? []) {
        const via = [...chain, e.relationshipId];
        if (g.isJunction(e.to)) {
          if (!seenJunctions.has(e.to)) {
            seenJunctions.add(e.to);
            queue.push([e.to, via]);
          }
        } else if (!seenTargets.has(e.to)) {
          seenTargets.add(e.to);
          targets.push({ to: e.to, via });
        }
      }
    }
    expansions.set(edge, targets);
    return targets;
  };

  /** Record a cycle when `from` reaches an already-disrupted ancestor (or itself). */
  const noteCycle = (from: string, target: string) => {
    const chain = [from];
    for (let cur: string | undefined = from; cur !== target; ) {
      cur = parent.get(cur);
      if (cur === undefined) return; // converging paths, not a cycle
      chain.push(cur);
    }
    chain.reverse(); // target … from, in propagation order
    let start = 0;
    for (let i = 1; i < chain.length; i++) if (compareIds(chain[i], chain[start]) < 0) start = i;
    const cycle = [...chain.slice(start), ...chain.slice(0, start)];
    cycles.set(cycle.join('\u0000'), cycle);
  };

  const processNext = (out: TraceEvent[]) => {
    const item = heap.pop()!;
    const el = project.elements[item.elementId];
    const evidence = {
      time: item.time,
      elementId: item.elementId,
      ...(item.fromElementId !== undefined ? { fromElementId: item.fromElementId } : {}),
      ...(item.relationshipId !== undefined ? { relationshipId: item.relationshipId } : {}),
      ...(item.via ? { via: item.via } : {}),
      depth: item.depth,
    };
    processed++;
    if (resilient.has(item.elementId)) {
      settled.set(item.elementId, 'blocked');
      emit({ kind: 'blocked', ...evidence }, out);
      return;
    }
    settled.set(item.elementId, 'disrupted');
    parent.set(item.elementId, item.fromElementId);
    emit({ kind: 'disrupted', ...evidence }, out);
    const { time: firstTime, ...rest } = evidence;
    affected.push({ ...rest, elementName: el?.name ?? '', elementType: el?.type ?? '', firstTime, seed: item.seed });

    for (const edge of graph!.out.get(item.elementId) ?? []) {
      const arrival = item.time + sampleDelay(edge.relationshipType);
      for (const target of expand(edge)) {
        const state = settled.get(target.to);
        if (state) {
          if (state === 'disrupted') noteCycle(item.elementId, target.to);
          continue;
        }
        const scheduled = {
          elementId: target.to,
          fromElementId: item.elementId,
          relationshipId: edge.relationshipId,
          ...(target.via ? { via: target.via } : {}),
          depth: item.depth + 1,
        };
        heap.push({ ...scheduled, time: arrival, seed: item.seed, seq: insertSeq++ });
        emit({ kind: 'propagated', time: item.time, ...scheduled }, out);
      }
    }
  };

  /** Drop stale arrivals at the queue head, then decide whether the run has terminated. */
  const settle = () => {
    if (done) return;
    while (heap.size > 0 && settled.has(heap.peek()!.elementId)) heap.pop();
    const next = heap.peek();
    if (!next) finish('queue-empty');
    else if (next.time > p.maxTime) finish('time-limit');
    else if (processed >= p.maxEvents) finish('event-limit');
  };

  // ── Initialise ──────────────────────────────────────────────────────────
  const { fatal } = checkParams(project, p);
  const policy = getPolicy(p.policyId);
  if (fatal.length > 0 || !policy) {
    failure = fatal.join(' ');
    finish(null);
  } else {
    graph = buildPropagationGraph(project, policy);
    const seeds = p.seeds ?? [];
    for (const s of seeds) {
      const el = Object.hasOwn(project.elements, s.elementId) ? project.elements[s.elementId] : undefined;
      if (!el) warnings.push(`Unknown seed “${s.elementId}” ignored (not an element in this model).`);
      else if (el.type === JUNCTION_TYPE) warnings.push(`Seed “${s.elementId}” ignored: junctions only pass impact through.`);
      else {
        if (resilient.has(s.elementId)) warnings.push(`Seed “${s.elementId}” is marked resilient, so its disruption is blocked.`);
        heap.push({ time: s.time, elementId: s.elementId, depth: 0, seed: s.elementId, seq: insertSeq++ });
      }
    }
    if (heap.size === 0) warnings.push('No valid seeds; nothing was disrupted.');
    const unknownResilient = [...resilient].filter((r) => !Object.hasOwn(project.elements, r)).sort(compareIds);
    if (unknownResilient.length > 0) {
      warnings.push(`Resilient ids not found in this model were ignored: ${unknownResilient.join(', ')}.`);
    }
    const skipped = graph.skippedRelationships;
    if (skipped.length > 0) {
      warnings.push(
        `${skipped.length} relationship(s) attached to other relationships (or to missing concepts) were skipped by traversal: ${skipped.join(', ')}.`,
      );
    }
    settle();
  }

  const step = (maxEvents = 1): TraceEvent[] => {
    const out: TraceEvent[] = [];
    for (let i = 0; i < maxEvents && !done; i++) {
      processNext(out);
      settle();
    }
    return out;
  };

  const result = (): ImpactRunRecord => {
    const allWarnings = [...warnings];
    if (cycles.size > 0) {
      const shown = [...cycles.values()].slice(0, 3).map((c) => [...c, c[0]].join(' → '));
      allWarnings.push(
        `Propagation met ${cycles.size} cycle(s): ${shown.join('; ')}${cycles.size > 3 ? '; …' : ''}. ` +
          'Each element is disrupted at most once, so cycles terminate.',
      );
    }
    return {
      id,
      mode: 'impact-propagation',
      scenarioName: meta.scenarioName,
      projectId: project.id,
      projectName: project.name,
      modelRevision: project.revision,
      modelHash: meta.modelHash,
      edition: project.edition,
      rulesRevision: project.rulesRevision,
      engineVersion: ENGINE_VERSION,
      policyId: p.policyId,
      params: structuredClone(p),
      seed: p.seed,
      timeUnit: p.timeUnit,
      clock: 'discrete-event',
      startedAt,
      finishedAt,
      status: failure !== undefined ? 'failed' : cancelled ? 'cancelled' : done ? 'completed' : 'running',
      termination,
      ...(failure !== undefined ? { failure } : {}),
      trace: trace.map((e) => ({ ...e })),
      affected: affected.map((r) => ({ ...r })),
      metrics: computeMetrics(affected, trace, processed, p.timeUnit),
      warnings: allWarnings,
    };
  };

  return {
    get done() {
      return done;
    },
    step,
    runToEnd: () => {
      while (!done) step(1);
    },
    cancel: () => {
      if (done) return;
      cancelled = true;
      finish('cancelled');
    },
    result,
  };
}

/** Time to impact is measured from the start time of the seed whose chain reached the element. */
function computeMetrics(affected: AffectedRow[], trace: TraceEvent[], processed: number, unit: string): RunMetric[] {
  const seedStart = new Map(affected.filter((r) => r.elementId === r.seed).map((r) => [r.seed, r.firstTime]));
  const tti = (r: AffectedRow) => r.firstTime - (seedStart.get(r.seed) ?? r.firstTime);
  const propagated = affected.filter((r) => r.fromElementId !== undefined);
  const mean = propagated.length > 0 ? propagated.reduce((sum, r) => sum + tti(r), 0) / propagated.length : 0;
  return [
    { key: 'affected', label: 'Affected elements (including seeds)', value: affected.length, unit: 'elements' },
    { key: 'max-time-to-impact', label: 'Max time to impact', value: affected.reduce((m, r) => Math.max(m, tti(r)), 0), unit },
    { key: 'mean-time-to-impact', label: 'Mean time to impact (propagated elements)', value: mean, unit },
    { key: 'events', label: 'Events processed', value: processed, unit: 'events' },
    {
      key: 'blocked',
      label: 'Blocked by resilient elements',
      value: trace.filter((e) => e.kind === 'blocked').length,
      unit: 'elements',
    },
  ];
}

/** Compute the snapshot hash, then run the scenario to the end. */
export async function runImpactScenario(project: Project, params: ImpactScenarioParams, scenarioName: string): Promise<ImpactRunRecord> {
  const modelHash = await snapshotHash(project);
  const run = createImpactRun(project, params, { scenarioName, modelHash });
  run.runToEnd();
  return run.result();
}
