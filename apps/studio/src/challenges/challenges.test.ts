import { describe, expect, it } from 'vitest';
import { elementType, parseProject, type Project } from '@hexarch/archimate-core';
import { validateProject } from '@hexarch/archimate-rules';
import { VIEW_CATALOGUE } from '@hexarch/archimate-views';
import { validateScenario, type CapacityRunRecord, type RiskRunRecord } from '@hexarch/simulation';
import {
  applyFixes,
  archiName,
  checkComparison,
  checkConnectMulti,
  checkImpactAffected,
  checkImpactPath,
  checkImpactWhy,
  checkRelationshipChoice,
  checkRepair,
  checkSelection,
  checkViewFilter,
  comparisonClaimHolds,
  comparisonDef,
  comparisonRows,
  comparisonRuns,
  defaultFixes,
  expectedConnectMulti,
  expectedImpact,
  expectedViewElements,
  fixLabel,
  impactClaimHolds,
  impactPath,
  impactRun,
  passingFixes,
  runNow,
  type RepairFix,
} from './check.ts';
import { adviceDesk, brokenEnrolment, brokenLibraryHosting, feePayment, libraryLoans, timetablePublishing } from './fixtures.ts';
import {
  CHALLENGE_TYPES,
  COMPARISONS,
  COMPARISON_TASKS,
  CONNECT_MULTI_TASKS,
  CONNECT_TASKS,
  IMPACT_SCENARIO,
  IMPACT_TASKS,
  REPAIR_TASKS,
  SELECTION_TASKS,
  VIEW_TASKS,
  type ImpactTask,
} from './tasks.ts';

const errorsOf = (p: Project) => validateProject(p).filter((d) => d.severity === 'error');
const sorted = (xs: string[]) => [...xs].sort();

describe('challenge fixtures', () => {
  const valid: [string, () => Project][] = [
    ['library loans', libraryLoans],
    ['timetable publishing', timetablePublishing],
    ['advice desk', adviceDesk],
    ['fee payment', feePayment],
  ];
  for (const [name, build] of valid) {
    it(`${name} parses and validates with zero errors`, () => {
      const p = build();
      expect(parseProject(JSON.parse(JSON.stringify(p))).ok).toBe(true);
      expect(errorsOf(p)).toEqual([]);
    });
    it(`${name} is deterministic`, () => {
      expect(build()).toEqual(build());
    });
  }

  it('the broken models report exactly their repair problems as errors', () => {
    for (const task of REPAIR_TASKS) {
      const p = task.build();
      expect(parseProject(JSON.parse(JSON.stringify(p))).ok).toBe(true);
      const errs = errorsOf(p);
      expect(errs.map((d) => d.code)).toEqual(task.problems.map(() => 'E-REL-001'));
      expect(sorted(errs.map((d) => d.affected[0]))).toEqual(sorted(task.problems.map((pr) => pr.relationshipId)));
    }
  });

  it('all six challenge types are defined, each with tasks', () => {
    expect(CHALLENGE_TYPES.map((t) => t.id)).toEqual(['selection', 'connect', 'repair', 'viewpoint', 'impact', 'comparison']);
    expect(SELECTION_TASKS.length).toBeGreaterThanOrEqual(3);
    expect(CONNECT_TASKS.length + CONNECT_MULTI_TASKS.length).toBeGreaterThanOrEqual(3);
    expect(REPAIR_TASKS.length).toBeGreaterThanOrEqual(2);
    expect(VIEW_TASKS.length).toBeGreaterThanOrEqual(3);
    expect(IMPACT_TASKS.length).toBeGreaterThanOrEqual(3);
    expect(COMPARISON_TASKS.length).toBeGreaterThanOrEqual(3);
  });
});

