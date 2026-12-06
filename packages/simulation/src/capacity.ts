import { JUNCTION_TYPE, type Project, type Relationship } from '@hexarch/archimate-core';
import { compareElementNames, compareIds } from '@hexarch/analysis';
import { csvField, provenanceLines } from './csv.ts';
import { describeDistribution, mean as distributionMean, sample } from './distributions.ts';
import { MinHeap, mulberry32 } from './random.ts';
import { checkDistribution, quantileSorted, sortedCopy, streamSeed } from './stats.ts';
import type { CapacityParams, CapacityRunRecord, Distribution, RunMeta, RunMetric, SimulationRun, Termination } from './types.ts';

/**
 * Capacity mode (PLAN.md 2.6): discrete-event queueing over an ordered chain of stations;
 * utilisation, backlog, latency, throughput and conservation. Every convention is returned in
 * `conventions` as a plain sentence; the important ones:
 * - Event order: (time, completions before arrivals, completions from the last station back to
 *   the first, request number, insertion number) — fully deterministic.
 * - Random streams derived from the seed (stats.ts `streamSeed`): stream 0 gives inter-arrival
 *   gaps; stream s + 1 gives the service times of station s, one draw per request arriving
 *   there (drawn on arrival, before the drop check, whatever the discipline).
 * - Per-request statistics count the cohort that arrived at the first station at or after the
 *   warm-up; time-weighted statistics integrate over [warm-up, end] and include everyone.
 */
/** Keeps the former product name, like ENGINE_VERSION in types.ts. */
export const CAPACITY_ENGINE_VERSION = 'enterarch-capacity-engine/0.1.0';

const DEFAULT_STEP = 1000;
const MAX_EVENTS_LIMIT = 10_000_000;
const MAX_SERVERS = 10_000;
const MAX_SERIES_POINTS = 10_000;
const DISCIPLINES = new Set(['fifo', 'lifo', 'shortest-first']);
const STREAM_ARRIVALS = 0;

const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const elementOf = (project: Project, id: unknown) =>
  typeof id === 'string' && Object.hasOwn(project.elements, id) ? project.elements[id] : undefined;
const nameOf = (project: Project, id: string) => `“${elementOf(project, id)?.name || id}”`;
const isWhole = (x: unknown, min: number, max = Infinity): x is number => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;
const fmt = (x: number) => String(Number(x.toPrecision(4)));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Fatal problems that prevent a run (empty when the parameters are usable). */
export function validateCapacityParams(project: Project, params: CapacityParams): string[] {
  try {
    return capacityProblems(project, params);
  } catch (e) {
    return [`Capacity parameters could not be read (${message(e)}).`];
  }
}

