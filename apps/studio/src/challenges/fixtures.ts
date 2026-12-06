import {
  addConnectionToView,
  addElement,
  addNodeToView,
  addRelationship,
  createProject,
  type DomainId,
  type Project,
  type RelationshipType,
} from '@hexarch/archimate-core';
import type { CapacityParams, ImpactScenarioParams, RiskParams, ScenarioSpec } from '@hexarch/simulation';
import { buildItValueChain, IT_SCENARIOS } from '../examples/itvaluechain.ts';

/**
 * Compact, deterministic models for the formative challenges (PLAN.md 2.12). Every model is
 * original and synthetic, written for HEXarch; none is taken from a published case study.
 * Built in code with fixed ids and positions, so the same fixture always gives the same
 * answers. One comparison reuses the IT value chain case study and two of its scenarios. All fixtures except `brokenEnrolment` and `brokenLibraryHosting` validate with zero
 * errors (see challenges.test.ts).
 */

export interface FixtureElement {
  id: string;
  type: string;
  name: string;
  ctx?: DomainId;
  doc?: string;
  /** Grid cell [column, row] in the fixture's single view. */
  at: [number, number];
}

export interface FixtureRelationship {
  id: string;
  type: RelationshipType;
  s: string;
  t: string;
  accessMode?: 'read' | 'write' | 'readwrite' | 'access';
  name?: string;
  /** Bendpoints as grid positions [column, row] (fractions allowed), to route around boxes. */
  via?: [number, number][];
}

const NOW = '2026-12-04T00:00:00.000Z';
const NODE_W = 140;
const NODE_H = 60;
const COL = 190;
const ROW = 100;

/** Assemble a one-view project; occurrence ids are `occ-<element id>`, connection ids `con-<relationship id>`. */
export function buildFixture(def: { id: string; name: string; description: string; viewName: string; elements: FixtureElement[]; relationships: FixtureRelationship[] }): Project {
  const viewId = `view-${def.id}`;
  let p = createProject({ name: def.name, description: def.description, id: `prj-challenge-${def.id}`, now: NOW });
  p = { ...p, views: [{ ...p.views[0], id: viewId, name: def.viewName }], workspace: { ...p.workspace, lastViewId: viewId } };
  for (const e of def.elements) {
    p = addElement(p, { id: e.id, type: e.type, name: e.name, domainContext: e.ctx, documentation: e.doc ?? '' }).project;
    p = addNodeToView(p, viewId, { id: `occ-${e.id}`, conceptId: e.id, x: 20 + e.at[0] * COL, y: 20 + e.at[1] * ROW, w: NODE_W, h: NODE_H }).project;
  }
  for (const r of def.relationships) {
    p = addRelationship(p, {
      id: r.id,
      type: r.type,
      source: r.s,
      target: r.t,
      accessMode: r.accessMode,
      name: r.name,
      provenance: { origin: 'example', createdAt: NOW },
    }).project;
    const bendpoints = (r.via ?? []).map(([c, row]) => ({ x: 20 + c * COL + NODE_W / 2, y: 20 + row * ROW + NODE_H / 2 }));
    p = addConnectionToView(p, viewId, { id: `con-${r.id}`, relationshipId: r.id, sourceNodeId: `occ-${r.s}`, targetNodeId: `occ-${r.t}`, bendpoints }).project;
  }
  return p;
}

/* ── Viewpoint filtering: a small library model across all domains ─────────────── */

