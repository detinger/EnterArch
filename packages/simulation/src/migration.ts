import { JUNCTION_TYPE, type Project } from '@enterarch/archimate-core';
import { architectureStateMembers, compareElementNames, compareIds, PLATEAU_TYPE, plateaus as modelPlateaus, STATE_MEMBERSHIP_NOTE } from '@enterarch/analysis';
import { csvField, provenanceLines } from './csv.ts';
import { MinHeap } from './random.ts';
import type { MigrationConflict, MigrationParams, MigrationRunRecord, RunMeta, RunMetric, SimulationRun, Termination } from './types.ts';

/**
 * Migration mode (PLAN.md 2.6): plateau timeline from dated work packages, prerequisites and
 * transition conditions, with conflicts. The plan (dates, critical path, requirements and
 * conflicts) is computed once from the model and parameters; the run then replays it as a
 * discrete-event queue so the trace is causal and bounded by maxTime / maxEvents. Every
 * convention applied is returned verbatim in the record's `conventions`.
 * No random draws and no wall-clock reads except meta.now (startedAt / finishedAt).
 */
export const MIGRATION_ENGINE_VERSION = 'enterarch-migration-engine/0.1.0';

const WORK_PACKAGE_TYPE = 'work-package';
const DELIVERABLE_TYPE = 'deliverable';

function own<T>(rec: Record<string, T> | undefined | null, key: string): T | undefined {
  return rec && typeof rec === 'object' && Object.hasOwn(rec, key) ? rec[key] : undefined;
}

function sortedKeys(rec: object | undefined | null): string[] {
  return rec && typeof rec === 'object' ? Object.keys(rec).sort(compareIds) : [];
}

const uniqueSorted = (ids: Iterable<string>) => [...new Set(ids)].sort(compareIds);

/** Times computed from sums of user durations are compared with a small tolerance. */
const EPS = 1e-9;
const same = (a: number, b: number) => Math.abs(a - b) <= EPS * Math.max(1, Math.abs(a), Math.abs(b));

function elementOf(project: Project, id: string) {
  return typeof id === 'string' && Object.hasOwn(project.elements, id) ? project.elements[id] : undefined;
}

function labelOf(project: Project, id: string): string {
  const name = elementOf(project, id)?.name;
  return name ? `“${name}” (${id})` : `“${id}”`;
}

/* ───────────────────────────── Validation ───────────────────────────── */

interface Checked {
  fatal: string[];
  warnings: string[];
}

function checkMigration(project: Project, p: MigrationParams): Checked {
  const fatal: string[] = [];
  const warnings: string[] = [];
  const isType = (id: string, type: string) => elementOf(project, id)?.type === type;

  const order = Array.isArray(p.plateaus) ? p.plateaus : [];
  if (order.length === 0) fatal.push('Select at least one plateau.');
  const seen = new Set<string>();
  for (const id of order) {
    if (seen.has(id)) fatal.push(`Plateau “${id}” is listed more than once.`);
    seen.add(id);
    if (!isType(id, PLATEAU_TYPE)) fatal.push(`“${id}” is not a plateau in this model.`);
  }

  const number = (v: unknown, label: string) => {
    if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < 0)) fatal.push(`${label} must be a finite number ≥ 0 (got ${v}).`);
  };
  const ignoredWork: string[] = [];
  for (const id of sortedKeys(p.work)) {
    const w = p.work[id];
    if (!w || typeof w !== 'object') {
      fatal.push(`Work settings for “${id}” must give at least a duration.`);
      continue;
    }
    number(w.duration, `Duration of “${id}”`);
    number(w.notBefore, `Not-before date of “${id}”`);
    number(w.fixedStart, `Fixed start of “${id}”`);
    if (!isType(id, WORK_PACKAGE_TYPE)) ignoredWork.push(id);
    else if (typeof w.fixedStart === 'number' && typeof w.notBefore === 'number' && w.fixedStart < w.notBefore) {
      warnings.push(`Work package “${id}” has a fixed start (${w.fixedStart}) before its not-before date (${w.notBefore}); the fixed start is kept.`);
    }
  }
  if (ignoredWork.length > 0) warnings.push(`Work settings ignored for ids that are not work packages in this model: ${ignoredWork.join(', ')}.`);

  if (!Array.isArray(p.dependencies)) fatal.push('Dependencies must be a list of prerequisite → dependent pairs.');
  else {
    p.dependencies.forEach((d, i) => {
      if (!d || typeof d.from !== 'string' || typeof d.to !== 'string') fatal.push(`Dependency ${i + 1} needs a from and a to work package id.`);
    });
  }

  const ignoredTransitions: string[] = [];
  for (const id of sortedKeys(p.transitions)) {
    const t = p.transitions[id];
    if (!t || !Array.isArray(t.requires) || t.requires.some((r) => typeof r !== 'string')) {
      fatal.push(`Transition requirements for “${id}” must be a list of work package ids.`);
    } else if (!seen.has(id)) ignoredTransitions.push(id);
  }
  if (ignoredTransitions.length > 0) warnings.push(`Transition requirements ignored for plateaus that are not in the plateau order: ${ignoredTransitions.join(', ')}.`);

  if (!(p.maxTime > 0)) fatal.push(`Max time must be greater than 0 (got ${p.maxTime}).`);
  if (!(p.maxEvents > 0) || !Number.isInteger(p.maxEvents)) fatal.push(`Max events must be a positive integer (got ${p.maxEvents}).`);
  if (!Number.isInteger(p.seed)) fatal.push(`Random seed must be an integer (got ${p.seed}).`);
  return { fatal, warnings };
}