function capacityProblems(project: Project, params: CapacityParams): string[] {
  if (!isRecord(params)) return ['Capacity parameters are missing.'];
  const fatal: string[] = [];
  const stations: unknown = params.stations;
  if (!Array.isArray(stations)) fatal.push('Stations must be a list.');
  else if (stations.length === 0) fatal.push('Add at least one station (for example a process and the services, components and nodes that serve it).');
  else {
    stations.forEach((s: unknown, i) => {
      if (!isRecord(s)) {
        fatal.push(`Station ${i + 1} is not a valid entry.`);
        return;
      }
      const label = typeof s.elementId === 'string' && s.elementId ? `Station ${i + 1} (${nameOf(project, s.elementId)})` : `Station ${i + 1}`;
      if (typeof s.elementId !== 'string' || s.elementId === '') fatal.push(`${label}: element id is missing.`);
      if (!isWhole(s.servers, 1, MAX_SERVERS)) fatal.push(`${label}: servers must be a whole number from 1 to 10,000 (got ${String(s.servers)}).`);
      const problems = checkDistribution(s.service, `${label} service time`);
      fatal.push(...problems);
      if (problems.length === 0) {
        const d = s.service as Distribution;
        if ((d.kind === 'fixed' && d.value < 0) || ((d.kind === 'uniform' || d.kind === 'triangular') && d.min < 0)) {
          fatal.push(`${label} service time: must not be negative.`);
        }
      }
      if (typeof s.discipline !== 'string' || !DISCIPLINES.has(s.discipline)) {
        fatal.push(`${label}: discipline must be fifo, lifo or shortest-first (got ${String(s.discipline)}).`);
      }
      if (s.queueLimit !== undefined && !isWhole(s.queueLimit, 0)) fatal.push(`${label}: queue limit must be a whole number ≥ 0 (got ${String(s.queueLimit)}).`);
    });
  }

  const arrivals: unknown = params.arrivals;
  if (!isRecord(arrivals) || (arrivals.kind !== 'poisson' && arrivals.kind !== 'fixed-interval')) {
    fatal.push('Arrivals must be a Poisson process (with a rate) or a fixed interval.');
  } else if (arrivals.kind === 'poisson') {
    if (typeof arrivals.rate !== 'number' || !Number.isFinite(arrivals.rate) || arrivals.rate <= 0) {
      fatal.push(`Arrival rate must be a number greater than 0 (got ${String(arrivals.rate)}).`);
    }
  } else if (typeof arrivals.interval !== 'number' || !Number.isFinite(arrivals.interval) || arrivals.interval <= 0) {
    fatal.push(`Arrival interval must be a number greater than 0 (got ${String(arrivals.interval)}).`);
  }

  const maxTime: unknown = params.maxTime;
  const maxTimeOk = typeof maxTime === 'number' && Number.isFinite(maxTime) && maxTime > 0;
  if (!maxTimeOk) fatal.push(`Max time must be a number greater than 0 (got ${String(maxTime)}).`);
  const warmup: unknown = params.warmup;
  if (typeof warmup !== 'number' || !Number.isFinite(warmup) || warmup < 0 || (maxTimeOk && warmup >= (maxTime as number))) {
    fatal.push(`Warm-up must be a number from 0 up to, but not including, max time (got ${String(warmup)}).`);
  }
  if (!isWhole(params.maxEvents, 1, MAX_EVENTS_LIMIT)) fatal.push(`Max events must be a whole number from 1 to 10,000,000 (got ${String(params.maxEvents)}).`);
  if (typeof params.seed !== 'number' || !Number.isInteger(params.seed)) fatal.push(`Random seed must be an integer (got ${String(params.seed)}).`);
  if (!isWhole(params.seriesPoints, 2, MAX_SERIES_POINTS)) fatal.push(`Series points must be a whole number from 2 to 10,000 (got ${String(params.seriesPoints)}).`);
  if (typeof params.timeUnit !== 'string' || params.timeUnit.trim() === '') fatal.push('Give a time unit, e.g. min or h.');
  return fatal;
}

/** Sensible starting parameters for the project, using the current selection where relevant. */
export function defaultCapacityParams(project: Project, selection: string[]): CapacityParams {
  const first = selection.find((id) => {
    const el = elementOf(project, id);
    return el !== undefined && el.type !== JUNCTION_TYPE;
  });
  const chain = first === undefined ? [] : suggestStations(project, first);
  return {
    stations: chain.map((elementId) => ({ elementId, servers: 1, service: { kind: 'exponential', mean: 1 }, discipline: 'fifo' })),
    arrivals: { kind: 'poisson', rate: 0.5 },
    warmup: 0,
    maxTime: 1000,
    maxEvents: 200_000,
    seed: 1,
    timeUnit: 'min',
    seriesPoints: 100,
  };
}

const PROVIDER_TYPES = ['serving', 'realization', 'assignment'] as const;

/**
 * A deterministic station chain starting at `entryId`, following providers (serving/realization/assignment, reversed) one step at a time.
 *
 * From the current element, the next station is a source of a serving relationship that targets
 * it; when there is none, a source of a realization; then of an assignment. Several candidates
 * of the same type are ordered by element name, then id. Junctions are crossed: a junction that
 * is the source of such a relationship is replaced by the sources of relationships of the same
 * type that target the junction (recursively). Self-relationships are ignored. The chain stops
 * at `maxLength` elements, when no provider exists, or when the next provider is already in the
 * chain (cycle). An unknown or junction `entryId` gives an empty chain.
 */