export function libraryLoans(): Project {
  return buildFixture({
    id: 'library-loans',
    name: 'Challenge — library loans',
    description: 'Original challenge model: lending books at a university library, from the member to the server.',
    viewName: 'Library loans',
    elements: [
      { id: 'actor-member', type: 'business-actor', name: 'Library member', at: [0, 0] },
      { id: 'svc-loan', type: 'service', name: 'Loan service', ctx: 'business', at: [1, 0] },
      { id: 'role-assistant', type: 'role', name: 'Loan desk assistant', ctx: 'business', at: [0, 1] },
      { id: 'proc-lend', type: 'process', name: 'Lend a book', ctx: 'business', at: [1, 1] },
      { id: 'bo-loan', type: 'business-object', name: 'Loan record', at: [2, 1] },
      { id: 'goal-find', type: 'goal', name: 'Members find books quickly', at: [3, 1] },
      { id: 'svc-search', type: 'service', name: 'Catalogue search service', ctx: 'application', at: [1, 2] },
      { id: 'req-fast', type: 'requirement', name: 'Search answers within 2 s', at: [3, 2] },
      { id: 'app-catalogue', type: 'application-component', name: 'Library catalogue system', at: [0, 3] },
      { id: 'fn-loans', type: 'function', name: 'Manage loans', ctx: 'application', at: [1, 3] },
      { id: 'do-loan', type: 'data-object', name: 'Loan data', at: [2, 3] },
      { id: 'art-catalogue', type: 'artifact', name: 'catalogue.war', at: [0, 4] },
      { id: 'node-library', type: 'node', name: 'Library server', at: [1, 4] },
      { id: 'sys-db', type: 'system-software', name: 'Catalogue database', at: [2, 4] },
    ],
    relationships: [
      { id: 'r-assistant-lend', type: 'assignment', s: 'role-assistant', t: 'proc-lend' },
      { id: 'r-lend-loan', type: 'realization', s: 'proc-lend', t: 'svc-loan' },
      { id: 'r-loan-member', type: 'serving', s: 'svc-loan', t: 'actor-member' },
      { id: 'r-lend-record', type: 'access', s: 'proc-lend', t: 'bo-loan', accessMode: 'write' },
      { id: 'r-search-lend', type: 'serving', s: 'svc-search', t: 'proc-lend' },
      { id: 'r-catalogue-loans', type: 'assignment', s: 'app-catalogue', t: 'fn-loans' },
      { id: 'r-loans-search', type: 'realization', s: 'fn-loans', t: 'svc-search' },
      { id: 'r-loans-data', type: 'access', s: 'fn-loans', t: 'do-loan', accessMode: 'write' },
      { id: 'r-data-record', type: 'realization', s: 'do-loan', t: 'bo-loan' },
      { id: 'r-search-req', type: 'realization', s: 'svc-search', t: 'req-fast' },
      { id: 'r-req-goal', type: 'realization', s: 'req-fast', t: 'goal-find' },
      { id: 'r-node-art', type: 'assignment', s: 'node-library', t: 'art-catalogue' },
      { id: 'r-art-catalogue', type: 'realization', s: 'art-catalogue', t: 'app-catalogue' },
      { id: 'r-node-db', type: 'assignment', s: 'node-library', t: 'sys-db' },
      // Routed through the gap between rows 3 and 4, clear of the server box.
      { id: 'r-db-catalogue', type: 'serving', s: 'sys-db', t: 'app-catalogue', via: [[2, 3.5], [0.2, 3.5]] },
    ],
  });
}

/* ── Model repair: deliberately broken models ────────────────────────────────── */

/** Three relationships the provisional rules do not permit (E-REL-001). */
export function brokenEnrolment(): Project {
  return buildFixture({
    id: 'broken-enrolment',
    name: 'Challenge — enrolment (needs repair)',
    description: 'Original challenge model with three relationships the rules do not permit. Repair them without losing what the model is meant to say.',
    viewName: 'Online enrolment',
    elements: [
      { id: 'actor-student', type: 'business-actor', name: 'Student', at: [0, 0] },
      { id: 'proc-enrol', type: 'process', name: 'Enrol for modules', ctx: 'business', at: [1, 0] },
      { id: 'req-anytime', type: 'requirement', name: 'Enrol online at any hour', at: [0, 1] },
      { id: 'svc-enrol', type: 'service', name: 'Enrolment service', ctx: 'application', at: [1, 1] },
      { id: 'app-portal', type: 'application-component', name: 'Enrolment portal', at: [0, 2] },
      { id: 'fn-record', type: 'function', name: 'Record enrolment', ctx: 'application', at: [1, 2] },
      { id: 'do-enrolment', type: 'data-object', name: 'Enrolment record', at: [2, 2] },
    ],
    relationships: [
      { id: 'r-student-enrol', type: 'assignment', s: 'actor-student', t: 'proc-enrol' },
      { id: 'r-record-svc', type: 'realization', s: 'fn-record', t: 'svc-enrol' },
      { id: 'r-record-data', type: 'access', s: 'fn-record', t: 'do-enrolment', accessMode: 'write' },
      // Broken on purpose:
      { id: 'r-bad-serving', type: 'serving', s: 'proc-enrol', t: 'svc-enrol' },
      { id: 'r-bad-perform', type: 'realization', s: 'app-portal', t: 'fn-record' },
      { id: 'r-bad-contribute', type: 'serving', s: 'app-portal', t: 'req-anytime' },
    ],
  });
}