/** Fatal problems that prevent a run (empty when the parameters are usable). */
export function validateMigrationParams(project: Project, params: MigrationParams): string[] {
  return checkMigration(project, params).fatal;
}

/* ───────────────────────────── Defaults ───────────────────────────── */

/** Plateaus ordered along triggering relationships between them (ties by name); by name when there are none or they form a cycle. */
function orderPlateaus(project: Project, ids: string[]): string[] {
  const byName = (a: string, b: string) => compareElementNames(project, a, b);
  const named = [...new Set(ids)].sort(byName);
  const inSet = new Set(named);
  const succ = new Map<string, Set<string>>(named.map((id) => [id, new Set()]));
  let edges = 0;
  for (const key of Object.keys(project.relationships).sort(compareIds)) {
    const r = project.relationships[key];
    if (r.type !== 'triggering' || r.source === r.target || !inSet.has(r.source) || !inSet.has(r.target)) continue;
    if (!succ.get(r.source)!.has(r.target)) edges++;
    succ.get(r.source)!.add(r.target);
  }
  if (edges === 0) return named;
  const indeg = new Map(named.map((id) => [id, 0]));
  for (const targets of succ.values()) for (const t of targets) indeg.set(t, indeg.get(t)! + 1);
  const ready = named.filter((id) => indeg.get(id) === 0);
  const out: string[] = [];
  while (ready.length > 0) {
    ready.sort(byName);
    const id = ready.shift()!;
    out.push(id);
    for (const t of succ.get(id)!) {
      indeg.set(t, indeg.get(t)! - 1);
      if (indeg.get(t) === 0) ready.push(t);
    }
  }
  return out.length === named.length ? out : named;
}

/**
 * Sensible starting parameters: the selected plateaus (when at least two are selected, else
 * all plateaus), ordered by the triggering chain between them or by name; every work package
 * with duration 1; no extra dependencies; transitions from the default rule.
 */
export function defaultMigrationParams(project: Project, selection: string[]): MigrationParams {
  const selected = selection.filter((id) => elementOf(project, id)?.type === PLATEAU_TYPE);
  const chosen = new Set(selected).size >= 2 ? selected : modelPlateaus(project);
  const work: MigrationParams['work'] = {};
  for (const id of Object.keys(project.elements).sort(compareIds)) {
    if (project.elements[id].type === WORK_PACKAGE_TYPE) work[id] = { duration: 1 };
  }
  return {
    plateaus: orderPlateaus(project, chosen),
    work,
    dependencies: [],
    transitions: {},
    maxTime: 1000,
    maxEvents: 10_000,
    seed: 1,
    timeUnit: 'week',
  };
}

/* ───────────────────────────── Plan ───────────────────────────── */

interface MigrationPlan {
  /** Work package ids, sorted. */
  workPackages: string[];
  prerequisites: Map<string, string[]>;
  dependents: Map<string, string[]>;
  fixed: Set<string>;
  cyclic: Set<string>;
  start: Map<string, number | null>;
  finish: Map<string, number | null>;
  critical: Set<string>;
  /** Per plateau (params order): required ids, sorted. */
  requires: string[][];
  reachedAt: (number | null)[];
  conflicts: MigrationConflict[];
  warnings: string[];
}