describe('selection', () => {
  it('offers known types and accepts the listed equivalents', () => {
    for (const t of SELECTION_TASKS) {
      for (const o of t.options) expect(elementType('archimate-4', o), `${t.id}: ${o}`).toBeDefined();
      for (const a of t.accept) expect(t.options, t.id).toContain(a.typeId);
      for (const o of t.options) {
        const fb = checkSelection(t, o);
        expect(fb.outcome, `${t.id}: ${o}`).toBe(t.accept.some((a) => a.typeId === o) ? 'correct' : 'incorrect');
        if (fb.outcome === 'incorrect') expect(fb.repair).toBeTruthy();
      }
    }
  });

  it('pins the accepted answers and the Archi (3.2) names', () => {
    expect(Object.fromEntries(SELECTION_TASKS.map((t) => [t.id, t.accept.map((a) => a.typeId)]))).toEqual({
      'sel-portal': ['application-interface', 'business-interface'],
      'sel-marking': ['process'],
      'sel-lending': ['capability'],
      'sel-residency': ['requirement', 'principle'],
      'sel-advisor': ['role'],
    });
    const archi = (id: string) => checkSelection(SELECTION_TASKS.find((t) => t.id === id)!, SELECTION_TASKS.find((t) => t.id === id)!.accept[0].typeId).items?.[0].text;
    expect(archi('sel-marking')).toBe('In Archi (ArchiMate 3.2): Business Process.');
    expect(archi('sel-advisor')).toBe('In Archi (ArchiMate 3.2): Business Role.');
    expect(archi('sel-portal')).toBe('In Archi (ArchiMate 3.2): Application Interface.');
    expect(archiName('process')).toBe('Business/Application/Technology Process (by domain context)');
    expect(archiName('event')).toBe('Business/Application/Technology/Implementation Event (by domain context)');
    expect(archiName('service', 'technology')).toBe('Technology Service');
  });
});

describe('connect from and to', () => {
  it('choose a relationship: legality first, then the statement', () => {
    const c2 = CONNECT_TASKS.find((t) => t.id === 'c2')!;
    expect(checkRelationshipChoice(c2, 'assignment').outcome).toBe('correct');
    expect(checkRelationshipChoice(c2, 'realization').outcome).toBe('incorrect'); // not permitted by the provisional rules
    expect(checkRelationshipChoice(c2, 'serving').outcome).toBe('incorrect');
    const c5 = CONNECT_TASKS.find((t) => t.id === 'c5')!;
    expect(checkRelationshipChoice(c5, 'realization').outcome).toBe('correct');
    expect(checkRelationshipChoice(c5, 'influence').outcome).toBe('correct');
    expect(checkRelationshipChoice(c5, 'association').outcome).toBe('partial');
    // Every task has at least one accepted answer.
    for (const t of CONNECT_TASKS) expect(t.intent.some((r) => checkRelationshipChoice(t, r).outcome === 'correct'), t.id).toBe(true);
  });

  it('pins the multi-select answers computed by the rule engine', () => {
    const expected = Object.fromEntries(CONNECT_MULTI_TASKS.map((t) => [t.id, expectedConnectMulti(t)]));
    expect(expected).toEqual({
      'cm-serve': ['process', 'business-actor', 'application-component'],
      'cm-perform': ['function', 'process', 'event'],
      'cm-realize-req': ['application-component', 'process', 'work-package', 'capability'],
      'cm-access': ['process', 'function', 'application-component'],
      'cm-handover': ['triggering', 'flow'],
    });
    for (const t of CONNECT_MULTI_TASKS) {
      expect(expected[t.id].length, t.id).toBeGreaterThan(1);
      expect(expected[t.id].length, t.id).toBeLessThan(t.candidates.length);
    }
  });

  it('multi-select feedback separates illegal, missing and extra choices', () => {
    const serve = CONNECT_MULTI_TASKS.find((t) => t.id === 'cm-serve')!;
    expect(checkConnectMulti(serve, expectedConnectMulti(serve)).outcome).toBe('correct');
    const wrong = checkConnectMulti(serve, ['process', 'goal']);
    expect(wrong.outcome).toBe('incorrect');
    expect(wrong.items?.filter((i) => i.kind === 'error')).toHaveLength(1);
    expect(wrong.items?.filter((i) => i.kind === 'missing')).toHaveLength(2);
    expect(checkConnectMulti(serve, ['process']).outcome).toBe('partial');
    const handover = CONNECT_MULTI_TASKS.find((t) => t.id === 'cm-handover')!;
    const extra = checkConnectMulti(handover, ['triggering', 'flow', 'serving']);
    expect(extra.outcome).toBe('partial');
    expect(extra.items).toEqual([expect.objectContaining({ kind: 'extra' })]);
  });
});