/** Two relationships the provisional rules do not permit, in the technology domain. */
export function brokenLibraryHosting(): Project {
  return buildFixture({
    id: 'broken-hosting',
    name: 'Challenge — library hosting (needs repair)',
    description: 'Original challenge model with two relationships the rules do not permit.',
    viewName: 'Library hosting',
    elements: [
      { id: 'app-catalogue', type: 'application-component', name: 'Library catalogue system', at: [0, 0] },
      { id: 'node-library', type: 'node', name: 'Library server', at: [0, 1] },
      { id: 'sys-db', type: 'system-software', name: 'Catalogue database', at: [1, 1] },
    ],
    relationships: [
      { id: 'r-bad-hosts', type: 'assignment', s: 'node-library', t: 'app-catalogue' },
      { id: 'r-bad-runs-on', type: 'composition', s: 'sys-db', t: 'node-library' },
    ],
  });
}

/* ── Impact interpretation: timetable publishing ─────────────────────────────── */

export function timetablePublishing(): Project {
  return buildFixture({
    id: 'timetable',
    name: 'Challenge — timetable publishing',
    description: 'Original challenge model: how a server failure reaches the students who plan their week from the published timetable.',
    viewName: 'Timetable publishing',
    elements: [
      { id: 'actor-student', type: 'business-actor', name: 'Student', at: [0, 0] },
      { id: 'proc-plan', type: 'process', name: 'Plan my week', ctx: 'business', at: [1, 0] },
      { id: 'proc-attend', type: 'process', name: 'Attend lectures', ctx: 'business', at: [2, 0] },
      { id: 'svc-timetable', type: 'service', name: 'Timetable service', ctx: 'application', at: [1, 1] },
      { id: 'app-timetable', type: 'application-component', name: 'Timetabling system', at: [0, 2] },
      { id: 'fn-publish', type: 'function', name: 'Publish timetable', ctx: 'application', at: [1, 2] },
      { id: 'do-timetable', type: 'data-object', name: 'Published timetable', at: [2, 2] },
      { id: 'do-rooms', type: 'data-object', name: 'Room bookings', at: [1, 3] },
      { id: 'fn-book', type: 'function', name: 'Record room bookings', ctx: 'application', at: [2, 3] },
      { id: 'app-rooms', type: 'application-component', name: 'Room booking system', at: [3, 3] },
      { id: 'art-timetable', type: 'artifact', name: 'timetable.jar', at: [0, 4] },
      { id: 'node-timetable', type: 'node', name: 'Timetable server', at: [1, 4] },
    ],
    relationships: [
      { id: 'r-student-plan', type: 'assignment', s: 'actor-student', t: 'proc-plan' },
      { id: 'r-plan-attend', type: 'triggering', s: 'proc-plan', t: 'proc-attend' },
      { id: 'r-timetable-plan', type: 'serving', s: 'svc-timetable', t: 'proc-plan' },
      { id: 'r-publish-svc', type: 'realization', s: 'fn-publish', t: 'svc-timetable' },
      { id: 'r-app-publish', type: 'assignment', s: 'app-timetable', t: 'fn-publish' },
      { id: 'r-publish-data', type: 'access', s: 'fn-publish', t: 'do-timetable', accessMode: 'write' },
      { id: 'r-publish-rooms', type: 'access', s: 'fn-publish', t: 'do-rooms', accessMode: 'read' },
      { id: 'r-book-rooms', type: 'access', s: 'fn-book', t: 'do-rooms', accessMode: 'write' },
      { id: 'r-rooms-book', type: 'assignment', s: 'app-rooms', t: 'fn-book' },
      { id: 'r-node-art', type: 'assignment', s: 'node-timetable', t: 'art-timetable' },
      { id: 'r-art-app', type: 'realization', s: 'art-timetable', t: 'app-timetable' },
    ],
  });
}