export function suggestStations(project: Project, entryId: string, maxLength = 6): string[] {
  const isElement = (id: string) => Object.hasOwn(project.elements, id);
  const isJunction = (id: string) => isElement(id) && project.elements[id].type === JUNCTION_TYPE;
  if (!isElement(entryId) || isJunction(entryId) || !(maxLength >= 1)) return [];
  const incoming = new Map<string, Relationship[]>();
  for (const r of Object.values(project.relationships).sort((a, b) => compareIds(a.id, b.id))) {
    (incoming.get(r.target) ?? incoming.set(r.target, []).get(r.target)!).push(r);
  }
  const providers = (id: string, type: Relationship['type']): string[] => {
    const found = new Set<string>();
    const seen = new Set([id]);
    const queue = [id];
    for (let i = 0; i < queue.length; i++) {
      for (const r of incoming.get(queue[i]) ?? []) {
        if (r.type !== type || !isElement(r.source)) continue;
        if (isJunction(r.source)) {
          if (!seen.has(r.source)) {
            seen.add(r.source);
            queue.push(r.source);
          }
        } else if (r.source !== id) found.add(r.source);
      }
    }
    return [...found].sort((a, b) => compareElementNames(project, a, b));
  };
  const chain = [entryId];
  while (chain.length < maxLength) {
    const current = chain[chain.length - 1];
    let next: string | undefined;
    for (const type of PROVIDER_TYPES) {
      const candidates = providers(current, type);
      if (candidates.length > 0) {
        next = candidates[0];
        break;
      }
    }
    if (next === undefined || chain.includes(next)) break;
    chain.push(next);
  }
  return chain;
}

/* ───────────────────────────── engine ───────────────────────────── */

interface Request {
  id: number;
  /** Arrival time at the first station. */
  t0: number;
  /** Arrived at or after the warm-up: included in per-request statistics. */
  counted: boolean;
}

interface Job {
  req: Request;
  /** Time the request joined this station. */
  join: number;
  /** Service time at this station, drawn on arrival. */
  service: number;
  joinSeq: number;
}

interface Ev {
  time: number;
  /** 0 = service completion, 1 = arrival of a new request at the first station. */
  kind: 0 | 1;
  station: number;
  job: Job | null;
  seq: number;
}

interface WaitQueue {
  readonly size: number;
  push(job: Job): void;
  pop(): Job;
}

class FifoQueue implements WaitQueue {
  private items: Job[] = [];
  private head = 0;
  get size() {
    return this.items.length - this.head;
  }
  push(job: Job) {
    this.items.push(job);
  }
  pop(): Job {
    const job = this.items[this.head++];
    if (this.head > 1024 && this.head * 2 > this.items.length) {
      this.items = this.items.slice(this.head);
      this.head = 0;
    }
    return job;
  }
}

class LifoQueue implements WaitQueue {
  private items: Job[] = [];
  get size() {
    return this.items.length;
  }
  push(job: Job) {
    this.items.push(job);
  }
  pop(): Job {
    return this.items.pop()!;
  }
}

class ShortestFirstQueue implements WaitQueue {
  private heap = new MinHeap<Job>((a, b) => a.service - b.service || a.joinSeq - b.joinSeq);
  get size() {
    return this.heap.size;
  }
  push(job: Job) {
    this.heap.push(job);
  }
  pop(): Job {
    return this.heap.pop()!;
  }
}

interface Station {
  elementId: string;
  name: string;
  servers: number;
  service: Distribution;
  limit: number;
  rng: () => number;
  queue: WaitQueue;
  busy: number;
  /** Cohort counters (requests that arrived at the first station at or after the warm-up). */
  arrived: number;
  completed: number;
  dropped: number;
  waits: number[];
  countedWaiting: number;
  countedBusy: number;
  /** Time-window accumulators over [warm-up, end], all requests. */
  queueArea: number;
  busyArea: number;
  maxQueue: number;
  windowCompletions: number;
}