/** Tarjan's strongly connected components, iterative; nodes and successors in the given order. */
function stronglyConnected(nodes: string[], succ: (id: string) => string[]): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];
  const visit = (id: string) => {
    index.set(id, counter);
    low.set(id, counter);
    counter++;
    stack.push(id);
    onStack.add(id);
  };
  for (const root of nodes) {
    if (index.has(root)) continue;
    visit(root);
    const frames: [string, number][] = [[root, 0]];
    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      const [v, i] = frame;
      const next = succ(v);
      if (i < next.length) {
        frame[1]++;
        const w = next[i];
        if (!index.has(w)) {
          visit(w);
          frames.push([w, 0]);
        } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
        continue;
      }
      frames.pop();
      if (frames.length > 0) {
        const u = frames[frames.length - 1][0];
        low.set(u, Math.min(low.get(u)!, low.get(v)!));
      }
      if (low.get(v) === index.get(v)) {
        const component: string[] = [];
        let w: string;
        do {
          w = stack.pop()!;
          onStack.delete(w);
          component.push(w);
        } while (w !== v);
        components.push(component);
      }
    }
  }
  return components;
}

/** Shortest cycle through `start` inside a strongly connected component (breadth-first, successors in order). */
function cycleThrough(start: string, members: Set<string>, succ: (id: string) => string[]): string[] {
  const prev = new Map<string, string>();
  const queue = [start];
  const seen = new Set([start]);
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    for (const n of succ(cur)) {
      if (!members.has(n)) continue;
      if (n === start) {
        const path = [cur];
        while (path[path.length - 1] !== start) path.push(prev.get(path[path.length - 1])!);
        return path.reverse();
      }
      if (!seen.has(n)) {
        seen.add(n);
        prev.set(n, cur);
        queue.push(n);
      }
    }
  }
  return [start];
}