describe('model repair', () => {
  const fix = (task: (typeof REPAIR_TASKS)[number], p: Project, patch: Record<string, Partial<RepairFix>>) => {
    const base = defaultFixes(task, p);
    for (const [rid, f] of Object.entries(patch)) base[rid] = { ...base[rid], ...f };
    return base;
  };

  it('leaving the model as it is fails on legality', () => {
    for (const task of REPAIR_TASKS) {
      const p = task.build();
      const fb = checkRepair(task, p, defaultFixes(task, p));
      expect(fb.outcome).toBe('incorrect');
      expect(fb.errors).toHaveLength(task.problems.length);
    }
  });

  it('accepts every legal fix that keeps the intent, and nothing else', () => {
    const enrol = REPAIR_TASKS[0];
    const p = enrol.build();
    const before = JSON.stringify(p);
    const good = fix(enrol, p, { 'r-bad-serving': { reverse: true }, 'r-bad-perform': { type: 'assignment' }, 'r-bad-contribute': { type: 'realization' } });
    const fb = checkRepair(enrol, p, good);
    expect(fb.outcome).toBe('correct');
    expect(errorsOf(fb.repaired)).toEqual([]);
    // Equivalent fix: influence instead of realization.
    expect(checkRepair(enrol, p, { ...good, 'r-bad-contribute': { ...good['r-bad-contribute'], type: 'influence' } }).outcome).toBe('correct');
    // Legal, but the intent is lost: removal, or a permitted type that says something else.
    expect(checkRepair(enrol, p, { ...good, 'r-bad-perform': { ...good['r-bad-perform'], remove: true } }).outcome).toBe('partial');
    expect(checkRepair(enrol, p, { ...good, 'r-bad-serving': { remove: false, reverse: false, type: 'realization' } }).outcome).toBe('partial');
    // Serving is permitted (as a derived relationship) but says something else; access is not permitted at all.
    expect(checkRepair(enrol, p, { ...good, 'r-bad-perform': { remove: false, reverse: false, type: 'serving' } }).outcome).toBe('partial');
    expect(checkRepair(enrol, p, { ...good, 'r-bad-perform': { remove: false, reverse: false, type: 'access' } }).outcome).toBe('incorrect');
    // The fixture itself is never changed.
    expect(JSON.stringify(p)).toBe(before);
  });

  it('pins the passing fixes for each problem', () => {
    const summary = Object.fromEntries(
      REPAIR_TASKS.flatMap((task) => {
        const p = task.build();
        return task.problems.map((pr) => [pr.relationshipId, passingFixes(p, pr).map((f) => fixLabel(f, p.relationships[pr.relationshipId].type))]);
      }),
    );
    expect(summary).toEqual({
      'r-bad-serving': ['Reverse the direction'],
      'r-bad-perform': ['Change to Assignment'],
      'r-bad-contribute': ['Change to Realization', 'Change to Influence'],
      'r-bad-hosts': ['Change to Serving'],
      'r-bad-runs-on': ['Reverse the direction', 'Change to Aggregation and reverse the direction', 'Change to Assignment and reverse the direction'],
    });
    // Applying all first passing fixes gives a valid model in each task.
    for (const task of REPAIR_TASKS) {
      const p = task.build();
      const fixes = Object.fromEntries(task.problems.map((pr) => [pr.relationshipId, passingFixes(p, pr)[0]]));
      expect(errorsOf(applyFixes(p, fixes))).toEqual([]);
      expect(checkRepair(task, p, fixes).outcome).toBe('correct');
    }
  });

  it('hosting: change type and reverse together', () => {
    const task = REPAIR_TASKS[1];
    const p = brokenLibraryHosting();
    const fixes = fix(task, p, { 'r-bad-hosts': { type: 'serving' }, 'r-bad-runs-on': { type: 'assignment', reverse: true } });
    expect(checkRepair(task, p, fixes).outcome).toBe('correct');
    expect(checkRepair(task, p, fix(task, p, { 'r-bad-hosts': { type: 'serving' }, 'r-bad-runs-on': { type: 'serving' } })).outcome).toBe('partial');
    expect(checkRepair(task, p, fix(task, p, { 'r-bad-hosts': { type: 'serving' }, 'r-bad-runs-on': { type: 'assignment' } })).outcome).toBe('incorrect');
    expect(brokenEnrolment()).toEqual(REPAIR_TASKS[0].build());
  });
});

