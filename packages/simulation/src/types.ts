import type { RelationshipType, SimulationMode } from '@hexarch/archimate-core';

export type { SimulationMode } from '@hexarch/archimate-core';

/** Engine ids keep the product's former name (EnterArch): stored runs are compared by them. */
export const ENGINE_VERSION = 'enterarch-impact-engine/0.1.0';

export type DelaySpec = { kind: 'fixed'; value: number } | { kind: 'uniform'; min: number; max: number };

export interface ImpactScenarioParams {
  seeds: { elementId: string; time: number }[];
  /** Traversal policy id from @hexarch/analysis POLICIES. */
  policyId: string;
  /** Delay per relationship type of the first leg; a missing type means fixed 1. */
  delays: Partial<Record<RelationshipType, DelaySpec>>;
  /** Resilient elements absorb an arriving impact ('blocked' event) and stop propagation. */
  resilient: string[];
  maxTime: number;
  maxEvents: number;
  /** Seed for mulberry32; random delays are drawn in queue-processing order. */
  seed: number;
  /** Display unit for all times, e.g. 'h'. */
  timeUnit: string;
}

export interface TraceEvent {
  /** Position in the trace (0-based). */
  seq: number;
  /**
   * 'disrupted' and 'blocked': arrival time at `elementId`.
   * 'propagated': departure time, i.e. when `fromElementId` scheduled the arrival at `elementId`.
   */
  time: number;
  /**
   * disrupted: `elementId` becomes disrupted (a seed, or by propagation from `fromElementId`).
   * propagated: a disrupted element scheduled impact along `relationshipId` towards a not-yet-settled `elementId`.
   * blocked: a resilient `elementId` absorbed the first arriving impact; nothing propagates from it.
   */
  kind: 'disrupted' | 'propagated' | 'blocked';
  elementId: string;
  fromElementId?: string;
  /** First-leg relationship (the one leaving `fromElementId`; it determines the delay). */
  relationshipId?: string;
  /** Full relationship chain when the impact crossed junctions (first leg … last leg). */
  via?: string[];
  depth: number;
}

/**
 * Why a run stopped. queue-empty: nothing left to process; time-limit / event-limit: a bound
 * was reached; sample-budget: Monte Carlo drew all samples; deadlock: migration work could not
 * proceed (cyclic or unsatisfiable prerequisites); cancelled: stopped by the user.
 */
export type Termination = 'queue-empty' | 'time-limit' | 'event-limit' | 'sample-budget' | 'deadlock' | 'cancelled';

export interface AffectedRow {
  elementId: string;
  /** Element name and type captured from the snapshot at run time. */
  elementName: string;
  elementType: string;
  firstTime: number;
  depth: number;
  fromElementId?: string;
  relationshipId?: string;
  via?: string[];
  seed: string;
}

export interface RunMetric {
  key: string;
  label: string;
  value: number;
  unit: string;
}

/** Fields every run record carries (PLAN.md 2.6, 3.3: provenance of each result). */
export interface RunProvenance {
  id: string;
  mode: SimulationMode;
  scenarioName: string;
  projectId: string;
  projectName: string;
  modelRevision: number;
  modelHash: string;
  edition: string;
  rulesRevision: string;
  engineVersion: string;
  seed: number;
  /** Display unit for times (impact, behaviour, migration, capacity) or the loss unit (risk) is in params. */
  timeUnit: string;
  clock: 'discrete-event' | 'monte-carlo';
  startedAt: string;
  finishedAt: string;
  status: 'running' | 'completed' | 'cancelled' | 'failed';
  termination: Termination | null;
  failure?: string;
  metrics: RunMetric[];
  warnings: string[];
  /** Plain-language statements of the semantics the engine applied; shown beside outputs (PLAN.md 2.6). */
  conventions?: string[];
}

/** Impact-propagation run record (the original record shape; older stored runs have no `conventions`). */
export interface ImpactRunRecord {
  id: string;
  mode: 'impact-propagation';
  scenarioName: string;
  projectId: string;
  projectName: string;
  modelRevision: number;
  modelHash: string;
  edition: string;
  rulesRevision: string;
  engineVersion: string;
  policyId: string;
  params: ImpactScenarioParams;
  seed: number;
  timeUnit: string;
  clock: 'discrete-event';
  startedAt: string;
  /** Empty string while the run is still in progress. */
  finishedAt: string;
  /** 'running' when result() is read before the run is done. */
  status: 'running' | 'completed' | 'cancelled' | 'failed';
  /** null while running, or when the run failed before it could start. */
  termination: Termination | null;
  failure?: string;
  trace: TraceEvent[];
  /** Disrupted elements including seeds (depth 0), in processing order (firstTime, then elementId). Junctions and blocked elements excluded. */
  affected: AffectedRow[];
  metrics: RunMetric[];
  warnings: string[];
  conventions?: string[];
}

