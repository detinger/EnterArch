import type { DomainId, Project, RelationshipTypeId } from '@hexarch/archimate-core';
import type { ScenarioSpec } from '@hexarch/simulation';
import {
  adviceDesk,
  adviceScenario,
  brokenEnrolment,
  brokenLibraryHosting,
  deskScenario,
  feePayment,
  feeRiskScenario,
  itServiceDesk,
  libraryLoans,
  timetablePublishing,
  TIMETABLE_SCENARIO,
} from './fixtures.ts';

/**
 * Task definitions for the six challenge types (PLAN.md 2.12). Pure data: the expected answers
 * that depend on the rules, the view catalogue or an engine run are computed in check.ts, never
 * written here, so a change in rules or engines shows up in challenges.test.ts.
 */

export type ChallengeTypeId = 'selection' | 'connect' | 'repair' | 'viewpoint' | 'impact' | 'comparison';

export const CHALLENGE_TYPES: { id: ChallengeTypeId; title: string; short: string }[] = [
  { id: 'selection', title: 'Selection', short: 'Pick the element type' },
  { id: 'connect', title: 'Connect from and to', short: 'Relationships and their ends' },
  { id: 'repair', title: 'Model repair', short: 'Fix what the validator reports' },
  { id: 'viewpoint', title: 'View filtering', short: 'What belongs in a generated view' },
  { id: 'impact', title: 'Impact interpretation', short: 'Read a propagation run' },
  { id: 'comparison', title: 'Scenario comparison', short: 'Compare two runs' },
];

/* ── 1. Selection ─────────────────────────────────────────────────────────────── */

export interface SelectionTask {
  id: string;
  description: string;
  /** Types offered, in display order. */
  options: string[];
  /** Accepted answers, best first. `note` says why an equivalent answer is accepted. */
  accept: { typeId: string; ctx?: DomainId; note?: string }[];
}

export const SELECTION_TASKS: SelectionTask[] = [
  {
    id: 'sel-portal',
    description: 'The web page through which students upload their coursework files: the access point, not the software behind it.',
    options: ['application-component', 'application-interface', 'service', 'data-object', 'business-interface', 'process'],
    accept: [
      { typeId: 'application-interface' },
      { typeId: 'business-interface', note: 'Accepted when you model the page as the university’s channel to students rather than as a point of access to software.' },
    ],
  },
  {
    id: 'sel-marking',
    description: 'Marking essays: tutors collect the submissions, mark them, moderate the marks and release them, always in that order.',
    options: ['function', 'process', 'service', 'event', 'business-actor', 'work-package'],
    accept: [{ typeId: 'process', ctx: 'business' }],
  },
  {
    id: 'sel-lending',
    description: 'The library’s ability to lend printed and electronic books, described without saying who does it or how.',
    options: ['service', 'function', 'capability', 'resource', 'value-stream', 'goal'],
    accept: [{ typeId: 'capability' }],
  },
  {
    id: 'sel-residency',
    description: 'A statement the student records platform must meet: personal data is stored only in data centres inside the EU.',
    options: ['goal', 'requirement', 'principle', 'driver', 'assessment', 'outcome'],
    accept: [
      { typeId: 'requirement' },
      { typeId: 'principle', note: 'Accepted when the statement is meant to guide every design decision across the architecture, not only this platform.' },
    ],
  },
  {
    id: 'sel-advisor',
    description: 'The responsibility of advising students on module choice, which any trained staff member on the enrolment desk can take on.',
    options: ['business-actor', 'role', 'collaboration', 'function', 'stakeholder', 'business-interface'],
    accept: [{ typeId: 'role', ctx: 'business' }],
  },
];

/* ── 2. Connect from and to ───────────────────────────────────────────────────── */

/** Single choice: the relationship for a statement (the original "Choose a relationship" tasks). */
export interface ConnectTask {
  id: string;
  prompt: string;
  source: string;
  target: string;
  /** The modelling intent. Any relationship the rules allow that fits the intent is accepted. */
  intent: RelationshipTypeId[];
}