describe('view filtering (HEXarch-generated views)', () => {
  it('uses catalogue entries that need no extra input', () => {
    for (const t of VIEW_TASKS) {
      const entry = VIEW_CATALOGUE.find((e) => e.id === t.catalogueId);
      expect(entry, t.id).toBeDefined();
      expect(entry!.needs, t.id).toBeUndefined();
    }
  });

  it('pins the expected elements computed from the catalogue query', () => {
    expect(Object.fromEntries(VIEW_TASKS.map((t) => [t.id, sorted(expectedViewElements(t))]))).toEqual({
      'vf-information': ['app-catalogue', 'art-catalogue', 'bo-loan', 'do-loan', 'fn-loans', 'proc-lend'],
      'vf-services': ['actor-member', 'fn-loans', 'proc-lend', 'svc-loan', 'svc-search'],
      'vf-technology': ['art-catalogue', 'node-library', 'sys-db'],
      'vf-motivation': ['goal-find', 'req-fast', 'svc-search'],
    });
  });

  it('reports missing and extra elements', () => {
    const t = VIEW_TASKS[0];
    expect(checkViewFilter(t, expectedViewElements(t)).outcome).toBe('correct');
    const fb = checkViewFilter(t, ['bo-loan', 'do-loan', 'art-catalogue', 'node-library']);
    expect(fb.outcome).toBe('incorrect');
    expect(fb.items?.filter((i) => i.kind === 'missing').map((i) => i.text)).toEqual([
      expect.stringContaining('Lend a book'),
      expect.stringContaining('Library catalogue system'),
      expect.stringContaining('Manage loans'),
    ]);
    expect(fb.items?.filter((i) => i.kind === 'extra')).toEqual([expect.objectContaining({ text: expect.stringContaining('Library server') })]);
    expect(checkViewFilter(t, ['bo-loan']).outcome).toBe('partial');
  });
});

describe('impact interpretation', () => {
  it('the scenario validates and the run is deterministic', () => {
    const p = timetablePublishing();
    expect(validateScenario(p, IMPACT_SCENARIO.spec)).toEqual([]);
    const a = runNow(p, IMPACT_SCENARIO.spec, 'x');
    const b = runNow(p, IMPACT_SCENARIO.spec, 'x');
    expect(a).toEqual(b);
  });

  it('pins the engine result the tasks are checked against', () => {
    const { run } = impactRun();
    expect(run.termination).toBe('queue-empty');
    expect(run.affected.map((a) => [a.elementId, a.firstTime])).toEqual([
      ['node-timetable', 0],
      ['art-timetable', 0.25],
      ['app-timetable', 0.5],
      ['fn-publish', 0.75],
      ['svc-timetable', 1],
      ['do-timetable', 1.25],
      ['proc-plan', 1.5],
      ['proc-attend', 2.5],
    ]);
    const affected = IMPACT_TASKS.filter((t): t is Extract<ImpactTask, { kind: 'affected' }> => t.kind === 'affected');
    expect(affected.map((t) => expectedImpact(t))).toEqual([
      ['art-timetable', 'app-timetable', 'fn-publish', 'svc-timetable', 'do-timetable', 'proc-plan', 'proc-attend'],
      ['art-timetable', 'app-timetable', 'fn-publish', 'svc-timetable'],
    ]);
  });

  it('exactly one path option matches the engine, and exactly one explanation holds', () => {
    const { project, run } = impactRun();
    const path = IMPACT_TASKS.find((t) => t.kind === 'path')!;
    if (path.kind !== 'path') throw new Error();
    const truth = impactPath(run, path.targetId).join('>');
    expect(path.options.filter((o) => o.path.join('>') === truth).map((o) => o.id)).toEqual(['b']);
    expect(checkImpactPath(path, 'b').outcome).toBe('correct');
    expect(checkImpactPath(path, 'a').message).toContain('no relationship');
    expect(checkImpactPath(path, 'd').message).toContain('read access');
    const why = IMPACT_TASKS.find((t) => t.kind === 'why')!;
    if (why.kind !== 'why') throw new Error();
    expect(why.options.filter((o) => impactClaimHolds(o.claim, project, run)).map((o) => o.id)).toEqual(['c']);
    expect(checkImpactWhy(why, 'c').outcome).toBe('correct');
    expect(checkImpactWhy(why, 'b').message).toContain('Published timetable');
  });

  it('explains missing, extra and late elements', () => {
    const [all, early] = IMPACT_TASKS as Extract<ImpactTask, { kind: 'affected' }>[];
    const fb = checkImpactAffected(all, ['art-timetable', 'app-timetable', 'do-rooms', 'actor-student']);
    expect(fb.outcome).toBe('incorrect');
    const extra = fb.items!.filter((i) => i.kind === 'extra').map((i) => i.text);
    expect(extra[0]).toContain('read access carries impact from the data to the reader');
    expect(extra[1]).toContain('from source to target only');
    const late = checkImpactAffected(early, ['art-timetable', 'app-timetable', 'fn-publish', 'svc-timetable', 'proc-plan']);
    expect(late.items).toEqual([expect.objectContaining({ kind: 'extra', text: expect.stringContaining('only at 1.5 h') })]);
  });
});