const compareEvents = (a: Ev, b: Ev): number =>
  a.time - b.time || a.kind - b.kind || b.station - a.station || (a.job && b.job ? a.job.req.id - b.job.req.id : 0) || a.seq - b.seq;

function conventionsFor(p: CapacityParams): string[] {
  const unit = p.timeUnit;
  const arrivals =
    p.arrivals.kind === 'poisson'
      ? `Requests arrive at the first station as a Poisson process with rate ${p.arrivals.rate} per ${unit}: exponential gaps with mean ${fmt(1 / p.arrivals.rate)} ${unit}, the first arrival one gap after time 0.`
      : `Requests arrive at the first station every ${p.arrivals.interval} ${unit}, starting at time 0.`;
  const out = [
    `${arrivals} No new request arrives at or after max time (${p.maxTime} ${unit}).`,
    'Each station has the given number of identical servers. A request that finds a free server starts service at once; otherwise it waits in the station queue. When a queue limit is set and that many requests are already waiting, the arriving request is dropped at that station and leaves the system.',
    'After service a request moves to the next station instantly (no transit time); after the last station it is complete.',
    'Disciplines are non-preemptive: fifo serves the request that joined the queue first, lifo the one that joined last, shortest-first the one with the smallest service time; ties go to the earlier joiner.',
    'A request’s service time at a station is drawn when it arrives there, before the drop check (a dropped request still uses its draw), for every discipline: shortest-first can see it, and runs that differ only in discipline get the same service times on the first station.',
    `Random numbers: separate mulberry32 streams derived from seed ${p.seed}; stream 0 gives the inter-arrival gaps and stream s gives the service times of station s (1-based), in order of arrival at that station.`,
    'Events at the same time: service completions first, from the last station back to the first (so freed capacity downstream is visible to requests moving on), then the new arrival; remaining ties by request number.',
    `The run processes events up to and including max time, or until ${p.maxEvents} events (arrivals plus service completions) have been processed; requests still waiting or in service then count as in the system.`,
    p.warmup > 0
      ? `Warm-up ${p.warmup} ${unit}: per-request statistics (arrived, completed, dropped, waits, latency and conservation) count only requests that arrived at the first station at or after the warm-up. Time-based statistics (utilization, mean and max queue, throughput) cover [warm-up, end] and include every request present then, including earlier arrivals.`
      : 'No warm-up: every request counts, and time-based statistics cover the whole run.',
    'Observed time = end − warm-up, where end is max time, or the time of the last processed event when the run stopped early. Utilization = busy server-time ÷ (servers × observed time); mean queue = time-average number of requests waiting (not in service); throughput = service completions in the observed time ÷ observed time.',
    'Wait = time from arriving at a station to starting service there (dropped requests have none); latency = time from arriving at the first station to leaving the last. p50 and p95 use linear interpolation between order statistics (Hyndman–Fan type 7).',
    `The series holds ${p.seriesPoints} evenly spaced points from 0 to max time (both included), each with the waiting requests and busy servers per station after all events at or before that time; it ends at the last processed event when the run stops early.`,
    'Offered load ρ = arrival rate × mean service time ÷ servers is computed per station with the external arrival rate, an upper bound when requests are dropped upstream.',
  ];
  if (p.stations.some((s) => s.service.kind === 'normal')) {
    out.push('Normal service times can be negative; negative draws are set to 0, which raises the mean service time slightly above the stated mean.');
  }
  return out;
}