/** Impact scenario on the timetable model: the server fails at 0 h; fixed delays per relationship type. */
export const TIMETABLE_SCENARIO: { name: string; spec: { mode: 'impact-propagation'; params: ImpactScenarioParams } } = {
  name: 'Timetable server fails at 0 h',
  spec: {
    mode: 'impact-propagation',
    params: {
      seeds: [{ elementId: 'node-timetable', time: 0 }],
      policyId: 'hexarch-impact-v1',
      delays: {
        serving: { kind: 'fixed', value: 0.5 },
        assignment: { kind: 'fixed', value: 0.25 },
        realization: { kind: 'fixed', value: 0.25 },
        access: { kind: 'fixed', value: 0.5 },
        composition: { kind: 'fixed', value: 0 },
        aggregation: { kind: 'fixed', value: 0 },
        triggering: { kind: 'fixed', value: 1 },
        flow: { kind: 'fixed', value: 1 },
      },
      resilient: [],
      maxTime: 24,
      maxEvents: 1_000,
      seed: 20261204,
      timeUnit: 'h',
    },
  },
};

/* ── Scenario comparison: advice desk capacity and supplier risk ─────────────── */

export function adviceDesk(): Project {
  return buildFixture({
    id: 'advice-desk',
    name: 'Challenge — study advice desk',
    description: 'Original challenge model: students queue for a study advisor, who then looks up their records.',
    viewName: 'Study advice desk',
    elements: [
      { id: 'role-advisor', type: 'role', name: 'Study advisor', ctx: 'business', at: [0, 0] },
      { id: 'proc-advise', type: 'process', name: 'Advise student', ctx: 'business', at: [1, 0] },
      { id: 'svc-records', type: 'service', name: 'Student records service', ctx: 'application', at: [1, 1] },
      { id: 'app-records', type: 'application-component', name: 'Student records system', at: [0, 2] },
      { id: 'fn-records', type: 'function', name: 'Look up records', ctx: 'application', at: [1, 2] },
    ],
    relationships: [
      { id: 'r-advisor-advise', type: 'assignment', s: 'role-advisor', t: 'proc-advise' },
      { id: 'r-records-advise', type: 'serving', s: 'svc-records', t: 'proc-advise' },
      { id: 'r-fn-records', type: 'realization', s: 'fn-records', t: 'svc-records' },
      { id: 'r-app-fn', type: 'assignment', s: 'app-records', t: 'fn-records' },
    ],
  });
}

/** Capacity scenario for the advice desk with `advisors` advisors; everything else, including the seed, is fixed. */
export function adviceScenario(advisors: number): { name: string; spec: { mode: 'capacity'; params: CapacityParams } } {
  return {
    name: `Advice day with ${advisors} advisors`,
    spec: {
      mode: 'capacity',
      params: {
        stations: [
          { elementId: 'proc-advise', servers: advisors, service: { kind: 'triangular', min: 10, mode: 15, max: 25 }, discipline: 'fifo' },
          { elementId: 'app-records', servers: 1, service: { kind: 'exponential', mean: 1.5 }, discipline: 'fifo' },
        ],
        arrivals: { kind: 'poisson', rate: 0.1 },
        warmup: 30,
        seriesPoints: 49,
        maxTime: 960,
        maxEvents: 100_000,
        seed: 20261204,
        timeUnit: 'min',
      },
    },
  };
}