function planMigration(project: Project, p: MigrationParams): MigrationPlan {
  const unit = p.timeUnit;
  const conflicts: MigrationConflict[] = [];
  const warnings: string[] = [];
  const typeOf = (id: string) => elementOf(project, id)?.type;
  const isWp = (id: string) => typeOf(id) === WORK_PACKAGE_TYPE;
  const label = (id: string) => labelOf(project, id);
  const notWorkPackage = (id: string) => {
    const type = typeOf(id);
    return type === undefined ? `${label(id)} is not in this model` : `${label(id)} is a ${type}, not a work package`;
  };
  const rels = Object.keys(project.relationships)
    .sort(compareIds)
    .map((k) => project.relationships[k]);
  const workPackages = Object.keys(project.elements).filter(isWp).sort(compareIds);
  if (workPackages.length === 0) warnings.push('The model has no work packages; only the plateau order and transition requirements are evaluated.');

  // ── Prerequisites ──
  const prereqSets = new Map(workPackages.map((w) => [w, new Set<string>()]));
  const junctionTriggering: string[] = [];
  for (const r of rels) {
    if (r.type !== 'triggering') continue;
    if (isWp(r.source) && isWp(r.target)) prereqSets.get(r.target)!.add(r.source);
    else if ((isWp(r.source) && typeOf(r.target) === JUNCTION_TYPE) || (typeOf(r.source) === JUNCTION_TYPE && isWp(r.target))) junctionTriggering.push(r.id);
  }
  if (junctionTriggering.length > 0) {
    warnings.push(`Triggering through junctions is not used for prerequisites (${junctionTriggering.join(', ')}); add explicit dependencies instead.`);
  }
  for (const d of p.dependencies) {
    const missing = uniqueSorted([d.from, d.to].filter((id) => !isWp(id)));
    if (missing.length > 0) {
      conflicts.push({
        kind: 'missing-work-package',
        message: `Dependency ${label(d.from)} → ${label(d.to)} ignored: ${missing.map(notWorkPackage).join('; ')}.`,
        ids: missing,
      });
      continue;
    }
    prereqSets.get(d.to)!.add(d.from);
  }
  const prerequisites = new Map(workPackages.map((w) => [w, uniqueSorted(prereqSets.get(w)!)]));
  const dependents = new Map(workPackages.map((w) => [w, [] as string[]]));
  for (const w of workPackages) for (const q of prerequisites.get(w)!) dependents.get(q)!.push(w);
  const succ = (id: string) => dependents.get(id) ?? [];

  // ── Cycles ──
  const cyclic = new Set<string>();
  const components = stronglyConnected(workPackages, succ)
    .filter((c) => c.length > 1 || prerequisites.get(c[0])!.includes(c[0]))
    .map((c) => c.sort(compareIds))
    .sort((a, b) => compareIds(a[0], b[0]));
  for (const component of components) {
    for (const w of component) cyclic.add(w);
    const path = cycleThrough(component[0], new Set(component), succ);
    conflicts.push({
      kind: 'cycle',
      message: `Prerequisite cycle: ${[...path, path[0]].map(label).join(' → ')}${component.length > path.length ? ` (the cycle group also contains ${component.filter((w) => !path.includes(w)).map(label).join(', ')})` : ''}. These work packages can never start.`,
      ids: component,
    });
  }

  // ── Forward pass (topological order over work outside cycles) ──
  const fixed = new Set<string>();
  const start = new Map<string, number | null>();
  const finish = new Map<string, number | null>();
  for (const w of cyclic) {
    start.set(w, null);
    finish.set(w, null);
  }
  const settings = (w: string) => own(p.work, w);
  const acyclic = workPackages.filter((w) => !cyclic.has(w));
  const indeg = new Map(acyclic.map((w) => [w, prerequisites.get(w)!.filter((q) => !cyclic.has(q)).length]));
  const order = acyclic.filter((w) => indeg.get(w) === 0);
  for (let i = 0; i < order.length; i++) {
    const w = order[i];
    const s = settings(w);
    const duration = s?.duration ?? 1;
    let begin: number | null;
    if (typeof s?.fixedStart === 'number') {
      fixed.add(w);
      begin = s.fixedStart;
    } else {
      const finishes = prerequisites.get(w)!.map((q) => finish.get(q) ?? null);
      begin = finishes.some((f) => f === null) ? null : Math.max(s?.notBefore ?? 0, ...(finishes as number[]));
    }
    start.set(w, begin);
    finish.set(w, begin === null ? null : begin + duration);
    for (const d of dependents.get(w)!) {
      if (cyclic.has(d)) continue;
      indeg.set(d, indeg.get(d)! - 1);
      if (indeg.get(d) === 0) order.push(d);
    }
  }

  for (const w of workPackages) {
    if (!fixed.has(w)) continue;
    const begin = start.get(w)!;
    const late = prerequisites.get(w)!.filter((q) => {
      const f = finish.get(q);
      return f === null || (f! > begin && !same(f!, begin));
    });
    if (late.length === 0) continue;
    const detail = late.map((q) => {
      const f = finish.get(q);
      return f === null ? `${label(q)} never finishes` : `${label(q)} finishes at ${f} ${unit}`;
    });
    conflicts.push({
      kind: 'fixed-start-before-prerequisite',
      message: `${label(w)} has a fixed start at ${begin} ${unit}, but prerequisite ${detail.join(' and ')}. The fixed start is kept.`,
      ids: [w, ...late],
    });
  }
  const waiting = acyclic.filter((w) => start.get(w) === null);
  if (waiting.length > 0) warnings.push(`Work packages that wait for work on a prerequisite cycle cannot start: ${waiting.map(label).join(', ')}.`);

  // ── Critical path (see conventions) ──
  const critical = new Set<string>();
  const scheduled = workPackages.filter((w) => finish.get(w) !== null);
  if (scheduled.length > 0) {
    const end = Math.max(...scheduled.map((w) => finish.get(w)!));
    const queue = scheduled.filter((w) => same(finish.get(w)!, end));
    for (const w of queue) critical.add(w);
    for (let i = 0; i < queue.length; i++) {
      const s = queue[i];
      if (fixed.has(s)) continue;
      for (const q of prerequisites.get(s)!) {
        const f = finish.get(q);
        if (f === null || f === undefined || critical.has(q) || !same(f, start.get(s)!)) continue;
        critical.add(q);
        queue.push(q);
      }
    }
  }

  // ── Transition requirements ──
  const realizers = new Map<string, string[]>();
  for (const r of rels) {
    if (r.type !== 'realization' || !elementOf(project, r.source) || !elementOf(project, r.target)) continue;
    (realizers.get(r.target) ?? realizers.set(r.target, []).get(r.target)!).push(r.source);
  }
  const workRealizing = (target: string): string[] => {
    const out: string[] = [];
    for (const s of realizers.get(target) ?? []) {
      if (isWp(s)) out.push(s);
      else if (typeOf(s) === DELIVERABLE_TYPE) for (const s2 of realizers.get(s) ?? []) if (isWp(s2)) out.push(s2);
    }
    return out;
  };
  const chain = p.plateaus;
  const requires = chain.map((plateau, i) => {
    const explicit = own(p.transitions, plateau);
    if (explicit) return uniqueSorted(explicit.requires);
    const found = workRealizing(plateau);
    if (i > 0) {
      const before = new Set(architectureStateMembers(project, chain[i - 1]));
      for (const member of architectureStateMembers(project, plateau)) if (!before.has(member)) found.push(...workRealizing(member));
    }
    return uniqueSorted(found);
  });

  chain.forEach((plateau, i) => {
    const missing = requires[i].filter((id) => !isWp(id));
    if (missing.length > 0) {
      conflicts.push({
        kind: 'missing-work-package',
        message: `${label(plateau)} requires ids that are not work packages: ${missing.map(notWorkPackage).join('; ')}. The plateau cannot be reached.`,
        ids: [plateau, ...missing],
      });
    }
  });
  chain.forEach((plateau, i) => {
    if (i > 0 && requires[i].length === 0) {
      conflicts.push({
        kind: 'no-requirements',
        message: `${label(plateau)} has no transition requirements (${own(p.transitions, plateau) ? 'the given list is empty' : 'none found by the default rule'}); it is reached together with ${label(chain[i - 1])}.`,
        ids: [plateau],
      });
    }
  });

  // ── Out of order: triggering between plateaus against the chosen order ──
  const position = new Map(chain.map((id, i) => [id, i]));
  for (const r of rels) {
    if (r.type !== 'triggering' || r.source === r.target) continue;
    const a = position.get(r.source);
    const b = position.get(r.target);
    if (a === undefined || b === undefined || a < b) continue;
    conflicts.push({
      kind: 'out-of-order',
      message: `Triggering ${r.id} runs from ${label(r.source)} to ${label(r.target)}, but ${label(r.source)} comes after ${label(r.target)} in the plateau order.`,
      ids: [r.source, r.target, r.id],
    });
  }

  // ── Reach times, readiness order and unreachable plateaus ──
  const reachedAt: (number | null)[] = [];
  const unreachable: MigrationConflict[] = [];
  let latestReady: { plateau: string; time: number } | null = null;
  chain.forEach((plateau, i) => {
    const req = requires[i];
    const unmet = req.filter((id) => !isWp(id) || finish.get(id) === null);
    const ready = req.length > 0 && unmet.length === 0 ? Math.max(...req.map((w) => finish.get(w)!)) : null;
    if (ready !== null) {
      if (latestReady && ready < latestReady.time && !same(ready, latestReady.time)) {
        conflicts.push({
          kind: 'out-of-order',
          message: `The work required by ${label(plateau)} is finished at ${ready} ${unit}, before the work required by the earlier plateau ${label(latestReady.plateau)} (finished at ${latestReady.time} ${unit}); ${label(plateau)} has to wait for it.`,
          ids: [latestReady.plateau, plateau],
        });
      }
      if (!latestReady || ready > latestReady.time) latestReady = { plateau, time: ready };
    }
    const previousBlocked = i > 0 && reachedAt[i - 1] === null;
    if (previousBlocked || unmet.length > 0) {
      reachedAt.push(null);
      const reasons = [
        ...(previousBlocked ? [`the previous plateau ${label(chain[i - 1])} is not reached`] : []),
        ...unmet.map((id) =>
          !isWp(id) ? notWorkPackage(id) : cyclic.has(id) ? `${label(id)} is on a prerequisite cycle` : `${label(id)} waits for work on a prerequisite cycle`,
        ),
      ];
      unreachable.push({
        kind: 'unreachable-plateau',
        message: `${label(plateau)} cannot be reached: ${reasons.join('; ')}.`,
        ids: [plateau, ...(previousBlocked ? [chain[i - 1]] : []), ...unmet],
      });
    } else {
      reachedAt.push(Math.max(i > 0 ? reachedAt[i - 1]! : 0, ...req.map((w) => finish.get(w)!)));
    }
  });
  conflicts.push(...unreachable);

  const required = new Set(requires.flat());
  const unrequired = workPackages.filter((w) => !required.has(w));
  if (unrequired.length > 0 && chain.length > 0) {
    const shown = unrequired.slice(0, 10).map(label).join(', ');
    warnings.push(`${unrequired.length} work package(s) are not required by any selected plateau: ${shown}${unrequired.length > 10 ? ', …' : ''}.`);
  }

  return { workPackages, prerequisites, dependents, fixed, cyclic, start, finish, critical, requires, reachedAt, conflicts, warnings };
}