export const CONNECT_TASKS: ConnectTask[] = [
  { id: 'c1', prompt: 'A clerk performs the claim handling process.', source: 'business-actor', target: 'process', intent: ['assignment'] },
  { id: 'c2', prompt: 'The claims system provides an application service.', source: 'application-component', target: 'service', intent: ['assignment', 'realization'] },
  { id: 'c3', prompt: 'A service supports the claim handling process.', source: 'service', target: 'process', intent: ['serving'] },
  { id: 'c4', prompt: 'The process reads and updates a claim record.', source: 'process', target: 'data-object', intent: ['access'] },
  { id: 'c5', prompt: 'A requirement contributes to a goal.', source: 'requirement', target: 'goal', intent: ['realization', 'influence'] },
];

/**
 * Multi-select: which ends a relationship permits (connect from / connect to), or which
 * relationships fit a statement. More than one answer is right in every task.
 */
export type ConnectMultiTask =
  | { id: string; kind: 'from'; prompt: string; source: string; relationship: RelationshipTypeId; candidates: string[] }
  | { id: string; kind: 'to'; prompt: string; target: string; relationship: RelationshipTypeId; candidates: string[] }
  | { id: string; kind: 'statement'; prompt: string; source: string; target: string; candidates: RelationshipTypeId[]; intent: RelationshipTypeId[] };

export const CONNECT_MULTI_TASKS: ConnectMultiTask[] = [
  {
    id: 'cm-serve',
    kind: 'from',
    prompt: 'You draw a Serving relationship from a Service. Which of these can be its target?',
    source: 'service',
    relationship: 'serving',
    candidates: ['process', 'business-actor', 'data-object', 'application-component', 'goal', 'artifact'],
  },
  {
    id: 'cm-perform',
    kind: 'from',
    prompt: 'You draw an Assignment from an Application Component. Which of these can it be assigned to?',
    source: 'application-component',
    relationship: 'assignment',
    candidates: ['function', 'artifact', 'process', 'node', 'event', 'goal'],
  },
  {
    id: 'cm-realize-req',
    kind: 'to',
    prompt: 'You draw a Realization that ends at a Requirement. Which of these can be its source?',
    target: 'requirement',
    relationship: 'realization',
    candidates: ['application-component', 'goal', 'process', 'stakeholder', 'work-package', 'capability'],
  },
  {
    id: 'cm-access',
    kind: 'to',
    prompt: 'You draw an Access relationship that ends at a Data Object. Which of these can be its source?',
    target: 'data-object',
    relationship: 'access',
    candidates: ['process', 'goal', 'function', 'data-object', 'application-component', 'requirement'],
  },
  {
    id: 'cm-handover',
    kind: 'statement',
    prompt: '“Check documents” hands the checked application to “Assess application” and must finish before it starts. Select every relationship from the first process to the second that is permitted and says part of this.',
    source: 'process',
    target: 'process',
    candidates: ['assignment', 'realization', 'serving', 'access', 'triggering', 'flow'],
    intent: ['triggering', 'flow'],
  },
];

/* ── 3. Model repair ──────────────────────────────────────────────────────────── */

export interface RepairProblem {
  /** Relationship the validator reports. */
  relationshipId: string;
  /** What the model is meant to say, in plain language. */
  intentText: string;
  /** After repair, some relationship from `source` to `target` of one of `types` must exist. */
  intent: { source: string; target: string; types: RelationshipTypeId[] };
}

export interface RepairTask {
  id: string;
  prompt: string;
  build: () => Project;
  problems: RepairProblem[];
}

export const REPAIR_TASKS: RepairTask[] = [
  {
    id: 'rep-enrolment',
    prompt: 'The validator reports three errors in this enrolment model. Choose a fix for each relationship so that the model is valid and still says what its author meant.',
    build: brokenEnrolment,
    problems: [
      {
        relationshipId: 'r-bad-serving',
        intentText: 'The Enrolment service supports the process “Enrol for modules”.',
        intent: { source: 'svc-enrol', target: 'proc-enrol', types: ['serving'] },
      },
      {
        relationshipId: 'r-bad-perform',
        intentText: 'The Enrolment portal performs “Record enrolment”.',
        intent: { source: 'app-portal', target: 'fn-record', types: ['assignment'] },
      },
      {
        relationshipId: 'r-bad-contribute',
        intentText: 'The Enrolment portal helps meet the requirement “Enrol online at any hour”.',
        intent: { source: 'app-portal', target: 'req-anytime', types: ['realization', 'influence'] },
      },
    ],
  },
  {
    id: 'rep-hosting',
    prompt: 'Two relationships in this hosting model are not permitted. Repair them so that the server still supports the catalogue system and the database still runs on the server.',
    build: brokenLibraryHosting,
    problems: [
      {
        relationshipId: 'r-bad-hosts',
        intentText: 'The Library server supports the Library catalogue system.',
        intent: { source: 'node-library', target: 'app-catalogue', types: ['serving'] },
      },
      {
        relationshipId: 'r-bad-runs-on',
        intentText: 'The Catalogue database runs on the Library server (deployed on it, or part of it).',
        intent: { source: 'node-library', target: 'sys-db', types: ['assignment', 'composition', 'aggregation'] },
      },
    ],
  },
];

