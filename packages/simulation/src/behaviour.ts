import { JUNCTION_TYPE, type Project } from '@enterarch/archimate-core';
import { compareElementNames, compareIds } from '@enterarch/analysis';
import { csvField, provenanceLines } from './csv.ts';
import { delayToDistribution, describeDistribution, sample } from './distributions.ts';
import { MinHeap, mulberry32 } from './random.ts';
import type {
  BehaviourEvent,
  BehaviourParams,
  BehaviourRunRecord,
  DelaySpec,
  RunMeta,
  RunMetric,
  SimulationRun,
  Termination,
} from './types.ts';

/**
 * Behaviour mode (PLAN.md 2.6): ordered event trace over triggering/flow relationships with
 * explicit split/join semantics. Every convention the engine applies is returned verbatim in
 * the record's `conventions` (see behaviourConventions); the short version:
 * - Queue order is (time, kind rank, elementId, relationshipId, insertion seq) with kind rank
 *   scheduled start < completion < token arrival. Adjacency is sorted by relationship id.
 * - Elements start an activation when their join condition is met, complete after their
 *   duration, then split tokens along eligible outgoing relationships. Junctions take no time.
 * - Random draws come from mulberry32(seed) in processing order (duration at start, exclusive
 *   choice at split, link delay per sent token in relationship-id order).
 * - No wall-clock reads except meta.now (startedAt / finishedAt).
 */
export const BEHAVIOUR_ENGINE_VERSION = 'enterarch-behaviour-engine/0.1.0';

type FlowType = 'triggering' | 'flow';
const FLOW_TYPES: readonly string[] = ['triggering', 'flow'];
const SPLITS: readonly string[] = ['all', 'first', 'exclusive-uniform'];
const JOINS: readonly string[] = ['all', 'any'];
const ZERO_DELAY: DelaySpec = { kind: 'fixed', value: 0 };

/** Own-property lookup, safe for ids such as "constructor" and for missing records. */
function own<T>(rec: Record<string, T> | undefined | null, key: string): T | undefined {
  return rec && typeof rec === 'object' && Object.hasOwn(rec, key) ? rec[key] : undefined;
}

function sortedKeys(rec: object | undefined | null): string[] {
  return rec && typeof rec === 'object' ? Object.keys(rec).sort(compareIds) : [];
}

const quoted = (ids: string[]) => ids.map((id) => `“${id}”`).join(', ');

interface FlowEdge {
  id: string;
  type: FlowType;
  from: string;
  to: string;
}

interface FlowGraph {
  /** Eligible relationships keyed by source, each list sorted by relationship id. */
  out: Map<string, FlowEdge[]>;
  /** The same relationships keyed by target, each list sorted by relationship id. */
  in: Map<string, FlowEdge[]>;
  /** Eligible-type relationships whose source or target is not an element (sorted). */
  skipped: string[];
}

function buildFlowGraph(project: Project, types: readonly string[]): FlowGraph {
  const allowed = new Set(types.filter((t) => FLOW_TYPES.includes(t)));
  const out = new Map<string, FlowEdge[]>();
  const inn = new Map<string, FlowEdge[]>();
  const skipped: string[] = [];
  const isElement = (id: string) => Object.hasOwn(project.elements, id);
  for (const key of Object.keys(project.relationships).sort(compareIds)) {
    const r = project.relationships[key];
    if (!allowed.has(r.type)) continue;
    if (!isElement(r.source) || !isElement(r.target)) {
      skipped.push(r.id);
      continue;
    }
    const edge: FlowEdge = { id: r.id, type: r.type as FlowType, from: r.source, to: r.target };
    (out.get(edge.from) ?? out.set(edge.from, []).get(edge.from)!).push(edge);
    (inn.get(edge.to) ?? inn.set(edge.to, []).get(edge.to)!).push(edge);
  }
  return { out, in: inn, skipped };
}

function delayProblems(spec: DelaySpec | undefined, label: string): string[] {
  if (!spec || typeof spec !== 'object') return [`${label} is missing.`];
  if (spec.kind === 'fixed') {
    if (!Number.isFinite(spec.value)) return [`${label} must be a finite number.`];
    return spec.value < 0 ? [`${label} must not be negative (got ${spec.value}).`] : [];
  }
  if (spec.kind === 'uniform') {
    if (!Number.isFinite(spec.min) || !Number.isFinite(spec.max)) return [`${label} must use finite numbers.`];
    const problems: string[] = [];
    if (spec.min < 0 || spec.max < 0) problems.push(`${label} must not be negative (got ${spec.min}–${spec.max}).`);
    if (spec.min > spec.max) problems.push(`${label}: min (${spec.min}) is greater than max (${spec.max}).`);
    return problems;
  }
  return [`${label} has an unknown kind.`];
}

