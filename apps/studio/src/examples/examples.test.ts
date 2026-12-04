import { describe, expect, it } from 'vitest';
import { getPolicy, reach } from '@enterarch/analysis';
import { parseProject, type Project } from '@enterarch/archimate-core';
import { validateProject } from '@enterarch/archimate-rules';
import { blockedViewConnections } from '@enterarch/archimate-views';
import { mean, runScenario, validateScenario, type RiskParams, type RunRecord } from '@enterarch/simulation';
import { EXAMPLES } from './examples.ts';

/** Run records differ only in id and wall-clock times between identical runs. */
const stable = (r: RunRecord) => ({ ...r, id: '', startedAt: '', finishedAt: '' });

/**
 * Expected total loss, computed without the engine: Σ p × E[loss] for the risks, plus, under
 * propagation, P(some reaching risk occurs) × E[affected loss] for each affected element.
 */
function analyticRiskMean(project: Project, params: RiskParams): number {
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
function expectAnalyticMean(project: Project, r: RunRecord) {
  if (r.mode !== 'monte-carlo-risk') throw new Error(r.mode);
  expect(Math.abs(r.summary.mean - analyticRiskMean(project, r.params))).toBeLessThan(4 * r.summary.stdError);
}

const affectedIds = (r: RunRecord) => {
  if (r.mode !== 'impact-propagation') throw new Error(r.mode);
  return r.affected.map((a) => a.elementId);
};
const blockedIds = (r: RunRecord) => {
  if (r.mode !== 'impact-propagation') throw new Error(r.mode);
  return r.trace.filter((e) => e.kind === 'blocked').map((e) => e.elementId);
};
const counter = (r: RunRecord) => {
  if (r.mode !== 'behaviour') throw new Error(r.mode);
  return (id: string) => r.activations.find((a) => a.elementId === id)?.count ?? 0;
};
const reachedAt = (r: RunRecord, plateauId: string) => {
  if (r.mode !== 'migration') throw new Error(r.mode);
  return r.timeline.find((t) => t.plateauId === plateauId)?.reachedAt;
};
const station = (r: RunRecord, id: string) => {
  if (r.mode !== 'capacity') throw new Error(r.mode);
  return r.stations.find((s) => s.elementId === id)!;
};

/** An AND join: each activation of `after` starts no earlier than the completions it waits for. */
function expectJoinWaits(r: RunRecord, before: string[], after: string) {
  if (r.mode !== 'behaviour') throw new Error(r.mode);
  const times = (kind: 'start' | 'complete', id: string) => r.trace.filter((e) => e.kind === kind && e.elementId === id).map((e) => e.time);
  const starts = times('start', after);
  for (const id of before) {
    const done = times('complete', id).sort((a, b) => a - b);
    // The k-th start of `after` needs at least k completions of every branch before it.
    starts.forEach((t, k) => expect(done[k], `${after} #${k + 1} waits for ${id}`).toBeLessThanOrEqual(t));
  }
}

/** What each scenario must show (the "expected outcome" on its card, checked). Keyed by scenario id. */
const EXPECT: Record<string, (r: RunRecord, project: Project) => void> = {
  // ── Guided examples ──
  'scn-campus-outage': (r) => {
    const ids = affectedIds(r);
    expect(ids).toEqual(expect.arrayContaining(['proc-submit', 'goal-access', 'svc-upload', 'bo-submission']));
    expect(ids).not.toContain('actor-student');
  },
  'scn-admissions': (r) => {
    if (r.mode !== 'behaviour') throw new Error(r.mode);
    const count = counter(r);
    expect(count('proc-offer')).toBe(1);
    expect(count('ev-sent')).toBe(1);
    expect(count('proc-decide')).toBe(1);
    // The decision starts only after both parallel checks have completed (join: all).
    expectJoinWaits(r, ['proc-references', 'proc-score'], 'proc-decide');
    // Every rework round goes back through the completeness check.
    expect(count('proc-request')).toBe(1);
    expect(count('proc-check')).toBe(count('proc-request') + 1);
    expect(r.warnings).toEqual([]);
  },
  'scn-cloud-migration': (r) => {
    if (r.mode !== 'migration') throw new Error(r.mode);
    expect(reachedAt(r, 'pl-baseline')).toBe(0);
    expect(reachedAt(r, 'pl-hybrid')).toBe(4);
    expect(reachedAt(r, 'pl-target')).toBe(12);
    expect(r.conflicts.map((c) => c.kind)).toContain('fixed-start-before-prerequisite');
    expect(r.schedule.find((s) => s.workPackageId === 'wp-replatform')).toMatchObject({ start: 4, finish: 12 });
  },
  'scn-supplier-risk': (r, p) => {
    if (r.mode !== 'monte-carlo-risk') throw new Error(r.mode);
    expectAnalyticMean(p, r);
    expect(r.quantiles.find((q) => q.p === 0.5)?.value).toBe(0);
  },
  'scn-enrolment-capacity': (r) => {
    if (r.mode !== 'capacity') throw new Error(r.mode);
    expect(r.conservation.holds).toBe(true);
    expect(station(r, 'proc-advise').utilization).toBeGreaterThan(0.75);
    expect(station(r, 'app-sis').utilization).toBeLessThan(0.25);
    expect(station(r, 'node-sis').utilization).toBeLessThan(0.25);
  },

  // ── Online retail platform ──
  'scn-retail-zone-a': (r) => {
    const ids = affectedIds(r);
    expect(ids).toEqual(
      expect.arrayContaining(['nd-search', 'ac-search', 'vs-discover', 'nd-broker', 'ac-order', 'ac-inventory', 'ac-notify', 'ac-wms', 'ap-checkout', 'bp-checkout', 'bp-pick', 'ac-crm', 'vs-buy', 'vs-receive', 'vs-return']),
    );
    expect(ids).not.toContain('bp-pay');
    expect(blockedIds(r).sort()).toEqual(['nd-cache', 'nd-db', 'nd-k8s']);
    for (const id of ['nd-k8s', 'nd-db', 'nd-cache']) expect(ids).not.toContain(id);
  },
  'scn-retail-saga': (r) => {
    const count = counter(r);
    for (const id of ['ap-validate', 'ap-reserve', 'ap-authorise', 'ap-create', 'ae-created']) expect(count(id), id).toBe(3);
    expectJoinWaits(r, ['ap-reserve', 'ap-authorise'], 'ap-create');
    expect(r.warnings.some((w) => w.includes('never activated'))).toBe(true);
  },
  'scn-retail-peak': (r) => {
    if (r.mode !== 'capacity') throw new Error(r.mode);
    expect(r.conservation.holds).toBe(true);
    const psp = station(r, 'ac-psp');
    expect(psp.utilization).toBeGreaterThan(0.95);
    expect(psp.dropped).toBeGreaterThan(0);
    expect(psp.maxQueue).toBe(120);
    for (const id of ['ac-gateway', 'ac-checkout', 'nd-db']) expect(station(r, id).utilization, id).toBeLessThan(0.5);
  },
  'scn-retail-peak-12': (r) => {
    if (r.mode !== 'capacity') throw new Error(r.mode);
    expect(r.conservation.holds).toBe(true);
    const psp = station(r, 'ac-psp');
    expect(psp.dropped).toBe(0);
    expect(psp.utilization).toBeGreaterThan(0.65);
    expect(psp.utilization).toBeLessThan(0.8);
    expect(r.endToEnd.p95).toBeLessThan(5);
  },
  'scn-retail-providers': (r, p) => {
    if (r.mode !== 'monte-carlo-risk') throw new Error(r.mode);
    expectAnalyticMean(p, r);
    const share = (id: string) => r.perElement.find((e) => e.elementId === id)?.share ?? 0;
    expect(Math.max(...r.perElement.map((e) => e.share))).toBe(share('vs-buy'));
  },

  // ── Core banking modernisation ──
  'scn-bank-plan-a': (r) => {
    if (r.mode !== 'migration') throw new Error(r.mode);
    expect(r.conflicts.map((c) => c.kind)).toEqual(['fixed-start-before-prerequisite']);
    expect(reachedAt(r, 'pl-t1')).toBe(12);
    expect(reachedAt(r, 'pl-t2')).toBe(14);
    expect(reachedAt(r, 'pl-target')).toBe(32);
    expect(r.schedule.find((s) => s.workPackageId === 'wp-golive')).toMatchObject({ start: 12 });
    expect(r.warnings).toEqual([]);
  },
  'scn-bank-plan-b': (r) => {
    if (r.mode !== 'migration') throw new Error(r.mode);
    expect(r.conflicts).toEqual([]);
    expect(reachedAt(r, 'pl-t2')).toBe(13);
    expect(reachedAt(r, 'pl-target')).toBe(32);
    const critical = r.schedule.filter((s) => s.critical).map((s) => s.workPackageId);
    expect(critical).toEqual(expect.arrayContaining(['wp-ledger', 'wp-dualrun', 'wp-decom']));
  },
  'scn-bank-instant': (r) => {
    const count = counter(r);
    expect(count('ae-order')).toBe(20);
    expect(count('ae-credited') + count('ae-rejected')).toBe(20);
    expect(count('ae-credited')).toBe(18);
    expect(count('bp-review')).toBe(3);
    expectJoinWaits(r, ['ap-sanctions', 'ap-fraud'], 'ap-decide');
  },
  'scn-bank-mainframe': (r) => {
    const ids = affectedIds(r);
    expect(ids).toEqual(expect.arrayContaining(['ac-mainframe', 'ac-payengine', 'ac-ledger', 'ap-instant']));
    for (const id of ['ac-sanctions', 'tn-clearing', 'dv-hsm']) expect(ids).not.toContain(id);
  },
  'scn-bank-risk': (r, p) => {
    if (r.mode !== 'monte-carlo-risk') throw new Error(r.mode);
    expectAnalyticMean(p, r);
    const top = [...r.perElement].sort((a, b) => b.share - a.share)[0];
    expect(top.elementId).toBe('wp-decom');
    expect(Math.max(...r.perElement.map((e) => e.occurrenceRate))).toBe(r.perElement.find((e) => e.elementId === 'wp-decom')!.occurrenceRate);
  },

  // ── Security operations and incident response ──
  'scn-sec-alerts': (r) => {
    const count = counter(r);
    expect(count('bp-triage')).toBe(40);
    expect(count('bp-close') + count('bp-tune') + count('bp-declare')).toBe(40);
    expect(count('ev-dismissed')).toBe(count('bp-close') + count('bp-tune'));
    expect(count('bp-declare')).toBe(3);
    expect(count('bp-notify')).toBe(1);
    for (const id of ['bp-contain', 'bp-forensics', 'bp-assess', 'bp-recover', 'ev-closed']) expect(count(id), id).toBe(3);
    expectJoinWaits(r, ['bp-contain', 'bp-forensics', 'bp-assess'], 'bp-recover');
  },
  'scn-sec-idp': (r) => {
    const ids = affectedIds(r);
    expect(ids).toEqual(expect.arrayContaining(['as-sso', 'ac-soar', 'ac-edr', 'ac-pam', 'ac-ticket', 'ac-chat', 'bp-triage', 'bp-contain', 'bp-notify']));
    expect(blockedIds(r).sort()).toEqual(['ac-backup', 'ac-siem']);
    for (const id of ['ac-siem', 'ac-backup', 'as-detect', 'as-restore', 'ac-product', 'as-collab', 'bs-collab', 'ac-cidp', 'ac-vault', 'do-customer']) {
      expect(ids, id).not.toContain(id);
    }
  },
  'scn-sec-triage-manual': (r) => {
    if (r.mode !== 'capacity') throw new Error(r.mode);
    expect(r.conservation.holds).toBe(true);
    const tier1 = station(r, 'ro-tier1');
    expect(tier1.utilization).toBeGreaterThan(0.95);
    expect(tier1.maxQueue).toBe(60);
    expect(tier1.dropped).toBeGreaterThan(0);
    expect(r.endToEnd.p95).toBeGreaterThan(180);
    expect(station(r, 'ac-siem').utilization).toBeLessThan(0.05);
  },
  'scn-sec-triage-soar': (r) => {
    if (r.mode !== 'capacity') throw new Error(r.mode);
    expect(r.conservation.holds).toBe(true);
    const tier1 = station(r, 'ro-tier1');
    expect(tier1.dropped).toBe(0);
    expect(tier1.utilization).toBeGreaterThan(0.45);
    expect(tier1.utilization).toBeLessThan(0.7);
    expect(r.endToEnd.p95).toBeLessThan(20);
  },
  'scn-sec-losses': (r, p) => {
    if (r.mode !== 'monte-carlo-risk') throw new Error(r.mode);
    expectAnalyticMean(p, r);
    const byShare = [...r.perElement].sort((a, b) => b.share - a.share).map((e) => e.elementId);
    expect(byShare.slice(0, 2)).toEqual(['nd-k8s', 'do-customer']);
    expect(byShare.at(-1)).toBe('de-laptops');
    expect(r.quantiles.find((q) => q.p === 0.5)?.value).toBe(15);
  },
  'scn-sec-uplift': (r) => {
    if (r.mode !== 'migration') throw new Error(r.mode);
    expect(r.conflicts).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(reachedAt(r, 'pl-mid')).toBe(5);
    expect(reachedAt(r, 'pl-next')).toBe(11);
    expect(r.schedule.find((s) => s.workPackageId === 'wp-mdr')).toMatchObject({ start: 2, finish: 5 });
    expect(r.schedule.find((s) => s.workPackageId === 'wp-tabletop')).toMatchObject({ start: 9, finish: 10 });
    expect(r.schedule.filter((s) => s.critical).map((s) => s.workPackageId)).toEqual(expect.arrayContaining(['wp-logs', 'wp-soar']));
  },
};

describe('example projects', () => {
  it('every example is available, with scenarios that each have a check', () => {
    const ids = new Set<string>();
    for (const ex of EXAMPLES) {
      expect(ex.status, ex.id).toBe('available');
      expect(ex.scenarios.length, ex.id).toBeGreaterThan(0);
      if (ex.kind === 'guided') expect(ex.scenarios.length, ex.id).toBe(1);
      for (const s of ex.scenarios) {
        expect(ids.has(s.id), `duplicate scenario id ${s.id}`).toBe(false);
        ids.add(s.id);
        expect(EXPECT[s.id], s.id).toBeDefined();
        expect(s.expected.length, s.id).toBeGreaterThan(40);
      }
    }
    expect(Object.keys(EXPECT).sort()).toEqual([...ids].sort());
  });

  it('case studies cover every simulation mode', () => {
    const modes = new Set(EXAMPLES.filter((e) => e.kind === 'case-study').flatMap((e) => e.scenarios.map((s) => s.spec.mode)));
    expect([...modes].sort()).toEqual(['behaviour', 'capacity', 'impact-propagation', 'migration', 'monte-carlo-risk']);
    const security = EXAMPLES.find((e) => e.id === 'security-operations')!;
    expect(new Set(security.scenarios.map((s) => s.spec.mode)).size).toBe(5);
  });

  for (const ex of EXAMPLES.filter((e) => e.status === 'available')) {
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
        const shownRelationships = new Set(p.views.flatMap((v) => v.connections.map((c) => c.relationshipId)));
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
        EXPECT[scenario.id](a, p);
      });
    }
  }
});
