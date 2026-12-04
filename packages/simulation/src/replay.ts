import { MODE_LABELS } from './labels.ts';
import type { BehaviourRunRecord, ImpactRunRecord, MigrationRunRecord, RunRecord, SimulationMode } from './types.ts';

/**
 * Replay of a stored run on a view (PLAN.md 2.6, 2.9). The times at which the run's state
 * changes, and the overlay marks at each of them. Studio's result pages and the offline
 * viewer both use this module, so both show the same replay. It imports no engine code.
 *
 * Mark colours are CSS custom properties from @enterarch/ui. The overlay is simulation
 * output, not ArchiMate notation.
 */

export { MODE_LABELS };

export interface ReplayMark {
  color: string;
  label?: string;
}

export interface ReplayLegendItem {
  label: string;
  color: string;
}

export interface RunReplay {
  /** Distinct times at which the state changes, ascending. */
  times: number[];
  unit: string;
  legend: ReplayLegendItem[];
  /** Concepts the run starts from, used to choose a view that shows them. */
  focusIds: string[];
  marksAt(t: number): Map<string, ReplayMark>;
  statusAt(t: number): string;
}

const SEED = 'var(--error)';
const ACTIVE = 'var(--accent)';
const DONE = 'var(--chart-1)';
const REACHED = 'var(--success)';

/** Modes with a time sequence to replay. Risk and capacity runs are sampled summaries. */
export const REPLAY_MODES: readonly SimulationMode[] = ['impact-propagation', 'behaviour', 'migration'];

const distinctTimes = (events: readonly { time: number }[]) => [...new Set(events.map((e) => e.time))].sort((a, b) => a - b);

function impactReplay(run: ImpactRunRecord): RunReplay {
  return {
    times: distinctTimes(run.trace.filter((e) => e.kind !== 'propagated')),
    unit: run.timeUnit,
    legend: [
      { label: 'Seed', color: SEED },
      { label: 'Disrupted by time t', color: ACTIVE },
      { label: 'Resilient (blocked)', color: REACHED },
    ],
    focusIds: run.params.seeds.map((s) => s.elementId),
    marksAt(t) {
      const m = new Map<string, ReplayMark>();
      for (const e of run.trace) {
        if (e.time > t) break;
        if (e.kind === 'disrupted') {
          m.set(e.elementId, { color: e.depth === 0 ? SEED : ACTIVE, label: `t=${formatTime(e.time)}` });
          for (const r of e.via ?? (e.relationshipId ? [e.relationshipId] : [])) m.set(r, { color: ACTIVE });
        } else if (e.kind === 'blocked') m.set(e.elementId, { color: REACHED, label: 'blocked' });
      }
      return m;
    },
    statusAt(t) {
      return `${run.affected.filter((a) => a.firstTime <= t).length} of ${run.affected.length} disrupted`;
    },
  };
}

export interface ActivationInterval {
  elementId: string;
  instance: number;
  start: number;
  end: number | null;
}

/** Start and complete pairs per element activation, in start order. */
export function activationIntervals(run: BehaviourRunRecord): ActivationInterval[] {
  const open = new Map<string, ActivationInterval>();
  const out: ActivationInterval[] = [];
  for (const e of run.trace) {
    const key = `${e.elementId}#${e.instance}`;
    if (e.kind === 'start') {
      const iv: ActivationInterval = { elementId: e.elementId, instance: e.instance, start: e.time, end: null };
      open.set(key, iv);
      out.push(iv);
    } else if (e.kind === 'complete') {
      const iv = open.get(key);
      if (iv) iv.end = e.time;
    }
  }
  return out;
}

function behaviourReplay(run: BehaviourRunRecord): RunReplay {
  const intervals = activationIntervals(run);
  return {
    times: distinctTimes(run.trace),
    unit: run.timeUnit,
    legend: [
      { label: 'Active at time t', color: ACTIVE },
      { label: 'Completed by time t', color: DONE },
    ],
    focusIds: run.params.starts.map((s) => s.elementId),
    marksAt(t) {
      const active = new Set<string>();
      const done = new Map<string, number>();
      for (const iv of intervals) {
        if (iv.start > t) continue;
        if (iv.end === null || iv.end > t) active.add(iv.elementId);
        else done.set(iv.elementId, (done.get(iv.elementId) ?? 0) + 1);
      }
      const m = new Map<string, ReplayMark>();
      for (const [id, n] of done) m.set(id, { color: DONE, label: `done ×${n}` });
      for (const id of active) m.set(id, { color: ACTIVE, label: 'active' });
      for (const e of run.trace) {
        if (e.time > t) break;
        if (e.kind === 'send' && e.relationshipId) m.set(e.relationshipId, { color: DONE });
      }
      return m;
    },
    statusAt(t) {
      let active = 0;
      let done = 0;
      for (const iv of intervals) {
        if (iv.start > t) continue;
        if (iv.end === null || iv.end > t) active += 1;
        else done += 1;
      }
      return `${active} active, ${done} completed`;
    },
  };
}