function boundProblems(p: { maxTime: number; maxEvents: number; seed: number }): string[] {
  const problems: string[] = [];
  if (!(p.maxTime > 0)) problems.push(`Max time must be greater than 0 (got ${p.maxTime}).`);
  if (!(p.maxEvents > 0) || !Number.isInteger(p.maxEvents)) problems.push(`Max events must be a positive integer (got ${p.maxEvents}).`);
  if (!Number.isInteger(p.seed)) problems.push(`Random seed must be an integer (got ${p.seed}).`);
  return problems;
}

interface Checked {
  fatal: string[];
  /** Ignored ids and rules, found before the run starts. */
  warnings: string[];
  starts: { elementId: string; time: number }[];
  graph: FlowGraph;
}

function checkBehaviour(project: Project, p: BehaviourParams): Checked {
  const fatal: string[] = [];
  const warnings: string[] = [];
  const isElement = (id: string) => typeof id === 'string' && Object.hasOwn(project.elements, id);
  const isJunction = (id: string) => isElement(id) && project.elements[id].type === JUNCTION_TYPE;
  const junctionKind = (id: string) => project.elements[id].junctionType ?? 'and';

  // Starts
  const starts = Array.isArray(p.starts) ? p.starts : [];
  const usable: { elementId: string; time: number }[] = [];
  if (starts.length === 0) fatal.push('Add at least one start element.');
  for (const s of starts) {
    const id = s?.elementId;
    if (!Number.isFinite(s?.time) || s.time < 0) fatal.push(`Start “${id}” time must be a finite number ≥ 0 (got ${s?.time}).`);
    if (!isElement(id)) warnings.push(`Start “${id}” ignored: it is not an element in this model.`);
    else if (isJunction(id)) warnings.push(`Start “${id}” ignored: junctions only pass tokens on.`);
    else usable.push({ elementId: id, time: s.time });
  }
  if (starts.length > 0 && usable.length === 0) fatal.push('None of the start elements can start: use elements of this model that are not junctions.');

  // Relationship types
  const types = Array.isArray(p.relationshipTypes) ? p.relationshipTypes : [];
  if (types.length === 0) fatal.push('Choose at least one relationship type (triggering or flow) for tokens to travel along.');
  for (const t of types) if (!FLOW_TYPES.includes(t)) fatal.push(`Unknown relationship type “${t}”: tokens travel along triggering or flow relationships.`);
  const graph = buildFlowGraph(project, types);

  // Durations and delays
  fatal.push(...delayProblems(p.defaultDuration, 'Default duration'));
  for (const id of sortedKeys(p.durations)) {
    fatal.push(...delayProblems(p.durations[id], `Duration of “${id}”`));
    if (!isElement(id)) warnings.push(`Duration for “${id}” ignored: it is not an element in this model.`);
    else if (isJunction(id)) warnings.push(`Duration for junction “${id}” ignored: junctions take no time.`);
  }
  for (const type of sortedKeys(p.linkDelays)) {
    if (!FLOW_TYPES.includes(type)) fatal.push(`Link delay given for unknown relationship type “${type}”.`);
    else fatal.push(...delayProblems(p.linkDelays[type as FlowType], `Link delay for ${type}`));
  }

  // Split and join semantics
  if (!SPLITS.includes(p.defaultSplit)) fatal.push(`Default split must be all, first or exclusive-uniform (got “${p.defaultSplit}”).`);
  if (!JOINS.includes(p.defaultJoin)) fatal.push(`Default join must be all or any (got “${p.defaultJoin}”).`);
  for (const id of sortedKeys(p.branchRules)) {
    const rule = p.branchRules[id];
    const kind = rule?.kind;
    if (kind !== 'all' && kind !== 'first' && kind !== 'exclusive') {
      fatal.push(`Branch rule for “${id}” has an unknown kind.`);
      continue;
    }
    const weights = kind === 'exclusive' ? rule.weights : undefined;
    if (kind === 'exclusive') {
      if (!weights || typeof weights !== 'object') {
        fatal.push(`Branch rule for “${id}”: exclusive splits need weights per outgoing relationship.`);
        continue;
      }
      for (const rid of sortedKeys(weights)) {
        const w = weights[rid];
        if (!Number.isFinite(w) || w < 0) fatal.push(`Branch rule for “${id}”: the weight of “${rid}” must be a finite number ≥ 0 (got ${w}).`);
      }
    }
    if (!isElement(id)) {
      warnings.push(`Branch rule for “${id}” ignored: it is not an element in this model.`);
      continue;
    }
    const outs = graph.out.get(id) ?? [];
    if (outs.length < 2) {
      warnings.push(`Branch rule for “${id}” ignored: it has ${outs.length} eligible outgoing relationship(s), so there is nothing to split.`);
      continue;
    }
    if (weights) {
      const outIds = new Set(outs.map((e) => e.id));
      const foreign = sortedKeys(weights).filter((rid) => !outIds.has(rid));
      if (foreign.length > 0) warnings.push(`Branch rule for “${id}”: weights for ${quoted(foreign)} ignored (not eligible outgoing relationships of this element).`);
      const unweighted = outs.filter((e) => !Object.hasOwn(weights, e.id)).map((e) => e.id);
      if (unweighted.length > 0) warnings.push(`Branch rule for “${id}”: ${quoted(unweighted)} ha${unweighted.length === 1 ? 's' : 've'} no weight and ${unweighted.length === 1 ? 'is' : 'are'} never chosen.`);
      const total = outs.reduce((sum, e) => {
        const w = own(weights, e.id);
        return sum + (w !== undefined && Number.isFinite(w) && w > 0 ? w : 0);
      }, 0);
      if (!(total > 0)) fatal.push(`Branch rule for “${id}”: at least one eligible outgoing relationship needs a weight greater than 0.`);
    }
    if (isJunction(id) && junctionKind(id) === 'and' && kind !== 'all') {
      warnings.push(`Branch rule for AND junction “${id}” replaces its parallel split with “${kind}”.`);
    }
  }
  for (const id of sortedKeys(p.joinRules)) {
    const rule = p.joinRules[id];
    if (rule !== 'all' && rule !== 'any') {
      fatal.push(`Join rule for “${id}” must be all or any (got “${rule}”).`);
      continue;
    }
    if (!isElement(id)) {
      warnings.push(`Join rule for “${id}” ignored: it is not an element in this model.`);
      continue;
    }
    const ins = graph.in.get(id) ?? [];
    if (ins.length < 2) {
      warnings.push(`Join rule for “${id}” ignored: it has ${ins.length} eligible incoming relationship(s), so there is nothing to join.`);
      continue;
    }
    if (isJunction(id)) {
      const natural = junctionKind(id) === 'and' ? 'all' : 'any';
      if (rule !== natural) warnings.push(`Join rule for ${junctionKind(id).toUpperCase()} junction “${id}” replaces its “${natural}” join with “${rule}”.`);
    }
  }

  if (graph.skipped.length > 0) {
    warnings.push(`${graph.skipped.length} eligible relationship(s) attached to other relationships (or to missing concepts) were skipped: ${graph.skipped.join(', ')}.`);
  }
  fatal.push(...boundProblems(p));
  return { fatal, warnings, starts: usable, graph };
}