export function createCapacityRun(project: Project, params: CapacityParams, meta: RunMeta): SimulationRun<CapacityRunRecord> {
  const now = meta.now ?? (() => new Date().toISOString());
  const startedAt = now();
  const id = meta.runId ?? `run-${globalThis.crypto.randomUUID()}`;
  const warnings: string[] = [];
  let conventions: string[] = [];
  let failure: string | undefined;
  let p: CapacityParams;
  try {
    p = structuredClone(params);
  } catch (e) {
    p = {} as CapacityParams;
    failure = `Capacity parameters could not be copied (${message(e)}).`;
  }
  if (failure === undefined && !isRecord(p)) {
    p = {} as CapacityParams;
    failure = 'Capacity parameters are missing.';
  }
  if (failure === undefined) {
    const fatal = validateCapacityParams(project, p);
    if (fatal.length > 0) failure = fatal.join(' ');
  }
  const ok = failure === undefined;

  const stations: Station[] = [];
  const heap = new MinHeap<Ev>(compareEvents);
  const series: CapacityRunRecord['series'] = [];
  const latencies: number[] = [];
  const arrivalsRng = mulberry32(streamSeed(ok ? p.seed : 0, STREAM_ARRIVALS));
  let seq = 0;
  let joinSeq = 0;
  let nextRequest = 1;
  let fixedK = 0;
  let processed = 0;
  let clock = 0;
  let endTime = 0;
  let nextPoint = 0;
  let sysArrived = 0;
  let sysCompleted = 0;
  let sysDropped = 0;
  let sysWindowCompletions = 0;
  let done = false;
  let cancelled = false;
  let termination: Termination | null = null;
  let finishedAt = '';

  const pointTime = (k: number) => (k === p.seriesPoints - 1 ? p.maxTime : (p.maxTime * k) / (p.seriesPoints - 1));

  const emitSeries = (t: number, inclusive: boolean) => {
    while (nextPoint < p.seriesPoints && (inclusive ? pointTime(nextPoint) <= t : pointTime(nextPoint) < t)) {
      series.push({ time: pointTime(nextPoint), queues: stations.map((s) => s.queue.size), busy: stations.map((s) => s.busy) });
      nextPoint++;
    }
  };

  /** Integrate time-weighted state over [clock, t] ∩ [warm-up, ∞) and move the clock to t. */
  const advance = (t: number) => {
    if (t > clock) {
      const from = Math.max(clock, p.warmup);
      if (t > from) {
        const dt = t - from;
        for (const s of stations) {
          s.queueArea += s.queue.size * dt;
          s.busyArea += s.busy * dt;
        }
      }
      clock = t;
    }
    if (t >= p.warmup) for (const s of stations) if (s.queue.size > s.maxQueue) s.maxQueue = s.queue.size;
  };

  const finish = (t: Termination | null) => {
    if (ok && (t === 'queue-empty' || t === 'time-limit')) {
      advance(p.maxTime);
      emitSeries(p.maxTime, true);
      endTime = p.maxTime;
    } else endTime = clock;
    done = true;
    termination = t;
    finishedAt = now();
  };

  const scheduleArrival = (t: number) => {
    if (t < p.maxTime) heap.push({ time: t, kind: 1, station: 0, job: null, seq: seq++ });
  };

  const drawService = (s: Station) => Math.max(0, sample(s.service, s.rng));

  const startService = (index: number, job: Job, t: number) => {
    const s = stations[index];
    s.busy++;
    if (job.req.counted) {
      s.countedBusy++;
      s.waits.push(t - job.join);
    }
    heap.push({ time: t + job.service, kind: 0, station: index, job, seq: seq++ });
  };

  const arriveAt = (index: number, req: Request, t: number) => {
    const s = stations[index];
    if (req.counted) s.arrived++;
    const job: Job = { req, join: t, service: drawService(s), joinSeq: joinSeq++ };
    if (s.busy < s.servers) startService(index, job, t);
    else if (s.queue.size >= s.limit) {
      if (req.counted) {
        s.dropped++;
        sysDropped++;
      }
    } else {
      s.queue.push(job);
      if (req.counted) s.countedWaiting++;
    }
  };

  const handle = (ev: Ev) => {
    const t = ev.time;
    if (ev.kind === 1) {
      const req: Request = { id: nextRequest++, t0: t, counted: t >= p.warmup };
      if (req.counted) sysArrived++;
      arriveAt(0, req, t);
      if (p.arrivals.kind === 'fixed-interval') scheduleArrival(++fixedK * p.arrivals.interval);
      else scheduleArrival(t + sample({ kind: 'exponential', mean: 1 / p.arrivals.rate }, arrivalsRng));
      return;
    }
    const index = ev.station;
    const s = stations[index];
    const req = ev.job!.req;
    s.busy--;
    if (t >= p.warmup) s.windowCompletions++;
    if (req.counted) {
      s.countedBusy--;
      s.completed++;
    }
    if (s.queue.size > 0) {
      const next = s.queue.pop();
      if (next.req.counted) s.countedWaiting--;
      startService(index, next, t);
    }
    if (index + 1 < stations.length) arriveAt(index + 1, req, t);
    else {
      if (t >= p.warmup) sysWindowCompletions++;
      if (req.counted) {
        sysCompleted++;
        latencies.push(t - req.t0);
      }
    }
  };

  const settle = () => {
    if (done) return;
    const next = heap.peek();
    if (!next) finish('queue-empty');
    else if (next.time > p.maxTime) finish('time-limit');
    else if (processed >= p.maxEvents) finish('event-limit');
  };

  // ── Initialise ──────────────────────────────────────────────────────────
  if (!ok) finish(null);
  else {
    const lambda = p.arrivals.kind === 'poisson' ? p.arrivals.rate : 1 / p.arrivals.interval;
    p.stations.forEach((spec, i) => {
      const el = elementOf(project, spec.elementId);
      const label = `Station ${i + 1} (${nameOf(project, spec.elementId)})`;
      if (!el) warnings.push(`Station ${i + 1} “${spec.elementId}” is not an element in this model; it is simulated under its id.`);
      else if (el.type === JUNCTION_TYPE) warnings.push(`${label} is a junction; junctions normally only connect relationships.`);
      if (spec.service.kind === 'normal' && !spec.service.nonNegative) {
        warnings.push(`${label}: service time ${describeDistribution(spec.service)} can be negative; negative draws are set to 0.`);
      }
      const rho = (lambda * distributionMean(spec.service)) / spec.servers;
      if (rho >= 1) {
        warnings.push(
          `${label}: offered load ρ = arrival rate × mean service time ÷ servers = ${fmt(rho)} ≥ 1; ` +
            (spec.queueLimit === undefined
              ? 'the queue is unstable and grows without bound, so waits and latency depend on max time.'
              : 'the station is overloaded and drops requests whenever its queue is full.'),
        );
      }
      const queue = spec.discipline === 'lifo' ? new LifoQueue() : spec.discipline === 'shortest-first' ? new ShortestFirstQueue() : new FifoQueue();
      stations.push({
        elementId: spec.elementId,
        name: el?.name ?? '',
        servers: spec.servers,
        service: spec.service,
        limit: spec.queueLimit ?? Infinity,
        rng: mulberry32(streamSeed(p.seed, i + 1)),
        queue,
        busy: 0,
        arrived: 0,
        completed: 0,
        dropped: 0,
        waits: [],
        countedWaiting: 0,
        countedBusy: 0,
        queueArea: 0,
        busyArea: 0,
        maxQueue: 0,
        windowCompletions: 0,
      });
    });
    conventions = conventionsFor(p);
    if (p.arrivals.kind === 'fixed-interval') scheduleArrival(0);
    else scheduleArrival(sample({ kind: 'exponential', mean: 1 / p.arrivals.rate }, arrivalsRng));
    if (heap.size === 0) warnings.push(`No request arrives before max time (${p.maxTime} ${p.timeUnit}).`);
    settle();
  }

  const step = (units = DEFAULT_STEP): number => {
    const limit = Math.max(0, Math.floor(units));
    let count = 0;
    while (count < limit && !done) {
      const ev = heap.pop()!;
      emitSeries(ev.time, false);
      advance(ev.time);
      processed++;
      handle(ev);
      count++;
      settle();
    }
    return count;
  };

  let cache: { processed: number; done: boolean; record: Omit<CapacityRunRecord, 'params' | 'series'> } | null = null;

  const compute = (): Omit<CapacityRunRecord, 'params' | 'series'> => {
    const end = done ? endTime : clock;
    const observed = ok ? Math.max(0, end - p.warmup) : 0;
    const unit = typeof p.timeUnit === 'string' ? p.timeUnit : '';
    const rows = stations.map((s) => {
      const waits = sortedCopy(s.waits);
      let waitSum = 0;
      for (const w of s.waits) waitSum += w;
      return {
        elementId: s.elementId,
        elementName: s.name,
        servers: s.servers,
        arrived: s.arrived,
        completed: s.completed,
        dropped: s.dropped,
        utilization: observed > 0 ? s.busyArea / (s.servers * observed) : 0,
        meanQueue: observed > 0 ? s.queueArea / observed : 0,
        maxQueue: s.maxQueue,
        meanWait: s.waits.length > 0 ? waitSum / s.waits.length : 0,
        p95Wait: quantileSorted(waits, 0.95),
        throughput: observed > 0 ? s.windowCompletions / observed : 0,
      };
    });
    const sortedLatency = sortedCopy(latencies);
    let latencySum = 0;
    for (const l of latencies) latencySum += l;
    const endToEnd = {
      completed: sysCompleted,
      meanLatency: latencies.length > 0 ? latencySum / latencies.length : 0,
      p50: quantileSorted(sortedLatency, 0.5),
      p95: quantileSorted(sortedLatency, 0.95),
      max: latencies.length > 0 ? sortedLatency[sortedLatency.length - 1] : 0,
    };
    // In-system count is an independent tally of where cohort requests are, not a difference.
    const inSystem = stations.reduce((sum, s) => sum + s.countedWaiting + s.countedBusy, 0);
    const conservation = { arrived: sysArrived, completed: sysCompleted, inSystem, dropped: sysDropped, holds: sysArrived === sysCompleted + inSystem + sysDropped };

    const allWarnings = [...warnings];
    if (done && ok && !cancelled) {
      if (termination === 'event-limit' && clock < p.maxTime) {
        allWarnings.push(
          `Stopped at the event limit (${p.maxEvents} events) at time ${fmt(clock)} ${unit}, before max time ${p.maxTime} ${unit}; statistics cover only [${p.warmup}, ${fmt(clock)}] ${unit}.`,
        );
      }
      if (sysArrived === 0) allWarnings.push('No request arrived at or after the warm-up, so per-request statistics are empty.');
      else if (sysCompleted === 0) allWarnings.push('No request that arrived after the warm-up completed every station; latency statistics are 0.');
    }
    if (ok && !conservation.holds) {
      allWarnings.push(`Conservation check failed: arrived ${sysArrived} ≠ completed ${sysCompleted} + in system ${inSystem} + dropped ${sysDropped}. This is an engine error.`);
    }
    const metrics: RunMetric[] = ok
      ? [
          { key: 'arrived', label: 'Requests arrived (after warm-up)', value: sysArrived, unit: 'requests' },
          { key: 'completed', label: 'Requests completed (after warm-up)', value: sysCompleted, unit: 'requests' },
          { key: 'in-system', label: 'Requests still in the system at the end', value: inSystem, unit: 'requests' },
          { key: 'dropped', label: 'Requests dropped at full queues', value: sysDropped, unit: 'requests' },
          { key: 'throughput', label: 'End-to-end throughput', value: observed > 0 ? sysWindowCompletions / observed : 0, unit: `requests/${unit}` },
          { key: 'mean-latency', label: 'Mean end-to-end latency', value: endToEnd.meanLatency, unit },
          { key: 'p95-latency', label: '95th percentile end-to-end latency', value: endToEnd.p95, unit },
          { key: 'max-utilization', label: 'Highest station utilization', value: rows.reduce((m, r) => Math.max(m, r.utilization), 0), unit: 'fraction' },
          { key: 'events', label: 'Events processed', value: processed, unit: 'events' },
          { key: 'simulated-time', label: 'Simulated time', value: end, unit },
        ]
      : [];
    return {
      id,
      mode: 'capacity',
      scenarioName: meta.scenarioName,
      projectId: project.id,
      projectName: project.name,
      modelRevision: project.revision,
      modelHash: meta.modelHash,
      edition: project.edition,
      rulesRevision: project.rulesRevision,
      engineVersion: CAPACITY_ENGINE_VERSION,
      seed: typeof p.seed === 'number' ? p.seed : 0,
      timeUnit: unit,
      clock: 'discrete-event',
      startedAt,
      finishedAt,
      status: failure !== undefined ? 'failed' : cancelled ? 'cancelled' : done ? 'completed' : 'running',
      termination,
      ...(failure !== undefined ? { failure } : {}),
      metrics,
      warnings: allWarnings,
      conventions: [...conventions],
      stations: rows,
      endToEnd,
      conservation,
    };
  };

  const result = (): CapacityRunRecord => {
    if (!cache || cache.processed !== processed || cache.done !== done) cache = { processed, done, record: compute() };
    const r = cache.record;
    return {
      ...r,
      metrics: r.metrics.map((m) => ({ ...m })),
      warnings: [...r.warnings],
      conventions: [...(r.conventions ?? [])],
      params: structuredClone(p),
      stations: r.stations.map((s) => ({ ...s })),
      endToEnd: { ...r.endToEnd },
      conservation: { ...r.conservation },
      series: series.map((pt) => ({ time: pt.time, queues: [...pt.queues], busy: [...pt.busy] })),
    };
  };

  return {
    get done() {
      return done;
    },
    step,
    runToEnd: () => {
      while (!done) step(100_000);
    },
    cancel: () => {
      if (done) return;
      cancelled = true;
      finish('cancelled');
    },
    progress: () => ({ processed, total: ok ? p.maxEvents : 0, time: clock }),
    result,
  };
}