/* ── 4. View filtering (HEXarch-generated views) ─────────────────────────────── */

export interface ViewFilterTask {
  id: string;
  stakeholder: string;
  concern: string;
  /** Entry of VIEW_CATALOGUE in @hexarch/archimate-views. */
  catalogueId: string;
}

export const VIEW_MODEL = libraryLoans;

export const VIEW_TASKS: ViewFilterTask[] = [
  { id: 'vf-information', stakeholder: 'Data protection officer', concern: 'Which information does the library keep, what reads or writes it, and what realizes it?', catalogueId: 'information' },
  { id: 'vf-services', stakeholder: 'Service owner', concern: 'Who provides each service, and who uses it?', catalogueId: 'service-providers-consumers' },
  { id: 'vf-technology', stakeholder: 'Head of IT operations', concern: 'Which servers, system software and deployed files do we run?', catalogueId: 'technology-landscape' },
  { id: 'vf-motivation', stakeholder: 'Library director', concern: 'Which goals and requirements do we have, and what realizes them?', catalogueId: 'motivation' },
];

/* ── 5. Impact interpretation ─────────────────────────────────────────────────── */

export const IMPACT_MODEL = timetablePublishing;
export const IMPACT_SCENARIO = TIMETABLE_SCENARIO;

export type ImpactTask =
  | { id: string; kind: 'affected'; prompt: string; /** Only elements reached at or before this time count. */ within?: number }
  | { id: string; kind: 'path'; prompt: string; targetId: string; options: { id: string; path: string[] }[] }
  | { id: string; kind: 'why'; prompt: string; elementId: string; options: { id: string; text: string; claim: ImpactClaim }[] };

/** Checkable claims about an impact run; the correct option is the one whose claim holds. */
export type ImpactClaim =
  | { kind: 'read-access-shields'; relationshipId: string; elementId: string }
  | { kind: 'no-data-object-affected' }
  | { kind: 'stopped-by-time-limit' }
  | { kind: 'not-an-impact-rule' };

export const IMPACT_TASKS: ImpactTask[] = [
  { id: 'imp-all', kind: 'affected', prompt: 'Select every element the failure reaches (not the server itself).' },
  { id: 'imp-1h', kind: 'affected', prompt: 'Select every element that is affected within 1 hour of the failure (at or before 1 h).', within: 1 },
  {
    id: 'imp-path',
    kind: 'path',
    prompt: 'Along which path does the failure first reach “Attend lectures”?',
    targetId: 'proc-attend',
    options: [
      { id: 'a', path: ['node-timetable', 'app-timetable', 'fn-publish', 'do-timetable', 'proc-attend'] },
      { id: 'b', path: ['node-timetable', 'art-timetable', 'app-timetable', 'fn-publish', 'svc-timetable', 'proc-plan', 'proc-attend'] },
      { id: 'c', path: ['node-timetable', 'actor-student', 'proc-plan', 'proc-attend'] },
      { id: 'd', path: ['node-timetable', 'art-timetable', 'app-timetable', 'fn-publish', 'do-rooms', 'proc-attend'] },
    ],
  },
  {
    id: 'imp-why',
    kind: 'why',
    prompt: '“Room bookings” is not affected, although “Publish timetable” uses it. Why?',
    elementId: 'do-rooms',
    options: [
      { id: 'a', text: 'The run stopped at its time limit before the impact arrived.', claim: { kind: 'stopped-by-time-limit' } },
      { id: 'b', text: 'Impact never reaches data objects.', claim: { kind: 'no-data-object-affected' } },
      { id: 'c', text: '“Publish timetable” only reads “Room bookings”; under the impact convention, read access carries impact from the data to the reader, not back.', claim: { kind: 'read-access-shields', relationshipId: 'r-publish-rooms', elementId: 'do-rooms' } },
      { id: 'd', text: '“Room bookings” belongs to another application, and impact never crosses from one application to another.', claim: { kind: 'not-an-impact-rule' } },
    ],
  },
];