export interface ImpactRun {
  readonly done: boolean;
  /** Process up to n queue events (default 1); returns the trace events they produced. */
  step(maxEvents?: number): TraceEvent[];
  runToEnd(): void;
  cancel(): void;
  /** Valid any time; status 'completed' only when done and not cancelled. */
  result(): ImpactRunRecord;
}

export interface RunMeta {
  scenarioName: string;
  modelHash: string;
  runId?: string;
  now?: () => string;
}

/* ════════════════════════ Phase 5 modes (PLAN.md 2.6) ════════════════════════ */

/** Sampling distributions. All sampling goes through distributions.ts with a mulberry32 stream. */
export type Distribution =
  | { kind: 'fixed'; value: number }
  | { kind: 'uniform'; min: number; max: number }
  | { kind: 'triangular'; min: number; mode: number; max: number }
  | { kind: 'normal'; mean: number; sd: number; /** Clamp negative draws to 0 (stated in conventions). */ nonNegative?: boolean }
  | { kind: 'lognormal'; mu: number; sigma: number }
  | { kind: 'exponential'; mean: number };

/** Common bounds for discrete-event modes. */
export interface EventBounds {
  maxTime: number;
  maxEvents: number;
  seed: number;
  timeUnit: string;
}

/** ── Behaviour: ordered event trace over triggering/flow relationships ── */
export type BranchRule =
  /** Every eligible outgoing relationship fires (parallel split). */
  | { kind: 'all' }
  /** Exactly one fires, drawn by weight (relationship id → weight ≥ 0; a missing weight counts as 0 with a warning; all-zero fails the run) from the seeded stream. */
  | { kind: 'exclusive'; weights: Record<string, number> }
  /** Exactly one fires: the first eligible outgoing relationship in relationship-id order. */
  | { kind: 'first' };

export interface BehaviourParams extends EventBounds {
  /** Initial activations (e.g. events or processes) and their start times. */
  starts: { elementId: string; time: number }[];
  /** Relationship types tokens travel along (source → target). */
  relationshipTypes: ('triggering' | 'flow')[];
  /** Activity duration per element; elements not listed use defaultDuration. Junctions take no time. */
  durations: Record<string, DelaySpec>;
  defaultDuration: DelaySpec;
  /** Delay on the relationship itself (default fixed 0). */
  linkDelays: Partial<Record<'triggering' | 'flow', DelaySpec>>;
  /** Split semantics per element or junction id with more than one eligible outgoing relationship. An explicit rule wins over a junction's kind (the run warns). */
  branchRules: Record<string, BranchRule>;
  /** Applied to splits without a rule; AND junctions without a rule split 'all'. Shown in conventions. */
  defaultSplit: 'all' | 'first' | 'exclusive-uniform';
  /** Join semantics per element or junction id with more than one eligible incoming relationship. 'all' holds tokens per incoming relationship (FIFO) and consumes one from each per activation. */
  joinRules: Record<string, 'all' | 'any'>;
  /** Applied to joins without a rule; AND junctions without a rule join 'all', OR junctions 'any'. */
  defaultJoin: 'any' | 'all';
}

export interface BehaviourEvent {
  seq: number;
  time: number;
  /**
   * start: an element begins an activation; complete: it finishes; send: a token leaves along
   * relationshipId towards elementId; wait: a join holds a token until its condition is met;
   * choose: an exclusive split (elementId) picked relationshipId; drop: a token reached a junction
   * with no eligible outgoing relationship; limit: a bound stopped processing (the event names the
   * first unprocessed event, at its time).
   */
  kind: 'start' | 'complete' | 'send' | 'wait' | 'choose' | 'drop' | 'limit';
  elementId: string;
  fromElementId?: string;
  relationshipId?: string;
  /** Activation counter of elementId (1-based) for start/complete; token id otherwise. */
  instance: number;
  note?: string;
}

export interface BehaviourRunRecord extends RunProvenance {
  mode: 'behaviour';
  clock: 'discrete-event';
  params: BehaviourParams;
  trace: BehaviourEvent[];
  /** Per element: how often it ran, first start and last completion (null when never completed). */
  activations: { elementId: string; elementName: string; elementType: string; count: number; firstStart: number; lastComplete: number | null }[];
}

/** ── Migration: plateaus, dated work packages, dependencies, transitions ── */
export interface MigrationParams extends EventBounds {
  /** Ordered plateaus, baseline first. Transitions are between consecutive plateaus. */
  plateaus: string[];
  /** Work package scheduling; packages not listed get duration 1 and no fixed start. */
  work: Record<string, { duration: number; /** Earliest allowed start (a date as a number in timeUnit). */ notBefore?: number; /** Fixed start; conflicts are reported if prerequisites end later. */ fixedStart?: number }>;
  /** Extra finish-to-start prerequisites (prerequisite → dependent), on top of triggering between work packages. */
  dependencies: { from: string; to: string }[];
  /**
   * Transition conditions per target plateau id: the work packages that must finish. When a
   * plateau is not listed, the default rule (documented in conventions) derives them from the model.
   */
  transitions: Record<string, { requires: string[] }>;
}