/** Fatal problems that prevent a run (empty when the parameters are usable). */
export function validateBehaviourParams(project: Project, params: BehaviourParams): string[] {
  return checkBehaviour(project, params).fatal;
}

/**
 * Sensible starting parameters for the project: the selected elements start at time 0;
 * without a usable selection, the elements that send along triggering/flow relationships but
 * receive none (events among them preferred) start.
 */
export function defaultBehaviourParams(project: Project, selection: string[]): BehaviourParams {
  const graph = buildFlowGraph(project, FLOW_TYPES);
  const isStartable = (id: string) => Object.hasOwn(project.elements, id) && project.elements[id].type !== JUNCTION_TYPE;
  const byName = (a: string, b: string) => compareElementNames(project, a, b);
  let starts = [...new Set(selection.filter(isStartable))].sort(byName);
  if (starts.length === 0) {
    const senders = [...graph.out.keys()].filter(isStartable);
    const sources = senders.filter((id) => !graph.in.has(id));
    const events = sources.filter((id) => /(^|-)event$/.test(project.elements[id].type));
    starts = (events.length > 0 ? events : sources.length > 0 ? sources : senders.sort(byName).slice(0, 1)).sort(byName);
  }
  return {
    starts: starts.map((elementId) => ({ elementId, time: 0 })),
    relationshipTypes: ['triggering', 'flow'],
    durations: {},
    defaultDuration: { kind: 'fixed', value: 1 },
    linkDelays: {},
    branchRules: {},
    defaultSplit: 'all',
    joinRules: {},
    defaultJoin: 'any',
    maxTime: 1000,
    maxEvents: 10_000,
    seed: 1,
    timeUnit: 'h',
  };
}

