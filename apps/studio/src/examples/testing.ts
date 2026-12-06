import { expect, it } from 'vitest';
import { getPolicy, reach } from '@hexarch/analysis';
import { parseProject, type Project, type View } from '@hexarch/archimate-core';
import { validateProject } from '@hexarch/archimate-rules';
import { blockedViewConnections } from '@hexarch/archimate-views';
import { mean, runScenario, validateScenario, type RiskParams, type RunRecord } from '@hexarch/simulation';
import { NESTING_TYPES } from './build.ts';
import type { ExampleDef } from './types.ts';

/** Test helpers for the example projects (imported by tests only). */

/** What a scenario's run must show: the "expected outcome" on its card, checked. */
export type Check = (r: RunRecord, project: Project) => void;

/** Run records differ only in id and wall-clock times between identical runs. */
export const stable = (r: RunRecord) => ({ ...r, id: '', startedAt: '', finishedAt: '' });

/**
 * Expected total loss, computed without the engine: Σ p × E[loss] for the risks, plus, under
 * propagation, P(some reaching risk occurs) × E[affected loss] for each affected element.
 */
export function analyticRiskMean(project: Project, params: RiskParams): number {
  let total = params.risks.reduce((sum, r) => sum + r.probability * mean(r.impact), 0);
  const dep = params.dependence;
  if (dep.kind === 'propagate') {
    const policy = getPolicy(dep.policyId)!;
    const reaches = params.risks.map((r) => ({
      p: r.probability,
      ids: new Set(reach(project, { seeds: [r.elementId], policy, direction: 'downstream', maxDepth: dep.maxDepth }).reached.map((x) => x.elementId)),
    }));
    for (const [id, dist] of Object.entries(dep.affectedImpact)) {
      const none = reaches.filter((r) => r.ids.has(id)).reduce((q, r) => q * (1 - r.p), 1);
      total += (1 - none) * mean(dist);
    }
  }
  return total;
}

/** Within 4 standard errors of the analytic mean (false-failure rate about 1 in 16,000). */
export function expectAnalyticMean(project: Project, r: RunRecord) {
  if (r.mode !== 'monte-carlo-risk') throw new Error(r.mode);
  expect(Math.abs(r.summary.mean - analyticRiskMean(project, r.params))).toBeLessThan(4 * r.summary.stdError);
}

export const affectedIds = (r: RunRecord) => {
  if (r.mode !== 'impact-propagation') throw new Error(r.mode);
  return r.affected.map((a) => a.elementId);
};
export const blockedIds = (r: RunRecord) => {
  if (r.mode !== 'impact-propagation') throw new Error(r.mode);
  return r.trace.filter((e) => e.kind === 'blocked').map((e) => e.elementId);
};
/** How often an element ran in a behaviour run. */
export const counter = (r: RunRecord) => {
  if (r.mode !== 'behaviour') throw new Error(r.mode);
  return (id: string) => r.activations.find((a) => a.elementId === id)?.count ?? 0;
};
export const reachedAt = (r: RunRecord, plateauId: string) => {
  if (r.mode !== 'migration') throw new Error(r.mode);
  return r.timeline.find((t) => t.plateauId === plateauId)?.reachedAt;
};
export const station = (r: RunRecord, id: string) => {
  if (r.mode !== 'capacity') throw new Error(r.mode);
  return r.stations.find((s) => s.elementId === id)!;
};

/** An AND join: each activation of `after` starts no earlier than the completions it waits for. */
export function expectJoinWaits(r: RunRecord, before: string[], after: string) {
  if (r.mode !== 'behaviour') throw new Error(r.mode);
  const times = (kind: 'start' | 'complete', id: string) => r.trace.filter((e) => e.kind === kind && e.elementId === id).map((e) => e.time);
  const starts = times('start', after);
  for (const id of before) {
    const done = times('complete', id).sort((a, b) => a - b);
    // The k-th start of `after` needs at least k completions of every branch before it.
    starts.forEach((t, k) => expect(done[k], `${after} #${k + 1} waits for ${id}`).toBeLessThanOrEqual(t));
  }
}