function migrationReplay(run: MigrationRunRecord): RunReplay {
  return {
    times: distinctTimes(run.trace),
    unit: run.timeUnit,
    legend: [
      { label: 'In progress', color: ACTIVE },
      { label: 'Finished', color: DONE },
      { label: 'Plateau reached', color: REACHED },
    ],
    focusIds: [...run.params.plateaus, ...run.schedule.map((s) => s.workPackageId)],
    marksAt(t) {
      const m = new Map<string, ReplayMark>();
      for (const s of run.schedule) {
        if (s.start === null || s.start > t) continue;
        m.set(s.workPackageId, s.finish !== null && s.finish <= t ? { color: DONE, label: 'done' } : { color: ACTIVE, label: 'in progress' });
      }
      for (const p of run.timeline) if (p.reachedAt !== null && p.reachedAt <= t) m.set(p.plateauId, { color: REACHED, label: 'reached' });
      return m;
    },
    statusAt(t) {
      const finished = run.schedule.filter((s) => s.finish !== null && s.finish <= t).length;
      const reached = run.timeline.filter((p) => p.reachedAt !== null && p.reachedAt <= t).length;
      return `${finished} of ${run.schedule.length} work packages finished, ${reached} of ${run.timeline.length} plateaus reached`;
    },
  };
}

/** The replay of a run, or null for modes without a time sequence. */
export function replayOf(run: RunRecord): RunReplay | null {
  switch (run.mode) {
    case 'impact-propagation':
      return impactReplay(run);
    case 'behaviour':
      return behaviourReplay(run);
    case 'migration':
      return migrationReplay(run);
    default:
      return null;
  }
}

/** Short time text for overlay labels: integers as is, others to 3 significant digits. */
function formatTime(t: number): string {
  return Number.isInteger(t) ? String(t) : String(Number(t.toPrecision(3)));
}

/** One-line name for a run in pickers: scenario, mode and start time (UTC unless `when` formats it). */
export function runLabel(run: Pick<RunRecord, 'scenarioName' | 'mode' | 'startedAt'>, when: (iso: string) => string = (iso) => `${iso.slice(0, 16).replace('T', ' ')} UTC`): string {
  const at = typeof run.startedAt === 'string' && run.startedAt ? when(run.startedAt) : '';
  return `${run.scenarioName || 'Unnamed scenario'} · ${MODE_LABELS[run.mode] ?? run.mode}${at ? ` · ${at}` : ''}`;
}

// ── Reading run records from an untrusted source (a published file) ─────────────────────

type Check = (v: unknown) => boolean;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str: Check = (v) => typeof v === 'string';
const num: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const numOrNull: Check = (v) => v === null || num(v);
const optional = (c: Check): Check => (v) => v === undefined || c(v);
const arrayOf = (c: Check): Check => (v) => Array.isArray(v) && v.every(c);
const shape = (fields: Record<string, Check>): Check => (v) => isRecord(v) && Object.entries(fields).every(([k, c]) => c(v[k]));

const METRIC = shape({ key: str, label: str, value: num, unit: str });
const COMMON = shape({
  id: str,
  scenarioName: str,
  projectId: str,
  modelRevision: num,
  modelHash: str,
  engineVersion: str,
  seed: num,
  timeUnit: str,
  startedAt: str,
  status: str,
  metrics: arrayOf(METRIC),
  warnings: arrayOf(str),
  conventions: optional(arrayOf(str)),
});
const BY_MODE: Record<SimulationMode, Check> = {
  'impact-propagation': shape({
    params: shape({ seeds: arrayOf(shape({ elementId: str })) }),
    trace: arrayOf(shape({ time: num, kind: str, elementId: str, depth: num, relationshipId: optional(str), via: optional(arrayOf(str)) })),
    affected: arrayOf(shape({ elementId: str, firstTime: num })),
  }),
  behaviour: shape({
    params: shape({ starts: arrayOf(shape({ elementId: str })) }),
    trace: arrayOf(shape({ time: num, kind: str, elementId: str, instance: num, relationshipId: optional(str) })),
  }),
  migration: shape({
    params: shape({ plateaus: arrayOf(str) }),
    schedule: arrayOf(shape({ workPackageId: str, start: numOrNull, finish: numOrNull })),
    timeline: arrayOf(shape({ plateauId: str, reachedAt: numOrNull })),
    trace: arrayOf(shape({ time: num })),
  }),
  'monte-carlo-risk': () => true,
  capacity: () => true,
};

/**
 * Keep the run records that have the fields the viewer reads. Anything else in a record is
 * left as it is and never interpreted as markup.
 */
export function readRunRecords(raw: readonly unknown[]): { runs: RunRecord[]; unreadable: number } {
  const runs: RunRecord[] = [];
  let unreadable = 0;
  for (const r of raw) {
    const mode = isRecord(r) ? r.mode : undefined;
    if (typeof mode === 'string' && Object.hasOwn(MODE_LABELS, mode) && COMMON(r) && BY_MODE[mode as SimulationMode](r)) runs.push(r as unknown as RunRecord);
    else unreadable += 1;
  }
  return { runs, unreadable };
}