/* ───────────────────────────── Engine ───────────────────────────── */

type QueueKind = 'start' | 'complete' | 'arrive';

/** Equal-time rank: scheduled starts, then completions, then token arrivals. */
const RANK: Record<QueueKind, number> = { start: 0, complete: 1, arrive: 2 };

interface QueueItem {
  time: number;
  kind: QueueKind;
  elementId: string;
  /** '' when the item does not travel along a relationship. */
  relationshipId: string;
  fromElementId?: string;
  /** Activation instance (complete), token id (arrive) or 0 (initial start). */
  instance: number;
  seq: number;
}

const compareItems = (a: QueueItem, b: QueueItem): number =>
  a.time - b.time || RANK[a.kind] - RANK[b.kind] || compareIds(a.elementId, b.elementId) || compareIds(a.relationshipId, b.relationshipId) || a.seq - b.seq;

type SplitPlan = { kind: 'all' } | { kind: 'first' } | { kind: 'exclusive'; weights: number[]; total: number; uniform: boolean };

interface Cause {
  fromElementId?: string;
  relationshipId?: string;
  token?: number;
  note?: string;
}

interface ActivationRow {
  elementName: string;
  elementType: string;
  count: number;
  completed: number;
  firstStart: number;
  lastComplete: number | null;
}

function describeDelay(spec: DelaySpec | undefined): string {
  return spec && (spec.kind === 'fixed' || spec.kind === 'uniform') ? describeDistribution(delayToDistribution(spec)) : '?';
}

/** Plain-language statements of every convention the engine applies (shown next to outputs). */
function behaviourConventions(p: BehaviourParams): string[] {
  const unit = p.timeUnit;
  const types = (Array.isArray(p.relationshipTypes) ? p.relationshipTypes : []).filter((t) => FLOW_TYPES.includes(t));
  const delays = sortedKeys(p.linkDelays)
    .filter((t) => FLOW_TYPES.includes(t))
    .map((t) => `${t} ${describeDelay(p.linkDelays[t as FlowType])} ${unit}`);
  return [
    `Tokens travel from source to target along ${types.join(' and ') || 'no'} relationships between elements; other relationships are ignored.`,
    `An element starts an activation when its join condition is met, runs for its duration (its own duration, else the default ${describeDelay(p.defaultDuration)} ${unit}), then completes and sends tokens along its eligible outgoing relationships by its split rule. Activations of the same element may overlap: there is no queueing or capacity limit.`,
    `Split (more than one eligible outgoing relationship): the element’s branch rule, else “all” for AND junctions, else the default split “${p.defaultSplit}”. “all” sends a token along every relationship; “first” only along the first in relationship-id order; “exclusive” draws one relationship by weight (a relationship without a weight has weight 0); “exclusive-uniform” draws one with equal weights.`,
    `Join (more than one eligible incoming relationship): the element’s join rule, else “all” for AND junctions and “any” for OR junctions, else the default join “${p.defaultJoin}”. “any” starts an activation for every arriving token. “all” holds arriving tokens per incoming relationship (first in, first out; a second token on the same relationship waits for a later round) and starts one activation when every incoming relationship holds a token, consuming one token from each.`,
    'Junctions take no time and have no start or complete events: once their join condition is met they pass tokens on at the same time. They are not listed in activations. A token reaching a junction without eligible outgoing relationships is dropped.',
    `Link delays between sending and arrival: ${delays.length > 0 ? delays.join(', ') : 'none given'}; relationship types without a delay take 0.`,
    'Equal-time order: scheduled starts, then completions, then token arrivals; then element id, relationship id (code-unit order) and insertion order. Outgoing relationships are taken in relationship-id order.',
    `Random draws come from mulberry32(seed ${p.seed}) in event-processing order: one sampled duration when an activation starts; one draw per exclusive choice when a split is applied, followed by one sampled link delay per token sent (in relationship-id order). Fixed values use no draw.`,
    `Bounds: at most ${p.maxEvents} processed events (scheduled starts, completions and token arrivals) and no event later than ${p.maxTime} ${unit}. A “limit” trace event, at the time of the first event that was not processed, names that event; cycles end this way.`,
    'Trace instance numbers: the element’s activation counter (from 1) for start and complete; otherwise the token id (from 1, in send order). A “choose” event names the splitting element and the chosen relationship and carries the id of the token sent along it.',
    'Starts that are not elements of this model, or are junctions, are ignored with a warning.',
    'Activations are listed by first start time, then element id; count is the number of activations started.',
  ];
}