/**
 * An AND junction followed by another junction: the k-th time `join` passes the flow on to `next`
 * comes no earlier than the k-th completion of every branch before it. Use it instead of
 * expectJoinWaits when the element after the join also starts from elsewhere (a rework loop).
 */
export function expectJunctionWaits(r: RunRecord, before: string[], join: string, next: string) {
  if (r.mode !== 'behaviour') throw new Error(r.mode);
  const fired = r.trace.filter((e) => e.kind === 'send' && e.elementId === next && e.fromElementId === join).map((e) => e.time);
  expect(fired.length).toBeGreaterThan(0);
  expect(r.trace.some((e) => e.kind === 'wait' && e.elementId === join)).toBe(true);
  for (const id of before) {
    const done = r.trace.filter((e) => e.kind === 'complete' && e.elementId === id).map((e) => e.time).sort((a, b) => a - b);
    fired.forEach((t, k) => expect(done[k], `${join} #${k + 1} waits for ${id}`).toBeLessThanOrEqual(t));
  }
}

/** Relationships a view shows: drawn as connections, or stood for by nesting a target inside its source. */
export function shownRelationshipIds(project: Project, view: View): Set<string> {
  const shown = new Set(view.connections.map((c) => c.relationshipId));
  const concept = new Map(view.nodes.map((n) => [n.id, n.conceptId]));
  for (const n of view.nodes) {
    const parent = n.parentId && concept.get(n.parentId);
    if (!parent) continue;
    for (const r of Object.values(project.relationships)) {
      if (r.source === parent && r.target === n.conceptId && NESTING_TYPES.has(r.type)) shown.add(r.id);
    }
  }
  return shown;
}

/**
 * The tests every example must pass: a valid project with no errors and only the junction
 * warnings; views read like Archi (no connection through an element); case studies are large,
 * show every element and relationship somewhere and save generated views; every scenario
 * validates, runs to completion, is deterministic and shows its expected outcome (`checks`).
 */
export function describeExample(ex: ExampleDef, checks: Record<string, Check>) {
  it(`${ex.title} builds a valid project with no errors`, () => {
    const p = ex.build!();
    expect(parseProject(JSON.parse(JSON.stringify(p))).ok).toBe(true);
    const diagnostics = validateProject(p);
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    // The only warnings allowed are junction relationships, whose rule is still unresolved against C260.
    const warnings = diagnostics.filter((d) => d.severity === 'warning');
    for (const w of warnings) expect(`${w.code} ${w.message}`).toMatch(/^W-REL-002 .*A4-J01/);
    // The views read like they do in Archi: no connection runs through another element.
    for (const v of p.views) expect(blockedViewConnections(p, v), v.name).toEqual([]);
  });

  if (ex.kind === 'case-study') {
    it(`${ex.title} shows every element and relationship in some view`, () => {
      const p = ex.build!();
      expect(Object.keys(p.elements).length).toBeGreaterThan(120);
      expect(p.views.length).toBeGreaterThanOrEqual(10);
      expect(p.generatedViews.length).toBeGreaterThanOrEqual(2);
      const shownElements = new Set(p.views.flatMap((v) => v.nodes.map((n) => n.conceptId)));
      const shownRelationships = new Set(p.views.flatMap((v) => [...shownRelationshipIds(p, v)]));
      expect(Object.keys(p.elements).filter((id) => !shownElements.has(id))).toEqual([]);
      expect(Object.keys(p.relationships).filter((id) => !shownRelationships.has(id))).toEqual([]);
    });
  }

  for (const scenario of ex.scenarios) {
    it(`${ex.title}: “${scenario.name}” validates, is deterministic and shows the expected outcome`, async () => {
      const p = ex.build!();
      const { spec, name } = scenario;
      expect(validateScenario(p, spec)).toEqual([]);
      const a = await runScenario(p, spec, name);
      const b = await runScenario(p, spec, name);
      expect(a.mode).toBe(spec.mode);
      expect(a.status).toBe('completed');
      expect(stable(a)).toEqual(stable(b));
      expect(checks[scenario.id], `check for ${scenario.id}`).toBeDefined();
      checks[scenario.id](a, p);
    });
  }
}