/** Main result table as CSV, preceded by provenanceLines(run): one row per station. */
export function capacityRunToCsv(run: CapacityRunRecord): string {
  const unit = run.timeUnit;
  const p = run.params;
  const arrivals = p?.arrivals
    ? p.arrivals.kind === 'poisson'
      ? `Poisson, rate ${p.arrivals.rate} per ${unit}`
      : `every ${p.arrivals.interval} ${unit}`
    : '';
  const e = run.endToEnd;
  const c = run.conservation;
  const extra: [string, string | number][] = [
    ['arrivals', arrivals],
    ['warm-up', `${p?.warmup ?? 0} ${unit}`],
    ['max time', `${p?.maxTime ?? ''} ${unit}`],
    ['max events', p?.maxEvents ?? ''],
    ['end-to-end', `completed ${e.completed}, mean latency ${e.meanLatency} ${unit}, p50 ${e.p50} ${unit}, p95 ${e.p95} ${unit}, max ${e.max} ${unit}`],
    ['conservation', `arrived ${c.arrived} = completed ${c.completed} + in system ${c.inSystem} + dropped ${c.dropped} (${c.holds ? 'holds' : 'does not hold'})`],
  ];
  const header = [
    'station',
    'element_id',
    'element_name',
    'servers',
    'discipline',
    'queue_limit',
    'service_time',
    'arrived',
    'completed',
    'dropped',
    'utilization',
    'mean_queue',
    'max_queue',
    `mean_wait_${unit}`,
    `p95_wait_${unit}`,
    `throughput_per_${unit}`,
  ];
  const rows = run.stations.map((s, i) => {
    const spec = p?.stations?.[i];
    return [
      i + 1,
      s.elementId,
      s.elementName,
      s.servers,
      spec?.discipline ?? '',
      spec?.queueLimit ?? '',
      spec ? describeDistribution(spec.service) : '',
      s.arrived,
      s.completed,
      s.dropped,
      s.utilization,
      s.meanQueue,
      s.maxQueue,
      s.meanWait,
      s.p95Wait,
      s.throughput,
    ]
      .map(csvField)
      .join(',');
  });
  return [...provenanceLines(run, extra), header.map(csvField).join(','), ...rows].join('\n') + '\n';
}