export function createBehaviourRun(project: Project, params: BehaviourParams, meta: RunMeta): SimulationRun<BehaviourRunRecord> {
  const now = meta.now ?? (() => new Date().toISOString());
  const startedAt = now();
  const id = meta.runId ?? `run-${globalThis.crypto.randomUUID()}`;
  const p: BehaviourParams = structuredClone(params);

  const trace: BehaviourEvent[] = [];
  const heap = new MinHeap<QueueItem>(compareItems);
  const rng = mulberry32(p.seed);
  const activations = new Map<string, ActivationRow>();
  /** 'all' joins: element → incoming relationship id → held token ids (FIFO). */
  const held = new Map<string, Map<string, number[]>>();
  const splitPlans = new Map<string, SplitPlan>();
  const defaultSplitUsed = new Set<string>();
  const defaultJoinUsed = new Set<string>();
  const deadEndJunctions = new Set<string>();
  let insertSeq = 0;
  let tokenSeq = 0;
  let tokensSent = 0;
  let processed = 0;
  let clock = 0;
  let done = false;
  let cancelled = false;
  let termination: Termination | null = null;
  let finishedAt = '';
  let failure: string | undefined;

  const checked = checkBehaviour(project, p);
  const graph = checked.graph;
  const isJunction = (elementId: string) => project.elements[elementId]?.type === JUNCTION_TYPE;
  const junctionKind = (elementId: string) => project.elements[elementId]?.junctionType ?? 'and';

  const finish = (t: Termination | null) => {
    done = true;
    termination = t;
    finishedAt = now();
  };

  const emit = (ev: Omit<BehaviourEvent, 'seq'>) => {
    const event: BehaviourEvent = {
      seq: trace.length,
      time: ev.time,
      kind: ev.kind,
      elementId: ev.elementId,
      ...(ev.fromElementId !== undefined ? { fromElementId: ev.fromElementId } : {}),
      ...(ev.relationshipId !== undefined && ev.relationshipId !== '' ? { relationshipId: ev.relationshipId } : {}),
      instance: ev.instance,
      ...(ev.note !== undefined ? { note: ev.note } : {}),
    };
    trace.push(event);
  };

  const push = (item: Omit<QueueItem, 'seq'>) => heap.push({ ...item, seq: insertSeq++ });

  const splitOf = (x: string, outs: FlowEdge[]): SplitPlan => {
    const cached = splitPlans.get(x);
    if (cached) return cached;
    let plan: SplitPlan;
    const rule = own(p.branchRules, x);
    if (rule?.kind === 'exclusive') {
      const weights = outs.map((e) => {
        const w = own(rule.weights, e.id);
        return w !== undefined && Number.isFinite(w) && w > 0 ? w : 0;
      });
      plan = { kind: 'exclusive', weights, total: weights.reduce((a, b) => a + b, 0), uniform: false };
    } else if (rule) {
      plan = { kind: rule.kind };
    } else if (isJunction(x) && junctionKind(x) === 'and') {
      plan = { kind: 'all' };
    } else {
      defaultSplitUsed.add(x);
      plan = p.defaultSplit === 'exclusive-uniform' ? { kind: 'exclusive', weights: outs.map(() => 1), total: outs.length, uniform: true } : { kind: p.defaultSplit };
    }
    splitPlans.set(x, plan);
    return plan;
  };

  const joinOf = (y: string): 'all' | 'any' => {
    if ((graph.in.get(y) ?? []).length < 2) return 'any';
    const rule = own(p.joinRules, y);
    if (rule) return rule;
    if (isJunction(y)) return junctionKind(y) === 'and' ? 'all' : 'any';
    defaultJoinUsed.add(y);
    return p.defaultJoin;
  };

  const send = (x: string, edge: FlowEdge, time: number) => {
    const token = ++tokenSeq;
    tokensSent++;
    const delay = sample(delayToDistribution(own(p.linkDelays, edge.type) ?? ZERO_DELAY), rng);
    emit({
      time,
      kind: 'send',
      elementId: edge.to,
      fromElementId: x,
      relationshipId: edge.id,
      instance: token,
      ...(delay !== 0 ? { note: `link delay ${delay}; arrives at ${time + delay}` } : {}),
    });
    push({ time: time + delay, kind: 'arrive', elementId: edge.to, relationshipId: edge.id, fromElementId: x, instance: token });
  };

  const choose = (x: string, edge: FlowEdge, time: number, note: string) => {
    emit({ time, kind: 'choose', elementId: x, relationshipId: edge.id, instance: tokenSeq + 1, note });
    send(x, edge, time);
  };

  const split = (x: string, time: number, cause: Cause) => {
    const outs = graph.out.get(x) ?? [];
    if (outs.length === 0) {
      if (isJunction(x)) {
        deadEndJunctions.add(x);
        emit({
          time,
          kind: 'drop',
          elementId: x,
          fromElementId: cause.fromElementId,
          relationshipId: cause.relationshipId,
          instance: cause.token ?? 0,
          note: 'junction has no eligible outgoing relationship',
        });
      }
      return;
    }
    if (outs.length === 1) {
      send(x, outs[0], time);
      return;
    }
    const plan = splitOf(x, outs);
    if (plan.kind === 'all') {
      for (const edge of outs) send(x, edge, time);
    } else if (plan.kind === 'first') {
      choose(x, outs[0], time, 'first eligible relationship in id order');
    } else {
      const u = rng() * plan.total;
      let pick = -1;
      let acc = 0;
      for (let i = 0; i < outs.length; i++) {
        if (plan.weights[i] <= 0) continue;
        acc += plan.weights[i];
        if (u < acc) {
          pick = i;
          break;
        }
      }
      if (pick < 0) pick = plan.weights.findLastIndex((w) => w > 0); // rounding guard
      const note = plan.uniform
        ? `exclusive split: 1 of ${outs.length} equally likely`
        : `exclusive split: weight ${plan.weights[pick]} of ${plan.total}`;
      choose(x, outs[pick], time, note);
    }
  };

  const activate = (x: string, time: number, cause: Cause) => {
    let row = activations.get(x);
    if (!row) {
      const el = project.elements[x];
      row = { elementName: el?.name ?? '', elementType: el?.type ?? '', count: 0, completed: 0, firstStart: time, lastComplete: null };
      activations.set(x, row);
    }
    const instance = ++row.count;
    emit({ time, kind: 'start', elementId: x, fromElementId: cause.fromElementId, relationshipId: cause.relationshipId, instance, note: cause.note });
    const spec = own(p.durations, x) ?? p.defaultDuration;
    const duration = sample(delayToDistribution(spec), rng);
    push({ time: time + duration, kind: 'complete', elementId: x, relationshipId: '', instance });
  };

  /** The join condition of `y` is met: junctions pass tokens on at once, elements start an activation. */
  const fire = (y: string, time: number, cause: Cause) => {
    if (isJunction(y)) split(y, time, cause);
    else activate(y, time, cause);
  };

  const arrive = (item: QueueItem) => {
    const y = item.elementId;
    const cause: Cause = { fromElementId: item.fromElementId, relationshipId: item.relationshipId, token: item.instance };
    if (joinOf(y) === 'any') {
      fire(y, item.time, cause);
      return;
    }
    const ins = graph.in.get(y) ?? [];
    const tokens = held.get(y) ?? new Map<string, number[]>();
    held.set(y, tokens);
    const queue = tokens.get(item.relationshipId) ?? [];
    queue.push(item.instance);
    tokens.set(item.relationshipId, queue);
    const missing = ins.filter((e) => (tokens.get(e.id)?.length ?? 0) === 0).map((e) => e.id);
    if (missing.length > 0) {
      emit({
        time: item.time,
        kind: 'wait',
        elementId: y,
        fromElementId: item.fromElementId,
        relationshipId: item.relationshipId,
        instance: item.instance,
        note: `join (all) waits for ${missing.join(', ')}`,
      });
      return;
    }
    const consumed = ins.map((e) => tokens.get(e.id)!.shift()!);
    fire(y, item.time, { ...cause, note: `join (all) complete: tokens ${consumed.join(', ')}` });
  };

  const processNext = () => {
    const item = heap.pop()!;
    processed++;
    clock = item.time;
    if (item.kind === 'start') {
      activate(item.elementId, item.time, { note: 'initial start' });
    } else if (item.kind === 'complete') {
      const row = activations.get(item.elementId)!;
      row.completed++;
      row.lastComplete = row.lastComplete === null ? item.time : Math.max(row.lastComplete, item.time);
      emit({ time: item.time, kind: 'complete', elementId: item.elementId, instance: item.instance });
      split(item.elementId, item.time, {});
    } else {
      arrive(item);
    }
  };

  const describeItem = (item: QueueItem) =>
    item.kind === 'arrive'
      ? `token ${item.instance} arriving at “${item.elementId}” along “${item.relationshipId}” at ${item.time}`
      : item.kind === 'complete'
        ? `completion ${item.instance} of “${item.elementId}” at ${item.time}`
        : `start of “${item.elementId}” at ${item.time}`;

  const emitLimit = (item: QueueItem, why: string) =>
    emit({
      time: item.time,
      kind: 'limit',
      elementId: item.elementId,
      fromElementId: item.fromElementId,
      relationshipId: item.relationshipId,
      instance: item.instance,
      note: `${why}; first unprocessed event: ${describeItem(item)}`,
    });

  const settle = () => {
    if (done) return;
    const next = heap.peek();
    if (!next) finish('queue-empty');
    else if (next.time > p.maxTime) {
      emitLimit(next, `max time ${p.maxTime} ${p.timeUnit} reached`);
      finish('time-limit');
    } else if (processed >= p.maxEvents) {
      emitLimit(next, `max events (${p.maxEvents}) reached`);
      finish('event-limit');
    }
  };

  // ── Initialise ──────────────────────────────────────────────────────────
  if (checked.fatal.length > 0) {
    failure = checked.fatal.join(' ');
    finish(null);
  } else {
    for (const s of checked.starts) push({ time: s.time, kind: 'start', elementId: s.elementId, relationshipId: '', instance: 0 });
    settle();
  }

  const step = (units = 1): number => {
    let n = 0;
    for (; n < units && !done; n++) {
      processNext();
      settle();
    }
    return n;
  };

  const label = (elementId: string) => {
    const name = project.elements[elementId]?.name;
    return name ? `“${name}” (${elementId})` : `“${elementId}”`;
  };
  const listed = (ids: Iterable<string>, max = 10) => {
    const sorted = [...ids].sort(compareIds);
    return sorted.slice(0, max).map(label).join(', ') + (sorted.length > max ? `, … (${sorted.length - max} more)` : '');
  };

  const runWarnings = (): string[] => {
    const out = [...checked.warnings];
    if (defaultSplitUsed.size > 0) {
      out.push(`Default split “${p.defaultSplit}” applied to ${defaultSplitUsed.size} element(s) with several eligible outgoing relationships and no branch rule: ${listed(defaultSplitUsed)}.`);
    }
    if (defaultJoinUsed.size > 0) {
      out.push(`Default join “${p.defaultJoin}” applied to ${defaultJoinUsed.size} element(s) with several eligible incoming relationships and no join rule: ${listed(defaultJoinUsed)}.`);
    }
    if (deadEndJunctions.size > 0) out.push(`Tokens were dropped at junction(s) without eligible outgoing relationships: ${listed(deadEndJunctions)}.`);
    if (done && failure === undefined) {
      const waiting: string[] = [];
      for (const y of [...held.keys()].sort(compareIds)) {
        const parts = [...held.get(y)!.entries()].filter(([, q]) => q.length > 0).sort(([a], [b]) => compareIds(a, b)).map(([rid, q]) => `${rid} ×${q.length}`);
        if (parts.length > 0) waiting.push(`${label(y)} holds ${parts.join(', ')}`);
      }
      if (waiting.length > 0) out.push(`Tokens were still waiting at “all” joins when the run ended: ${waiting.join('; ')}.`);
      if (termination === 'queue-empty') {
        const connected = new Set<string>();
        for (const edges of graph.out.values()) for (const e of edges) connected.add(e.from).add(e.to);
        const never = [...connected].filter((x) => !isJunction(x) && !activations.has(x));
        if (never.length > 0) out.push(`${never.length} element(s) on eligible relationships were never activated: ${listed(never)}.`);
      }
    }
    return out;
  };

  const result = (): BehaviourRunRecord => {
    const rows = [...activations.entries()]
      .sort(([a, ra], [b, rb]) => ra.firstStart - rb.firstStart || compareIds(a, b))
      .map(([elementId, r]) => ({
        elementId,
        elementName: r.elementName,
        elementType: r.elementType,
        count: r.count,
        firstStart: r.firstStart,
        lastComplete: r.lastComplete,
      }));
    return {
      id,
      mode: 'behaviour',
      scenarioName: meta.scenarioName,
      projectId: project.id,
      projectName: project.name,
      modelRevision: project.revision,
      modelHash: meta.modelHash,
      edition: project.edition,
      rulesRevision: project.rulesRevision,
      engineVersion: BEHAVIOUR_ENGINE_VERSION,
      seed: p.seed,
      timeUnit: p.timeUnit,
      clock: 'discrete-event',
      startedAt,
      finishedAt,
      status: failure !== undefined ? 'failed' : cancelled ? 'cancelled' : done ? 'completed' : 'running',
      termination,
      ...(failure !== undefined ? { failure } : {}),
      metrics: behaviourMetrics([...activations.values()], tokensSent, processed, clock, held, p.timeUnit),
      warnings: failure !== undefined ? [...checked.warnings] : runWarnings(),
      conventions: failure !== undefined ? [] : behaviourConventions(p),
      params: structuredClone(p),
      trace: trace.map((e) => ({ ...e })),
      activations: rows,
    };
  };

  return {
    get done() {
      return done;
    },
    step,
    runToEnd: () => {
      while (!done) step(1000);
    },
    cancel: () => {
      if (done) return;
      cancelled = true;
      finish('cancelled');
    },
    progress: () => ({ processed, total: p.maxEvents, time: clock }),
    result,
  };
}