/* ── 6. Scenario comparison ───────────────────────────────────────────────────── */

export interface ComparisonDef {
  id: string;
  title: string;
  build: () => Project;
  a: { label: string; name: string; spec: ScenarioSpec };
  b: { label: string; name: string; spec: ScenarioSpec };
  /** What differs between the two runs, in plain language. */
  change: string;
  /** Capacity comparisons: what arrives, in the plural (“students”). */
  arrivals?: string;
}

const advice2 = adviceScenario(2);
const advice3 = adviceScenario(3);
const feeSingle = feeRiskScenario(false);
const feeStandby = feeRiskScenario(true);

export const COMPARISONS: ComparisonDef[] = [
  {
    id: 'advice',
    title: 'Study advice desk: two or three advisors',
    build: adviceDesk,
    a: { label: 'Run A', ...advice2 },
    b: { label: 'Run B', ...advice3 },
    change: 'Run A has 2 study advisors, run B has 3. Arrivals (6 students an hour), advice times (10–25 min, most often 15), the records system, the 16-hour horizon and the seed are the same.',

    arrivals: 'students',
  },
  {
    id: 'fees',
    title: 'Fee payment: with and without a standby payment provider',
    build: feePayment,
    a: { label: 'Run A', ...feeSingle },
    b: { label: 'Run B', ...feeStandby },
    change: 'Run B adds a standby payment provider, which lowers the chance of a card payment outage in a term from 0.12 to 0.03. The other suppliers, the outage durations, the 20,000 samples and the seed are the same.',
  },
  {
    id: 'desk',
    title: 'IT service desk: requests by phone, or through a self-service portal',
    build: itServiceDesk,
    a: { label: 'Run A', ...deskScenario('phone') },
    b: { label: 'Run B', ...deskScenario('portal') },
    change:
      'The model is the “Running IT as a value chain” case study. In run A, 30 requests an hour come by phone and e-mail: one of 5 service desk agents checks each request, then one of 8 fulfilment specialists does the work. In run B the same requests come through the self-service portal: fulfilment automation does most of the work, and the same 8 specialists only finish the rest. Arrivals, the 10-hour horizon, the warm-up and the seed are the same.',
    arrivals: 'requests',
  },
];

/** Partition claims: exactly one option of a task holds for any pair of runs. */
export type ComparisonClaim =
  | { kind: 'wait-change'; stationId: string; /** Reduction from A to B in run units, [min, max). */ range: [number, number] }
  | { kind: 'wait-rises'; stationId: string }
  | { kind: 'bottleneck'; stationId: string; /** The station's utilization must also fall from A to B. */ falls: boolean }
  | { kind: 'fewer-arrivals' }
  | { kind: 'mean-loss-change'; range: [number, number] }
  | { kind: 'mean-loss-rises' }
  | { kind: 'quantile-change'; p: number; /** Relative reduction from A to B, (B − A) / A negated, in [min, max). */ range: [number, number] };

export interface ComparisonTask {
  id: string;
  comparisonId: string;
  prompt: string;
  options: { id: string; text: string; claim: ComparisonClaim }[];
}