export function feePayment(): Project {
  return buildFixture({
    id: 'fee-payment',
    name: 'Challenge — online fee payment',
    description: 'Original challenge model: three third-party services behind paying the tuition fee online. Probabilities and durations are synthetic.',
    viewName: 'Online fee payment',
    elements: [
      { id: 'proc-pay', type: 'process', name: 'Pay tuition fee', ctx: 'business', at: [1, 0] },
      { id: 'svc-card', type: 'service', name: 'Card payment service', ctx: 'application', doc: 'Third-party supplier (synthetic figures).', at: [2, 1] },
      { id: 'app-fees', type: 'application-component', name: 'Fees portal', at: [1, 1] },
      { id: 'svc-signin', type: 'service', name: 'Sign-in service', ctx: 'application', doc: 'Third-party supplier (synthetic figures).', at: [0, 2] },
      { id: 'svc-hosting', type: 'service', name: 'Cloud hosting service', ctx: 'technology', doc: 'Third-party supplier (synthetic figures).', at: [1, 2] },
    ],
    relationships: [
      { id: 'r-card-pay', type: 'serving', s: 'svc-card', t: 'proc-pay' },
      { id: 'r-fees-pay', type: 'serving', s: 'app-fees', t: 'proc-pay' },
      { id: 'r-signin-fees', type: 'serving', s: 'svc-signin', t: 'app-fees' },
      { id: 'r-hosting-fees', type: 'serving', s: 'svc-hosting', t: 'app-fees' },
    ],
  });
}

/** Risk scenario for fee payment; `standby` lowers the card payment outage probability from 0.12 to 0.03. */
export function feeRiskScenario(standby: boolean): { name: string; spec: { mode: 'monte-carlo-risk'; params: RiskParams } } {
  return {
    name: standby ? 'One term, with a standby payment provider' : 'One term, single payment provider',
    spec: {
      mode: 'monte-carlo-risk',
      params: {
        risks: [
          { elementId: 'svc-hosting', probability: 0.05, impact: { kind: 'triangular', min: 4, mode: 12, max: 36 } },
          { elementId: 'svc-card', probability: standby ? 0.03 : 0.12, impact: { kind: 'uniform', min: 2, max: 6 } },
          { elementId: 'svc-signin', probability: 0.06, impact: { kind: 'exponential', mean: 5 } },
        ],
        dependence: { kind: 'independent' },
        samples: 20_000,
        seed: 20261204,
        unit: 'h',
        quantiles: [0.5, 0.9, 0.95, 0.99],
        thresholds: [],
      },
    },
  };
}

/* ── Scenario comparison: the IT value chain's service desk ──────────────────── */

/** The “Running IT as a value chain” case study, opened on its service desk view, which shows the stations of both runs. */
export function itServiceDesk(): Project {
  const p = buildItValueChain();
  const view = p.views.find((v) => v.id === 'v-service-desk')!;
  return { ...p, views: [view, ...p.views.filter((v) => v !== view)], workspace: { ...p.workspace, lastViewId: view.id } };
}

/** The case study's service desk scenario for requests by phone and e-mail, or through the portal. */
export function deskScenario(channel: 'phone' | 'portal'): { name: string; spec: ScenarioSpec } {
  const s = IT_SCENARIOS.find((x) => x.id === `scn-it-desk-${channel}`)!;
  return { name: s.name, spec: s.spec };
}

/** Scenario list in the shape stored on a project (for "Open as a project copy"). */
export function asProjectScenarios(project: Project, scenarios: { name: string; spec: ScenarioSpec }[]): Project['scenarios'] {
  return scenarios.map((s, i) => ({
    id: `scn-${project.id.replace(/^prj-/, '')}-${i + 1}`,
    name: s.name,
    type: s.spec.mode,
    parameters: s.spec.params as unknown as Record<string, unknown>,
    createdAt: project.createdAt,
  }));
}