function behaviourMetrics(
  rows: ActivationRow[],
  tokensSent: number,
  processed: number,
  clock: number,
  held: Map<string, Map<string, number[]>>,
  unit: string,
): RunMetric[] {
  const started = rows.reduce((sum, r) => sum + r.count, 0);
  const completed = rows.reduce((sum, r) => sum + r.completed, 0);
  const firstStart = rows.length > 0 ? Math.min(...rows.map((r) => r.firstStart)) : 0;
  const completions = rows.filter((r) => r.lastComplete !== null).map((r) => r.lastComplete!);
  const lastComplete = completions.length > 0 ? Math.max(...completions) : null;
  let waiting = 0;
  for (const byRel of held.values()) for (const q of byRel.values()) waiting += q.length;
  return [
    { key: 'events', label: 'Events processed', value: processed, unit: 'events' },
    { key: 'activations', label: 'Activations started', value: started, unit: 'activations' },
    { key: 'completions', label: 'Activations completed', value: completed, unit: 'activations' },
    { key: 'elements-activated', label: 'Elements activated', value: rows.length, unit: 'elements' },
    { key: 'tokens-sent', label: 'Tokens sent', value: tokensSent, unit: 'tokens' },
    { key: 'tokens-waiting', label: 'Tokens still waiting at joins', value: waiting, unit: 'tokens' },
    { key: 'makespan', label: 'First start to last completion', value: lastComplete === null ? 0 : lastComplete - firstStart, unit },
    { key: 'clock', label: 'Simulated time reached', value: clock, unit },
  ];
}

/** Ordered event trace as CSV, preceded by provenanceLines(run). */
export function behaviourRunToCsv(run: BehaviourRunRecord): string {
  const p = run.params;
  const extra: [string, string | number][] = [
    ['relationship types', (Array.isArray(p.relationshipTypes) ? p.relationshipTypes : []).join(' ')],
    ['starts', (Array.isArray(p.starts) ? p.starts : []).map((s) => `${s.elementId}@${s.time}`).join(' ')],
    ['default split', String(p.defaultSplit)],
    ['default join', String(p.defaultJoin)],
  ];
  // Names come from the activations captured at run time; elements never activated (e.g. junctions) have none.
  const names = new Map((Array.isArray(run.activations) ? run.activations : []).map((a) => [a.elementId, a.elementName]));
  const header = ['seq', `time_${run.timeUnit}`, 'kind', 'element_id', 'element_name', 'from_element_id', 'relationship_id', 'instance', 'note'];
  const rows = run.trace.map((e) => [e.seq, e.time, e.kind, e.elementId, names.get(e.elementId), e.fromElementId, e.relationshipId, e.instance, e.note].map(csvField).join(','));
  return [...provenanceLines(run, extra), header.map(csvField).join(','), ...rows].join('\n') + '\n';
}