describe('scenario comparison', () => {
  it('both scenarios of each comparison validate', () => {
    for (const def of COMPARISONS) {
      const p = def.build();
      expect(validateScenario(p, def.a.spec)).toEqual([]);
      expect(validateScenario(p, def.b.spec)).toEqual([]);
      expect(comparisonRows(def).length).toBeGreaterThan(3);
    }
  });

  it('pins the run numbers the answers depend on', () => {
    const advice = comparisonRuns(comparisonDef('advice'));
    const wa = (advice.a as CapacityRunRecord).stations.map((s) => [s.elementId, s.servers, +s.utilization.toFixed(3), +s.meanWait.toFixed(2)]);
    const wb = (advice.b as CapacityRunRecord).stations.map((s) => [s.elementId, s.servers, +s.utilization.toFixed(3), +s.meanWait.toFixed(2)]);
    expect(wa).toEqual([
      ['proc-advise', 2, 0.874, 10.63],
      ['app-records', 1, 0.153, 0.18],
    ]);
    expect(wb).toEqual([
      ['proc-advise', 3, 0.582, 1.23],
      ['app-records', 1, 0.153, 0.2],
    ]);
    const fees = comparisonRuns(comparisonDef('fees'));
    const ra = fees.a as RiskRunRecord;
    const rb = fees.b as RiskRunRecord;
    expect([+ra.summary.mean.toFixed(2), +rb.summary.mean.toFixed(2)]).toEqual([1.63, 1.28]);
    expect([+ra.summary.pAnyLoss.toFixed(3), +rb.summary.pAnyLoss.toFixed(3)]).toEqual([0.215, 0.135]);
    const desk = comparisonRuns(comparisonDef('desk'));
    const da = (desk.a as CapacityRunRecord).stations.map((s) => [s.elementId, s.servers, +s.utilization.toFixed(3), +s.meanWait.toFixed(1)]);
    const db = (desk.b as CapacityRunRecord).stations.map((s) => [s.elementId, s.servers, +s.utilization.toFixed(3), +s.meanWait.toFixed(1)]);
    expect(da).toEqual([
      ['ro-agent', 5, 0.942, 6.4],
      ['ro-fulfiller', 8, 0.998, 39.7],
    ]);
    expect(db).toEqual([
      ['ac-portal', 100, 0, 0],
      ['ac-fulfil', 20, 0.049, 0],
      ['ro-fulfiller', 8, 0.563, 0.1],
    ]);
    expect([(desk.a as CapacityRunRecord).stations[0].arrived, (desk.b as CapacityRunRecord).stations[0].arrived]).toEqual([299, 299]);
  });

  it('exactly one statement holds per task, computed from the two runs', () => {
    const correct = Object.fromEntries(
      COMPARISON_TASKS.map((t) => {
        const { a, b } = comparisonRuns(comparisonDef(t.comparisonId));
        return [t.id, t.options.filter((o) => comparisonClaimHolds(o.claim, a, b)).map((o) => o.id)];
      }),
    );
    expect(correct).toEqual({ 'cmp-wait': ['c'], 'cmp-why': ['c'], 'cmp-mean-loss': ['b'], 'cmp-bad-terms': ['c'], 'cmp-desk-wait': ['a'], 'cmp-desk-why': ['b'] });
    for (const t of COMPARISON_TASKS) {
      expect(checkComparison(t, correct[t.id][0]).outcome).toBe('correct');
      for (const o of t.options.filter((x) => x.id !== correct[t.id][0])) {
        const fb = checkComparison(t, o.id);
        expect(fb.outcome).toBe('incorrect');
        expect(fb.message).toMatch(/\d/);
      }
    }
  });
});