export const COMPARISON_TASKS: ComparisonTask[] = [
  {
    id: 'cmp-wait',
    comparisonId: 'advice',
    prompt: 'How does the mean wait at “Advise student” change from run A to run B?',
    options: [
      { id: 'a', text: 'It rises: the third advisor adds overhead.', claim: { kind: 'wait-rises', stationId: 'proc-advise' } },
      { id: 'b', text: 'It falls by less than 5 minutes.', claim: { kind: 'wait-change', stationId: 'proc-advise', range: [0, 5] } },
      { id: 'c', text: 'It falls by roughly 5 to 15 minutes.', claim: { kind: 'wait-change', stationId: 'proc-advise', range: [5, 15] } },
      { id: 'd', text: 'It falls by more than 15 minutes.', claim: { kind: 'wait-change', stationId: 'proc-advise', range: [15, Infinity] } },
    ],
  },
  {
    id: 'cmp-why',
    comparisonId: 'advice',
    prompt: 'Which statement explains the difference between the runs?',
    options: [
      { id: 'a', text: 'The student records system was the bottleneck in run A, and the extra advisor relieved it.', claim: { kind: 'bottleneck', stationId: 'app-records', falls: true } },
      { id: 'b', text: 'Fewer students arrived in run B.', claim: { kind: 'fewer-arrivals' } },
      { id: 'c', text: 'The advisors were the bottleneck in run A (the busiest station); a third advisor lowers their utilization, so the queue shrinks.', claim: { kind: 'bottleneck', stationId: 'proc-advise', falls: true } },
    ],
  },
  {
    id: 'cmp-desk-wait',
    comparisonId: 'desk',
    prompt: 'How does the mean wait for a fulfilment specialist change from run A to run B?',
    options: [
      { id: 'a', text: 'It falls by more than 30 minutes.', claim: { kind: 'wait-change', stationId: 'ro-fulfiller', range: [30, Infinity] } },
      { id: 'b', text: 'It falls by roughly 10 to 30 minutes.', claim: { kind: 'wait-change', stationId: 'ro-fulfiller', range: [10, 30] } },
      { id: 'c', text: 'It falls by less than 10 minutes.', claim: { kind: 'wait-change', stationId: 'ro-fulfiller', range: [0, 10] } },
      { id: 'd', text: 'It rises: the portal sends the specialists more work.', claim: { kind: 'wait-rises', stationId: 'ro-fulfiller' } },
    ],
  },
  {
    id: 'cmp-desk-why',
    comparisonId: 'desk',
    prompt: 'Which statement explains the difference between the runs?',
    options: [
      { id: 'a', text: 'Fewer requests arrived in run B, because the portal turns some away.', claim: { kind: 'fewer-arrivals' } },
      {
        id: 'b',
        text: 'The fulfilment specialists were the bottleneck in run A: offered more work than they can do, their queue keeps growing. In run B automation does most of their work, so their utilization falls and the queue drains.',
        claim: { kind: 'bottleneck', stationId: 'ro-fulfiller', falls: true },
      },
      { id: 'c', text: 'The service desk agents were the bottleneck in run A, and the portal relieves them.', claim: { kind: 'bottleneck', stationId: 'ro-agent', falls: false } },
    ],
  },
  {
    id: 'cmp-mean-loss',
    comparisonId: 'fees',
    prompt: 'How does the expected (mean) outage time per term change with the standby provider?',
    options: [
      { id: 'a', text: 'It falls by less than 0.1 h.', claim: { kind: 'mean-loss-change', range: [0, 0.1] } },
      { id: 'b', text: 'It falls by roughly 0.1 to 1 h.', claim: { kind: 'mean-loss-change', range: [0.1, 1] } },
      { id: 'c', text: 'It falls by more than 1 h.', claim: { kind: 'mean-loss-change', range: [1, Infinity] } },
      { id: 'd', text: 'It rises.', claim: { kind: 'mean-loss-rises' } },
    ],
  },
  {
    id: 'cmp-bad-terms',
    comparisonId: 'fees',
    prompt: 'What happens to the bad terms, read as the 95th percentile (P95) of outage time per term?',
    options: [
      { id: 'a', text: 'P95 falls by more than half.', claim: { kind: 'quantile-change', p: 0.95, range: [0.5, Infinity] } },
      { id: 'b', text: 'P95 falls by 10% to 50%.', claim: { kind: 'quantile-change', p: 0.95, range: [0.1, 0.5] } },
      { id: 'c', text: 'P95 changes by less than 10% either way.', claim: { kind: 'quantile-change', p: 0.95, range: [-0.1, 0.1] } },
      { id: 'd', text: 'P95 rises by 10% or more.', claim: { kind: 'quantile-change', p: 0.95, range: [-Infinity, -0.1] } },
    ],
  },
];