export interface MigrationConflict {
  kind: 'cycle' | 'fixed-start-before-prerequisite' | 'missing-work-package' | 'out-of-order' | 'unreachable-plateau' | 'no-requirements';
  message: string;
  ids: string[];
}

export interface MigrationRunRecord extends RunProvenance {
  mode: 'migration';
  clock: 'discrete-event';
  params: MigrationParams;
  schedule: { workPackageId: string; name: string; start: number | null; finish: number | null; prerequisites: string[]; critical: boolean }[];
  timeline: { plateauId: string; name: string; reachedAt: number | null; requires: string[]; blockedBy: string[] }[];
  conflicts: MigrationConflict[];
  trace: { seq: number; time: number; kind: 'start' | 'finish' | 'reach' | 'blocked'; elementId: string; note?: string }[];
}

/** ── Monte Carlo risk ── */
export interface RiskParams {
  /** Risk events: per-sample occurrence probability and the loss when it occurs. */
  risks: { elementId: string; probability: number; impact: Distribution }[];
  /**
   * independent: each risk occurs on its own draw.
   * propagate: an occurring risk also affects elements reached under policyId (direction
   * downstream, up to maxDepth); each affected element with an entry in `affectedImpact` adds
   * that loss once per sample.
   */
  dependence: { kind: 'independent' } | { kind: 'propagate'; policyId: string; maxDepth: number; affectedImpact: Record<string, Distribution> };
  samples: number;
  seed: number;
  /** Loss unit, e.g. "EUR" or "h". */
  unit: string;
  quantiles: number[];
  /** Thresholds for P(total loss > threshold); when empty the engine picks deterministic points. */
  thresholds: number[];
}

export interface RiskRunRecord extends RunProvenance {
  mode: 'monte-carlo-risk';
  clock: 'monte-carlo';
  params: RiskParams;
  samples: number;
  summary: { mean: number; sd: number; stdError: number; ci95: [number, number]; min: number; max: number; pAnyLoss: number };
  quantiles: { p: number; value: number }[];
  exceedance: { threshold: number; probability: number }[];
  /** Running mean with a 95% interval at increasing sample counts (convergence evidence). */
  convergence: { n: number; mean: number; low: number; high: number }[];
  histogram: { x0: number; x1: number; count: number }[];
  perElement: { elementId: string; elementName: string; occurrenceRate: number; meanLoss: number; share: number }[];
}

/** ── Capacity and resources ── */
export interface CapacityParams extends EventBounds {
  /** Ordered stations a request visits (e.g. process → application service → component → node). */
  stations: { elementId: string; servers: number; service: Distribution; discipline: 'fifo' | 'lifo' | 'shortest-first'; /** Max waiting requests; arrivals beyond it are dropped. */ queueLimit?: number }[];
  /** Arrival process at the first station. */
  arrivals: { kind: 'poisson'; rate: number } | { kind: 'fixed-interval'; interval: number };
  /** Statistics ignore requests that arrive before this time. */
  warmup: number;
  /** Number of points in the backlog time series. */
  seriesPoints: number;
}

export interface CapacityRunRecord extends RunProvenance {
  mode: 'capacity';
  clock: 'discrete-event';
  params: CapacityParams;
  stations: { elementId: string; elementName: string; servers: number; arrived: number; completed: number; dropped: number; utilization: number; meanQueue: number; maxQueue: number; meanWait: number; p95Wait: number; throughput: number }[];
  endToEnd: { completed: number; meanLatency: number; p50: number; p95: number; max: number };
  /** arrived = completed + inSystem + dropped must hold. */
  conservation: { arrived: number; completed: number; inSystem: number; dropped: number; holds: boolean };
  series: { time: number; queues: number[]; busy: number[] }[];
}

/** ── Union and generic run handle ── */
export type RunRecord = ImpactRunRecord | BehaviourRunRecord | MigrationRunRecord | RiskRunRecord | CapacityRunRecord;

export type ScenarioSpec =
  | { mode: 'impact-propagation'; params: ImpactScenarioParams }
  | { mode: 'behaviour'; params: BehaviourParams }
  | { mode: 'migration'; params: MigrationParams }
  | { mode: 'monte-carlo-risk'; params: RiskParams }
  | { mode: 'capacity'; params: CapacityParams };

export interface SimulationRun<R extends RunRecord = RunRecord> {
  readonly done: boolean;
  /** Process up to `units` work units (events or samples); returns how many were processed. */
  step(units?: number): number;
  runToEnd(): void;
  cancel(): void;
  progress(): { processed: number; total?: number; time?: number };
  result(): R;
}