/** Plain-language statements of every convention the engine applies (shown next to outputs). */
function migrationConventions(p: MigrationParams): string[] {
  const unit = p.timeUnit;
  return [
    `Work packages are the model elements of type work package. Each runs once, for its duration (default 1 ${unit}).`,
    'Prerequisites are finish-to-start: a triggering relationship from one work package to another makes the source a prerequisite of the target, and each explicit dependency (from → to) adds one. Triggering through junctions is not followed.',
    'A work package starts at the later of its not-before date (default 0) and the finish of its last prerequisite. A fixed start is kept even when a prerequisite finishes later; that is reported as a conflict.',
    'Work packages on a prerequisite cycle never start, even with a fixed start, and neither does work that waits for them; the run then ends in deadlock.',
    'Default transition rule (plateaus without explicit requirements): a plateau requires every work package that realizes it, directly or by realizing a deliverable that realizes it, and every work package that realizes — directly or through a deliverable — an element that is a member of the plateau’s architecture state but not of the previous plateau’s. The first plateau has no previous state, so only work that realizes the plateau itself counts there. Only realization relationships count; junction chains are not followed.',
    STATE_MEMBERSHIP_NOTE,
    'A plateau is reached at the later of the time its predecessor in the plateau order is reached and the finish of all its required work; the first plateau counts from time 0. A plateau without requirements is reached together with its predecessor (listed as a “no-requirements” conflict entry, for information).',
    'A required id that is not a work package of this model can never finish, so that plateau and every later plateau are unreachable. A dependency that names such an id is ignored. Both are reported as “missing-work-package”.',
    'Out of order means either a triggering relationship from a later plateau to an earlier one in the plateau order, or a plateau whose required work all finishes strictly before the required work of an earlier plateau (so it has to wait for that plateau).',
    'Critical path: the work packages that finish last, plus, recursively, every prerequisite whose finish equals the start of a critical work package without a fixed start (zero slack). A delay to any of them delays the end of the work.',
    'Equal-time order: finishes, then plateau reaches (in plateau order), then starts; within a kind by element id. Work packages and plateaus that can never proceed are traced as “blocked” when no further event can happen.',
    'Conflicts and critical flags come from the full plan, independent of max time and max events; schedule dates and reach times show only the events processed within those bounds.',
    'Schedule rows are ordered by planned start (work that can never start last), then id; timeline rows follow the plateau order.',
    'Migration scheduling draws no random numbers; the seed is recorded for provenance only.',
  ];
}

