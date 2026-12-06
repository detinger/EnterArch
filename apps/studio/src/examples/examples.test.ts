import { describe, expect, it } from 'vitest';
import { EXAMPLES } from './examples.ts';
import {
  affectedIds,
  blockedIds,
  counter,
  describeExample,
  expectAnalyticMean,
  expectJoinWaits,
  expectJunctionWaits,
  reachedAt,
  station,
  type Check,
} from './testing.ts';

/** What each scenario must show (the "expected outcome" on its card, checked). Keyed by scenario id. */
const EXPECT: Record<string, Check> = {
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

  // ── Running IT as a value chain ──
  'scn-it-cmdb': (r) => {
    const ids = affectedIds(r);
    expect(ids).toEqual(
      expect.arrayContaining(['as-ci', 'bp-approve', 'bp-diagnose', 'bp-deploy', 'bp-showback', 'bp-fulfil', 'vs-s2p', 'vs-r2d', 'vs-r2f', 'vs-d2c', 'bs-workplace', 'pl-chain']),
    );
    // Production and the tools that do not read configuration items keep running.
    for (const id of ['ac-tms', 'ac-tracking', 'ac-itsm', 'ac-ci', 'ac-cd', 'ac-portal', 'ac-fulfil', 'ac-monitor']) expect(ids, id).not.toContain(id);
    expect(blockedIds(r)).toEqual(['ac-monitor']);
  },
  'scn-it-incidents': (r) => {
    const count = counter(r);
    expect(count('ap-filter')).toBe(48);
    expect(count('ev-selfhealed') + count('ap-open')).toBe(48);
    // Every incident is closed exactly once; a failed confirmation loops back to diagnosis.
    expect(count('ev-closed')).toBe(count('ap-open'));
    expect(count('bp-diagnose')).toBe(count('ap-open') + 2);
    expect(count('bp-workaround') + count('bp-rollback') + count('bp-hotfix')).toBe(count('bp-diagnose'));
    expect(count('bp-verify')).toBe(count('bp-diagnose'));
    // The fix path: the AND junction waits for the tested fix and the emergency approval.
    expect(count('bp-hotfix')).toBe(5);
    expect(count('bp-emergency')).toBe(count('bp-hotfix'));
    expect(count('bp-deployfix')).toBe(count('bp-hotfix'));
    expectJoinWaits(r, ['bp-hotfix', 'bp-emergency'], 'bp-deployfix');
  },
  'scn-it-desk-phone': (r) => {
    if (r.mode !== 'capacity') throw new Error(r.mode);
    expect(r.conservation.holds).toBe(true);
    expect(station(r, 'ro-agent').utilization).toBeLessThan(0.97);
    expect(station(r, 'ro-fulfiller').utilization).toBeGreaterThan(0.95);
    expect(station(r, 'ro-fulfiller').maxQueue).toBeGreaterThan(30);
    expect(r.warnings.some((w) => w.includes('ro-fulfiller') || w.includes('unstable'))).toBe(true);
  },
  'scn-it-desk-portal': (r) => {
    if (r.mode !== 'capacity') throw new Error(r.mode);
    expect(r.conservation.holds).toBe(true);
    expect(r.warnings).toEqual([]);
    expect(station(r, 'ro-fulfiller').utilization).toBeLessThan(0.7);
    expect(station(r, 'ro-fulfiller').maxQueue).toBeLessThan(10);
    expect(r.endToEnd.meanLatency).toBeLessThan(20);
  },
  'scn-it-risk': (r, p) => {
    if (r.mode !== 'monte-carlo-risk') throw new Error(r.mode);
    expectAnalyticMean(p, r);
    const byShare = [...r.perElement].sort((a, b) => b.share - a.share).map((e) => e.elementId);
    expect(byShare[0]).toBe('bp-deploy');
    expect(byShare.indexOf('vs-d2c')).toBeLessThan(byShare.indexOf('vs-r2d'));
    expect(byShare.indexOf('vs-r2d')).toBeLessThan(byShare.indexOf('vs-r2f'));
  },
  'scn-it-roadmap': (r) => {
    if (r.mode !== 'migration') throw new Error(r.mode);
    expect(reachedAt(r, 'pl-silos')).toBe(0);
    expect(reachedAt(r, 'pl-connected')).toBe(9);
    expect(reachedAt(r, 'pl-chain')).toBe(13);
    expect(r.conflicts).toEqual([expect.objectContaining({ kind: 'fixed-start-before-prerequisite' })]);
    expect(r.schedule.find((s) => s.workPackageId === 'wp-audit')).toMatchObject({ start: 8, finish: 9 });
    expect(r.schedule.filter((s) => s.critical).map((s) => s.workPackageId)).toEqual(expect.arrayContaining(['wp-pipeline', 'wp-trace', 'wp-policy']));
  },
  // ── DevOps: from commit to customer ──
  'scn-dev-day': (r) => {
    if (r.mode !== 'behaviour') throw new Error(r.mode);
    const count = counter(r);
    expect(count('bp-merge')).toBe(30);
    // Gate failures and rollbacks meet at the OR junction; every one comes back as a fix.
    expect(count('st-report')).toBe(3);
    expect(count('st-rollback')).toBe(2);
    expect(count('bp-fix')).toBe(count('st-report') + count('st-rollback'));
    // Merges and merged fixes both run the pipeline.
    expect(count('ev-merged')).toBe(count('bp-merge') + count('bp-fix'));
    for (const id of ['st-build', 'st-unit', 'st-contract', 'st-scan', 'st-gate']) expect(count(id), id).toBe(35);
    expect(count('st-sign')).toBe(count('st-gate') - count('st-report'));
    expect(count('st-promote')).toBe(count('st-analyse') - count('st-rollback'));
    expect(count('ev-live')).toBe(30);
    expectJoinWaits(r, ['st-unit', 'st-contract', 'st-scan'], 'st-gate');
    const live = r.trace.filter((e) => e.kind === 'complete' && e.elementId === 'ev-live').map((e) => e.time);
    expect(Math.min(...live)).toBeGreaterThan(50);
    expect(Math.min(...live)).toBeLessThan(70);
    expect(Math.max(...live)).toBeGreaterThan(510);
    expect(Math.max(...live)).toBeLessThan(570);
    for (const id of ['bp-code', 'bp-review', 'bp-assess', 'vs-plan']) expect(count(id), id).toBe(0);
  },
  'scn-dev-runners-peak': (r) => {
    if (r.mode !== 'capacity') throw new Error(r.mode);
    expect(r.conservation.holds).toBe(true);
    expect(r.conservation.arrived).toBe(216);
    const runners = station(r, 'nd-runners');
    expect(runners.utilization).toBeGreaterThan(0.98);
    expect(runners.maxQueue).toBe(20);
    expect(runners.dropped).toBe(15);
    expect(runners.meanWait).toBeGreaterThan(14);
    expect(runners.meanWait).toBeLessThan(20);
    expect(r.endToEnd.p95).toBeGreaterThan(40);
    expect(station(r, 'ac-ci').utilization).toBeLessThan(0.05);
    expect(station(r, 'ac-registry').utilization).toBeLessThan(0.2);
  },
  'scn-dev-runners-cache': (r) => {
    if (r.mode !== 'capacity') throw new Error(r.mode);
    expect(r.conservation.holds).toBe(true);
    expect(r.conservation.arrived).toBe(216);
    const runners = station(r, 'nd-runners');
    expect(runners.utilization).toBeGreaterThan(0.4);
    expect(runners.utilization).toBeLessThan(0.5);
    expect(runners.dropped).toBe(0);
    expect(runners.maxQueue).toBe(0);
    expect(r.endToEnd.p95).toBeGreaterThan(8);
    expect(r.endToEnd.p95).toBeLessThan(10);
  },
  'scn-dev-flags': (r) => {
    const ids = affectedIds(r);
    expect([...ids].sort()).toEqual(['ac-flags', 'as-flagadmin', 'as-flagrules', 'bp-release', 'do-flags', 'go-flow', 'oc-freq', 'pl-cd', 'rq-flags']);
    expect([...new Set(blockedIds(r))].sort()).toEqual(['ac-sdk', 'bp-mitigate']);
    for (const id of ['ac-sdk', 'as-flageval', 'ac-web', 'ac-api', 'ac-pay', 'as-web', 'as-booking', 'as-pay', 'bp-mitigate', 'bp-verify', 'ev-resolved']) {
      expect(ids, id).not.toContain(id);
    }
  },
  'scn-dev-budget': (r, p) => {
    if (r.mode !== 'monte-carlo-risk') throw new Error(r.mode);
    expectAnalyticMean(p, r);
    expect(r.summary.mean).toBeGreaterThan(170);
    expect(r.summary.mean).toBeLessThan(185);
    const byShare = [...r.perElement].sort((a, b) => b.share - a.share);
    expect(byShare.slice(0, 2).map((e) => e.elementId)).toEqual(['st-promote', 'ac-pay']);
    expect(byShare[0].share).toBeGreaterThan(0.6);
    expect(byShare[0].share).toBeLessThan(0.75);
    const median = r.quantiles.find((q) => q.p === 0.5)!.value;
    expect(median).toBeGreaterThan(125);
    expect(median).toBeLessThan(145);
    const over = (t: number) => r.exceedance.find((e) => e.threshold === t)!.probability;
    expect(over(263)).toBeGreaterThan(0.16);
    expect(over(263)).toBeLessThan(0.21);
    expect(over(526)).toBeGreaterThan(0.03);
    expect(over(526)).toBeLessThan(0.05);
    expect(over(1_000)).toBeLessThan(over(526));
  },
  'scn-dev-roadmap': (r) => {
    if (r.mode !== 'migration') throw new Error(r.mode);
    expect(r.conflicts).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(reachedAt(r, 'pl-train')).toBe(0);
    expect(reachedAt(r, 'pl-weekly')).toBe(8);
    expect(reachedAt(r, 'pl-cd')).toBe(17);
    const at = (id: string) => r.schedule.find((s) => s.workPackageId === id);
    expect(at('wp-pipeline')).toMatchObject({ start: 5, finish: 8 });
    expect(at('wp-oncall')).toMatchObject({ start: 4, finish: 6 });
    expect(at('wp-flags')).toMatchObject({ start: 6, finish: 8 });
    expect(at('wp-canary')).toMatchObject({ start: 11, finish: 14 });
    expect(at('wp-retire')).toMatchObject({ start: 16, finish: 17 });
  },

  // ── Platform engineering ──
  'scn-plat-control-plane': (r) => {
    const ids = affectedIds(r);
    expect(ids).toHaveLength(47);
    expect(ids).toEqual(
      expect.arrayContaining([
        'ts-api', 'ss-gitops', 'ac-orchestrator', 'ap-repo', 'ap-namespace', 'ap-deploy', 'bp-golden', 'bs-golden', 'bs-envs', 'ro-dev',
        'go-fast', 'go-self', 'nd-prod', 'lo-region', 'pl-tickets', 'pl-paved', 'pl-product',
      ]),
    );
    // Running workloads keep running: the namespaces stop the spread.
    expect(blockedIds(r).sort()).toEqual(['nd-ns-billing', 'nd-ns-booking', 'nd-ns-driver', 'nd-ns-optim', 'nd-ns-pricing', 'nd-ns-tracking']);
    for (const id of ['ac-booking', 'ac-tracking', 'ac-billing', 'ac-pricing', 'ac-driver', 'ac-optimiser', 'bs-book', 'bs-track', 'bs-invoice', 'ba-customers']) {
      expect(ids, id).not.toContain(id);
    }
    // The ticket path does not use the cluster API.
    for (const id of ['bp-ticket', 'ss-iac', 'ts-infra', 'ac-tickets']) expect(ids, id).not.toContain(id);
    expect(r.warnings.some((w) => w.includes('cycle'))).toBe(true);
  },
  'scn-plat-golden-path': (r) => {
    const count = counter(r);
    expect(count('ev-need')).toBe(12);
    for (const id of ['bp-choose', 'ap-scaffold', 'ap-repo', 'ap-namespace', 'ap-identity', 'ap-observe', 'ap-deploy', 'ev-live']) expect(count(id), id).toBe(12);
    // Every request is checked once, plus once more after each fix.
    expect(count('ap-policy')).toBe(16);
    expect(count('bp-fix')).toBe(4);
    expect(count('bp-exception')).toBe(2);
    expect(count('ap-policy')).toBe(12 + count('bp-fix'));
    expectJunctionWaits(r, ['ap-repo', 'ap-namespace', 'ap-identity', 'ap-observe'], 'j-join', 'j-recheck');
    if (r.mode !== 'behaviour') throw new Error(r.mode);
    const lastLive = Math.max(...r.trace.filter((e) => e.kind === 'complete' && e.elementId === 'ev-live').map((e) => e.time));
    expect(lastLive).toBeGreaterThan(3000);
    expect(lastLive).toBeLessThan(3200);
    expect(r.warnings.some((w) => w.includes('never activated'))).toBe(true);
  },
  'scn-plat-tickets': (r) => {
    if (r.mode !== 'capacity') throw new Error(r.mode);
    expect(r.conservation.holds).toBe(true);
    const pe = station(r, 'ro-pe');
    expect(pe.utilization).toBeGreaterThan(0.88);
    expect(pe.utilization).toBeLessThan(0.96);
    expect(pe.maxQueue).toBe(18);
    expect(pe.meanWait).toBeGreaterThan(3);
    expect(pe.dropped).toBe(0);
    expect(r.endToEnd.meanLatency).toBeGreaterThan(7);
    expect(r.endToEnd.meanLatency).toBeLessThan(8.5);
    expect(r.endToEnd.p95).toBeGreaterThan(12);
    expect(r.endToEnd.p95).toBeLessThan(16);
    expect(station(r, 'ss-iac').utilization).toBeLessThan(0.1);
  },
  'scn-plat-selfservice': (r) => {
    if (r.mode !== 'capacity') throw new Error(r.mode);
    expect(r.conservation.holds).toBe(true);
    expect(r.conservation.dropped).toBe(0);
    const pe = station(r, 'ro-pe');
    expect(pe.utilization).toBeGreaterThan(0.1);
    expect(pe.utilization).toBeLessThan(0.2);
    expect(pe.maxQueue).toBeLessThanOrEqual(1);
    expect(r.endToEnd.meanLatency).toBeGreaterThan(0.6);
    expect(r.endToEnd.meanLatency).toBeLessThan(0.9);
    expect(r.endToEnd.p95).toBeLessThan(1.6);
  },
  'scn-plat-incidents': (r, p) => {
    if (r.mode !== 'monte-carlo-risk') throw new Error(r.mode);
    expectAnalyticMean(p, r);
    expect(r.summary.mean).toBeGreaterThan(75);
    expect(r.summary.mean).toBeLessThan(85);
    expect(r.quantiles.find((q) => q.p === 0.5)?.value).toBe(0);
    const p99 = r.quantiles.find((q) => q.p === 0.99)!.value;
    expect(p99).toBeGreaterThan(380);
    expect(p99).toBeLessThan(470);
    const over = (t: number) => r.exceedance.find((e) => e.threshold === t)!.probability;
    expect(over(50)).toBeGreaterThan(0.22);
    expect(over(50)).toBeLessThan(0.3);
    expect(over(200)).toBeGreaterThan(0.19);
    expect(over(200)).toBeLessThan(0.26);
    const byShare = [...r.perElement].sort((a, b) => b.share - a.share).map((e) => e.elementId);
    expect(byShare.slice(0, 2)).toEqual(['bs-book', 'ro-dev']);
    expect(byShare.at(-1)).toBe('ac-registry');
    // Booking and invoicing are reached by the same four risks, so they fail together.
    const rate = (id: string) => r.perElement.find((e) => e.elementId === id)!.occurrenceRate;
    expect(rate('bs-book')).toBe(rate('bs-invoice'));
    expect(rate('bs-track')).toBeLessThan(rate('bs-book'));
  },
  'scn-plat-roadmap': (r) => {
    if (r.mode !== 'migration') throw new Error(r.mode);
    expect(reachedAt(r, 'pl-tickets')).toBe(0);
    expect(reachedAt(r, 'pl-paved')).toBe(8);
    expect(reachedAt(r, 'pl-product')).toBe(18);
    expect(r.conflicts).toEqual([expect.objectContaining({ kind: 'fixed-start-before-prerequisite', ids: ['wp-retire', 'wp-migrate'] })]);
    const at = (id: string) => r.schedule.find((s) => s.workPackageId === id);
    expect(at('wp-paths')).toMatchObject({ start: 5, finish: 8 });
    expect(at('wp-policy')).toMatchObject({ start: 9, finish: 13 });
    expect(at('wp-showback')).toMatchObject({ start: 12, finish: 15 });
    expect(at('wp-migrate')).toMatchObject({ start: 8, finish: 18 });
    expect(at('wp-retire')).toMatchObject({ start: 17, finish: 18 });
    expect(r.schedule.filter((s) => s.critical).map((s) => s.workPackageId).sort()).toEqual(
      ['wp-catalogue', 'wp-gitops', 'wp-migrate', 'wp-paths', 'wp-portal', 'wp-retire'],
    );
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

  for (const ex of EXAMPLES.filter((e) => e.status === 'available')) describeExample(ex, EXPECT);
});