/* ───────────────────────────── Engine ───────────────────────────── */

type MigrationKind = 'finish' | 'reach' | 'start';
const RANK: Record<MigrationKind, number> = { finish: 0, reach: 1, start: 2 };

interface QueueItem {
  time: number;
  kind: MigrationKind;
  elementId: string;
  /** Plateau position for reach events, 0 otherwise. */
  index: number;
  seq: number;
}

const compareItems = (a: QueueItem, b: QueueItem): number =>
  a.time - b.time || RANK[a.kind] - RANK[b.kind] || a.index - b.index || compareIds(a.elementId, b.elementId) || a.seq - b.seq;

export function createMigrationRun(project: Project, params: MigrationParams, meta: RunMeta): SimulationRun<MigrationRunRecord> {
  const now = meta.now ?? (() => new Date().toISOString());
  const startedAt = now();
  const id = meta.runId ?? `run-${globalThis.crypto.randomUUID()}`;
  const p: MigrationParams = structuredClone(params);

  const trace: MigrationRunRecord['trace'] = [];
  const heap = new MinHeap<QueueItem>(compareItems);
  const started = new Map<string, number>();
  const finished = new Map<string, number>();
  const reached: number[] = [];
  const remainingPrereqs = new Map<string, number>();
  const remainingRequired: number[] = [];
  const requiredBy = new Map<string, number[]>();
  let nextPlateau = 0;
  let reachPending = false;
  let insertSeq = 0;
  let processed = 0;
  let clock = 0;
  let done = false;
  let cancelled = false;
  let termination: Termination | null = null;
  let finishedAt = '';
  let failure: string | undefined;
  let plan: MigrationPlan | undefined;

  const checked = checkMigration(project, p);

  const finish = (t: Termination | null) => {
    done = true;
    termination = t;
    finishedAt = now();
  };
  const emit = (ev: { time: number; kind: 'start' | 'finish' | 'reach' | 'blocked'; elementId: string; note?: string }) =>
    trace.push({ seq: trace.length, time: ev.time, kind: ev.kind, elementId: ev.elementId, ...(ev.note !== undefined ? { note: ev.note } : {}) });
  const push = (item: Omit<QueueItem, 'seq'>) => heap.push({ ...item, seq: insertSeq++ });

  const tryReach = () => {
    const pl = plan!;
    if (reachPending || nextPlateau >= p.plateaus.length) return;
    const at = pl.reachedAt[nextPlateau];
    if (at === null || remainingRequired[nextPlateau] > 0) return;
    push({ time: at, kind: 'reach', elementId: p.plateaus[nextPlateau], index: nextPlateau });
    reachPending = true;
  };

  const blockedBy = (i: number): string[] => {
    if (reached[i] !== undefined) return [];
    const previous = i > 0 && reached[i - 1] === undefined ? [p.plateaus[i - 1]] : [];
    return [...previous, ...plan!.requires[i].filter((w) => !finished.has(w))];
  };

  const processNext = () => {
    const pl = plan!;
    const item = heap.pop()!;
    processed++;
    clock = item.time;
    if (item.kind === 'start') {
      const w = item.elementId;
      started.set(w, item.time);
      const s = own(p.work, w);
      const note = pl.fixed.has(w) ? 'fixed start' : s?.notBefore !== undefined && same(item.time, s.notBefore) ? `not before ${s.notBefore}` : undefined;
      emit({ time: item.time, kind: 'start', elementId: w, ...(note ? { note } : {}) });
      push({ time: pl.finish.get(w)!, kind: 'finish', elementId: w, index: 0 });
    } else if (item.kind === 'finish') {
      const w = item.elementId;
      finished.set(w, item.time);
      emit({ time: item.time, kind: 'finish', elementId: w, ...(pl.critical.has(w) ? { note: 'critical' } : {}) });
      for (const d of pl.dependents.get(w)!) {
        if (pl.fixed.has(d) || pl.cyclic.has(d)) continue;
        const left = remainingPrereqs.get(d)! - 1;
        remainingPrereqs.set(d, left);
        if (left === 0 && pl.start.get(d) !== null) push({ time: pl.start.get(d)!, kind: 'start', elementId: d, index: 0 });
      }
      for (const i of requiredBy.get(w) ?? []) remainingRequired[i]--;
      tryReach();
    } else {
      reached[item.index] = item.time;
      const req = pl.requires[item.index];
      emit({ time: item.time, kind: 'reach', elementId: item.elementId, note: req.length > 0 ? `requires ${req.join(', ')}` : 'no requirements' });
      nextPlateau = item.index + 1;
      reachPending = false;
      tryReach();
    }
  };

  const settle = () => {
    if (done) return;
    const pl = plan!;
    const next = heap.peek();
    if (!next) {
      const stuck = pl.workPackages.filter((w) => !started.has(w));
      const unreached = p.plateaus.map((_, i) => i).filter((i) => reached[i] === undefined);
      if (stuck.length === 0 && unreached.length === 0) {
        finish('queue-empty');
        return;
      }
      for (const w of stuck) {
        const note = pl.cyclic.has(w)
          ? 'on a prerequisite cycle'
          : `waits for ${pl.prerequisites
              .get(w)!
              .filter((q) => !finished.has(q))
              .join(', ')}`;
        emit({ time: clock, kind: 'blocked', elementId: w, note });
      }
      for (const i of unreached) emit({ time: clock, kind: 'blocked', elementId: p.plateaus[i], note: `blocked by ${blockedBy(i).join(', ')}` });
      finish('deadlock');
    } else if (next.time > p.maxTime) finish('time-limit');
    else if (processed >= p.maxEvents) finish('event-limit');
  };

  // ── Initialise ──────────────────────────────────────────────────────────
  if (checked.fatal.length > 0) {
    failure = checked.fatal.join(' ');
    finish(null);
  } else {
    plan = planMigration(project, p);
    const pl = plan;
    pl.requires.forEach((req, i) => {
      remainingRequired.push(req.filter((w) => pl.start.has(w)).length);
      for (const w of req) (requiredBy.get(w) ?? requiredBy.set(w, []).get(w)!).push(i);
    });
    for (const w of pl.workPackages) {
      if (pl.cyclic.has(w)) continue;
      remainingPrereqs.set(w, pl.prerequisites.get(w)!.length);
      if (pl.fixed.has(w) || pl.prerequisites.get(w)!.length === 0) push({ time: pl.start.get(w)!, kind: 'start', elementId: w, index: 0 });
    }
    tryReach();
    settle();
  }

  const plannedEvents = plan ? 2 * plan.workPackages.filter((w) => plan!.start.get(w) !== null).length + plan.reachedAt.filter((t) => t !== null).length : 0;

  const step = (units = 1): number => {
    let n = 0;
    for (; n < units && !done; n++) {
      processNext();
      settle();
    }
    return n;
  };

  const result = (): MigrationRunRecord => {
    const pl = plan;
    const schedule = pl
      ? [...pl.workPackages]
          .sort((a, b) => {
            const sa = pl.start.get(a) ?? null;
            const sb = pl.start.get(b) ?? null;
            if (sa === null || sb === null) return sa === sb ? compareIds(a, b) : sa === null ? 1 : -1;
            return sa - sb || compareIds(a, b);
          })
          .map((w) => ({
            workPackageId: w,
            name: project.elements[w]?.name ?? '',
            start: started.get(w) ?? null,
            finish: finished.get(w) ?? null,
            prerequisites: [...pl.prerequisites.get(w)!],
            critical: pl.critical.has(w),
          }))
      : [];
    const timeline = pl
      ? p.plateaus.map((plateauId, i) => ({
          plateauId,
          name: project.elements[plateauId]?.name ?? '',
          reachedAt: reached[i] ?? null,
          requires: [...pl.requires[i]],
          blockedBy: blockedBy(i),
        }))
      : [];
    const warnings = [...checked.warnings, ...(pl?.warnings ?? [])];
    if (termination === 'time-limit') warnings.push(`Stopped at max time ${p.maxTime} ${p.timeUnit}: later starts, finishes and plateau reaches are not shown.`);
    if (termination === 'event-limit') warnings.push(`Stopped after ${p.maxEvents} events (max events): later starts, finishes and plateau reaches are not shown.`);
    return {
      id,
      mode: 'migration',
      scenarioName: meta.scenarioName,
      projectId: project.id,
      projectName: project.name,
      modelRevision: project.revision,
      modelHash: meta.modelHash,
      edition: project.edition,
      rulesRevision: project.rulesRevision,
      engineVersion: MIGRATION_ENGINE_VERSION,
      seed: p.seed,
      timeUnit: p.timeUnit,
      clock: 'discrete-event',
      startedAt,
      finishedAt,
      status: failure !== undefined ? 'failed' : cancelled ? 'cancelled' : done ? 'completed' : 'running',
      termination,
      ...(failure !== undefined ? { failure } : {}),
      metrics: migrationMetrics(schedule, timeline, pl?.conflicts.length ?? 0, processed, p.timeUnit),
      warnings,
      conventions: failure !== undefined ? [] : migrationConventions(p),
      params: structuredClone(p),
      schedule,
      timeline,
      conflicts: (pl?.conflicts ?? []).map((c) => ({ ...c, ids: [...c.ids] })),
      trace: trace.map((e) => ({ ...e })),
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
    progress: () => ({ processed, total: Math.min(p.maxEvents, plannedEvents), time: clock }),
    result,
  };
}

function migrationMetrics(
  schedule: MigrationRunRecord['schedule'],
  timeline: MigrationRunRecord['timeline'],
  conflicts: number,
  processed: number,
  unit: string,
): RunMetric[] {
  const finishes = schedule.filter((r) => r.finish !== null).map((r) => r.finish!);
  const last = timeline.at(-1);
  return [
    { key: 'work-finished', label: 'Work packages finished', value: finishes.length, unit: 'work packages' },
    { key: 'work-total', label: 'Work packages in the model', value: schedule.length, unit: 'work packages' },
    { key: 'plateaus-reached', label: 'Plateaus reached', value: timeline.filter((t) => t.reachedAt !== null).length, unit: 'plateaus' },
    { key: 'plateaus-total', label: 'Plateaus in the order', value: timeline.length, unit: 'plateaus' },
    ...(last && last.reachedAt !== null ? [{ key: 'final-plateau-reached', label: 'Final plateau reached at', value: last.reachedAt, unit }] : []),
    { key: 'work-end', label: 'Last work package finish', value: finishes.length > 0 ? Math.max(...finishes) : 0, unit },
    { key: 'critical', label: 'Work packages on the critical path', value: schedule.filter((r) => r.critical).length, unit: 'work packages' },
    { key: 'conflicts', label: 'Conflicts', value: conflicts, unit: 'conflicts' },
    { key: 'events', label: 'Events processed', value: processed, unit: 'events' },
  ];
}

const yesNo = (b: boolean) => (b ? 'yes' : 'no');

/** Schedule and plateau timeline as one CSV table (row_type tells them apart), preceded by provenanceLines(run). */
export function migrationRunToCsv(run: MigrationRunRecord): string {
  const u = run.timeUnit;
  const extra: [string, string | number][] = [
    ['plateau order', (Array.isArray(run.params.plateaus) ? run.params.plateaus : []).join(' → ')],
    ...run.conflicts.map((c): [string, string] => ['conflict', `${c.kind}: ${c.message} [${c.ids.join(' ')}]`]),
  ];
  const header = ['row_type', 'id', 'name', `start_${u}`, `finish_${u}`, 'critical', 'prerequisites', `reached_at_${u}`, 'requires', 'blocked_by'];
  const rows = [
    ...run.schedule.map((r) => ['work-package', r.workPackageId, r.name, r.start, r.finish, yesNo(r.critical), r.prerequisites.join(' '), null, null, null]),
    ...run.timeline.map((t) => ['plateau', t.plateauId, t.name, null, null, null, null, t.reachedAt, t.requires.join(' '), t.blockedBy.join(' ')]),
  ].map((cells) => cells.map(csvField).join(','));
  return [...provenanceLines(run, extra), header.map(csvField).join(','), ...rows].join('\n') + '\n';
}
