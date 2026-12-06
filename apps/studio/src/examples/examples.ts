import type { Project } from '@hexarch/archimate-core';
import { assemble, type El, type Rel } from './build.ts';
import { BANKING_SCENARIOS, buildBanking } from './banking.ts';
import { buildRetail, RETAIL_SCENARIOS } from './retail.ts';
import { buildDevops, DEVOPS_SCENARIOS } from './devops.ts';
import { buildItValueChain, IT_SCENARIOS } from './itvaluechain.ts';
import { buildPlatform, PLATFORM_SCENARIOS } from './platform.ts';
import { buildSecurity, SECURITY_SCENARIOS } from './security.ts';
import type { ExampleDef } from './types.ts';

export { assemble, type El, type Rel } from './build.ts';
export type { ExampleDef, ExampleScenario } from './types.ts';

/**
 * Original HEXarch example projects (PLAN.md 2.10). Content is synthetic and written
 * for HEXarch; it is not derived from ArchiSurance, ArchiMetal or other case studies.
 */

function campusOutage(): Project {
  const els: El[] = [
    { id: 'goal-access', type: 'goal', name: 'Continuous access to teaching services' },
    { id: 'req-availability', type: 'requirement', name: 'LMS available 99.5% during term', doc: 'Measured monthly during teaching weeks.' },
    { id: 'actor-student', type: 'business-actor', name: 'Student' },
    { id: 'role-learner', type: 'role', name: 'Learner', ctx: 'business' },
    { id: 'proc-submit', type: 'process', name: 'Submit coursework', ctx: 'business' },
    { id: 'bo-submission', type: 'business-object', name: 'Coursework submission' },
    { id: 'app-lms', type: 'application-component', name: 'Learning management system', rto: 4 },
    { id: 'app-sso', type: 'application-component', name: 'Campus single sign-on', rto: 2 },
    { id: 'fn-store', type: 'function', name: 'Store submissions', ctx: 'application' },
    { id: 'fn-auth', type: 'function', name: 'Authenticate users', ctx: 'application' },
    { id: 'svc-upload', type: 'service', name: 'File upload service', ctx: 'application', rto: 4 },
    { id: 'svc-auth', type: 'service', name: 'Authentication service', ctx: 'application', rto: 2 },
    { id: 'do-file', type: 'data-object', name: 'Submission file' },
    { id: 'fac-dc', type: 'facility', name: 'Campus data centre', doc: 'Single site; no secondary hall in this example.', rto: 48 },
    { id: 'net-campus', type: 'communication-network', name: 'Campus network', rto: 8 },
    { id: 'node-cluster', type: 'node', name: 'Virtualization cluster', rto: 12 },
    { id: 'sys-db', type: 'system-software', name: 'Database server', rto: 6 },
    { id: 'fn-db', type: 'function', name: 'Run database', ctx: 'technology' },
    { id: 'svc-db', type: 'service', name: 'Database service', ctx: 'technology', rto: 6 },
    { id: 'art-lms', type: 'artifact', name: 'lms-release.tar' },
  ];
  const rels: Rel[] = [
    { id: 'r-student-learner', type: 'assignment', s: 'actor-student', t: 'role-learner' },
    { id: 'r-learner-submit', type: 'assignment', s: 'role-learner', t: 'proc-submit' },
    { id: 'r-submit-bo', type: 'access', s: 'proc-submit', t: 'bo-submission', accessMode: 'write' },
    { id: 'r-upload-submit', type: 'serving', s: 'svc-upload', t: 'proc-submit' },
    { id: 'r-lms-store', type: 'assignment', s: 'app-lms', t: 'fn-store' },
    { id: 'r-store-upload', type: 'realization', s: 'fn-store', t: 'svc-upload' },
    { id: 'r-store-file', type: 'access', s: 'fn-store', t: 'do-file', accessMode: 'write' },
    { id: 'r-file-bo', type: 'realization', s: 'do-file', t: 'bo-submission' },
    { id: 'r-sso-auth', type: 'assignment', s: 'app-sso', t: 'fn-auth' },
    { id: 'r-auth-svc', type: 'realization', s: 'fn-auth', t: 'svc-auth' },
    { id: 'r-auth-lms', type: 'serving', s: 'svc-auth', t: 'app-lms' },
    { id: 'r-dc-cluster', type: 'serving', s: 'fac-dc', t: 'node-cluster', name: 'hosts' },
    { id: 'r-net-cluster', type: 'serving', s: 'net-campus', t: 'node-cluster' },
    { id: 'r-cluster-db', type: 'assignment', s: 'node-cluster', t: 'sys-db' },
    { id: 'r-cluster-art', type: 'assignment', s: 'node-cluster', t: 'art-lms' },
    { id: 'r-art-lms', type: 'realization', s: 'art-lms', t: 'app-lms' },
    { id: 'r-db-fn', type: 'assignment', s: 'sys-db', t: 'fn-db' },
    { id: 'r-dbfn-svc', type: 'realization', s: 'fn-db', t: 'svc-db' },
    { id: 'r-dbsvc-store', type: 'serving', s: 'svc-db', t: 'fn-store' },
    { id: 'r-lms-req', type: 'realization', s: 'app-lms', t: 'req-availability' },
    { id: 'r-req-goal', type: 'realization', s: 'req-availability', t: 'goal-access' },
  ];
  return assemble(
    'Campus service outage',
    'Original example: how a data-centre failure reaches coursework submission. Use it to practise impact analysis and propagation.',
    'Layered view — coursework submission',
    els,
    rels,
  );
}

function admissions(): Project {
  const els: El[] = [
    { id: 'actor-officer', type: 'business-actor', name: 'Admissions officer' },
    { id: 'role-assessor', type: 'role', name: 'Admissions assessor', ctx: 'business' },
    { id: 'ev-received', type: 'event', name: 'Application received', ctx: 'business' },
    { id: 'proc-check', type: 'process', name: 'Check completeness', ctx: 'business', doc: 'About one in four applications is incomplete (branch weights 1 : 3).' },
    { id: 'proc-request', type: 'process', name: 'Request missing documents', ctx: 'business' },
    { id: 'proc-assess', type: 'process', name: 'Assess application', ctx: 'business' },
    { id: 'proc-references', type: 'process', name: 'Check references', ctx: 'business' },
    { id: 'proc-score', type: 'process', name: 'Score academic record', ctx: 'business' },
    { id: 'proc-decide', type: 'process', name: 'Decide on offer', ctx: 'business', doc: 'Waits for both the reference check and the scores (join: all).' },
    { id: 'proc-offer', type: 'process', name: 'Send offer letter', ctx: 'business' },
    { id: 'ev-sent', type: 'event', name: 'Offer sent', ctx: 'business' },
    { id: 'bo-application', type: 'business-object', name: 'Application file' },
  ];
  const rels: Rel[] = [
    { id: 'r-officer-assessor', type: 'assignment', s: 'actor-officer', t: 'role-assessor' },
    { id: 'r-assessor-assess', type: 'assignment', s: 'role-assessor', t: 'proc-assess' },
    { id: 'r-received-check', type: 'triggering', s: 'ev-received', t: 'proc-check' },
    { id: 'r-check-request', type: 'triggering', s: 'proc-check', t: 'proc-request', name: 'incomplete' },
    { id: 'r-check-assess', type: 'triggering', s: 'proc-check', t: 'proc-assess', name: 'complete' },
    { id: 'r-request-check', type: 'triggering', s: 'proc-request', t: 'proc-check' },
    { id: 'r-assess-references', type: 'triggering', s: 'proc-assess', t: 'proc-references' },
    { id: 'r-assess-score', type: 'triggering', s: 'proc-assess', t: 'proc-score' },
    { id: 'r-references-decide', type: 'triggering', s: 'proc-references', t: 'proc-decide' },
    { id: 'r-score-decide', type: 'flow', s: 'proc-score', t: 'proc-decide', name: 'scores' },
    { id: 'r-decide-offer', type: 'triggering', s: 'proc-decide', t: 'proc-offer' },
    { id: 'r-offer-sent', type: 'triggering', s: 'proc-offer', t: 'ev-sent' },
    { id: 'r-check-file', type: 'access', s: 'proc-check', t: 'bo-application', accessMode: 'read' },
    { id: 'r-assess-file', type: 'access', s: 'proc-assess', t: 'bo-application', accessMode: 'readwrite' },
  ];
  return assemble('Admissions workflow', 'Original example: an application moves from intake to an offer letter, with a rework loop and a join that waits for two parallel checks.', 'Admissions process', els, rels);
}

function cloudMigration(): Project {
  const els: El[] = [
    { id: 'pl-baseline', type: 'plateau', name: 'Baseline: on-premises LMS' },
    { id: 'pl-hybrid', type: 'plateau', name: 'Transition: hybrid' },
    { id: 'pl-target', type: 'plateau', name: 'Target: LMS in the cloud' },
    { id: 'app-lms-onprem', type: 'application-component', name: 'LMS (on-premises)' },
    { id: 'app-lms-cloud', type: 'application-component', name: 'LMS (cloud)' },
    { id: 'node-campus', type: 'node', name: 'Campus virtualization cluster' },
    { id: 'node-cloud', type: 'node', name: 'Cloud tenancy' },
    { id: 'wp-landing', type: 'work-package', name: 'Set up cloud landing zone' },
    { id: 'wp-sso', type: 'work-package', name: 'Federate single sign-on' },
    { id: 'wp-data', type: 'work-package', name: 'Migrate submission data' },
    { id: 'wp-replatform', type: 'work-package', name: 'Re-platform the LMS' },
    { id: 'wp-cutover', type: 'work-package', name: 'Cut over and decommission', doc: 'Pinned to week 10 by the term calendar.' },
    { id: 'dl-landing', type: 'deliverable', name: 'Landing zone ready' },
    { id: 'dl-sso', type: 'deliverable', name: 'Federated sign-on' },
    { id: 'dl-lms', type: 'deliverable', name: 'Cloud LMS in service' },
    { id: 'dl-data', type: 'deliverable', name: 'Submission data migrated' },
    { id: 'dl-cutover', type: 'deliverable', name: 'On-premises LMS retired' },
  ];
  const rels: Rel[] = [
    { id: 'r-base-hybrid', type: 'triggering', s: 'pl-baseline', t: 'pl-hybrid' },
    { id: 'r-hybrid-target', type: 'triggering', s: 'pl-hybrid', t: 'pl-target' },
    { id: 'r-base-onprem', type: 'aggregation', s: 'pl-baseline', t: 'app-lms-onprem' },
    { id: 'r-base-campus', type: 'aggregation', s: 'pl-baseline', t: 'node-campus' },
    { id: 'r-hybrid-onprem', type: 'aggregation', s: 'pl-hybrid', t: 'app-lms-onprem' },
    { id: 'r-hybrid-cloud', type: 'aggregation', s: 'pl-hybrid', t: 'node-cloud' },
    { id: 'r-target-lms', type: 'aggregation', s: 'pl-target', t: 'app-lms-cloud' },
    { id: 'r-target-cloud', type: 'aggregation', s: 'pl-target', t: 'node-cloud' },
    { id: 'r-landing-dl', type: 'realization', s: 'wp-landing', t: 'dl-landing' },
    { id: 'r-dl-landing-node', type: 'realization', s: 'dl-landing', t: 'node-cloud' },
    { id: 'r-sso-dl', type: 'realization', s: 'wp-sso', t: 'dl-sso' },
    { id: 'r-dl-sso-hybrid', type: 'realization', s: 'dl-sso', t: 'pl-hybrid' },
    { id: 'r-replatform-dl', type: 'realization', s: 'wp-replatform', t: 'dl-lms' },
    { id: 'r-dl-lms-app', type: 'realization', s: 'dl-lms', t: 'app-lms-cloud' },
    { id: 'r-cutover-dl', type: 'realization', s: 'wp-cutover', t: 'dl-cutover' },
    { id: 'r-dl-cutover-target', type: 'realization', s: 'dl-cutover', t: 'pl-target' },
    { id: 'r-data-dl', type: 'realization', s: 'wp-data', t: 'dl-data' },
    { id: 'r-dl-data-target', type: 'realization', s: 'dl-data', t: 'pl-target' },
    { id: 'r-landing-data', type: 'triggering', s: 'wp-landing', t: 'wp-data' },
    { id: 'r-landing-replatform', type: 'triggering', s: 'wp-landing', t: 'wp-replatform' },
    { id: 'r-sso-replatform', type: 'triggering', s: 'wp-sso', t: 'wp-replatform' },
    { id: 'r-replatform-cutover', type: 'triggering', s: 'wp-replatform', t: 'wp-cutover' },
    { id: 'r-data-cutover', type: 'triggering', s: 'wp-data', t: 'wp-cutover' },
  ];
  return assemble('Cloud migration', 'Original example: three plateaus, five work packages and a cut-over pinned by the term calendar.', 'Migration roadmap', els, rels);
}

function supplierRisk(): Project {
  const els: El[] = [
    { id: 'proc-enrol', type: 'process', name: 'Enrol online', ctx: 'business' },
    { id: 'proc-pay', type: 'process', name: 'Pay tuition fee', ctx: 'business' },
    { id: 'app-portal', type: 'application-component', name: 'Enrolment portal' },
    { id: 'fn-portal', type: 'function', name: 'Handle enrolment', ctx: 'application' },
    { id: 'svc-enrol', type: 'service', name: 'Enrolment service', ctx: 'application' },
    { id: 'svc-payment', type: 'service', name: 'Payment gateway service', ctx: 'application', doc: 'Third-party supplier. Outage probability per term 0.10; duration uniform 1–5 h (synthetic).' },
    { id: 'svc-identity', type: 'service', name: 'Identity provider service', ctx: 'application', doc: 'Third-party supplier. Probability 0.08; duration exponential, mean 6 h (synthetic).' },
    { id: 'svc-email', type: 'service', name: 'Email delivery service', ctx: 'application', doc: 'Third-party supplier. Probability 0.20; duration 2 h (synthetic).' },
    { id: 'svc-hosting', type: 'service', name: 'Hosted compute service', ctx: 'technology', doc: 'Third-party supplier. Probability 0.05; duration triangular 4 / 12 / 48 h (synthetic).' },
  ];
  const rels: Rel[] = [
    { id: 'r-portal-fn', type: 'assignment', s: 'app-portal', t: 'fn-portal' },
    { id: 'r-fn-svc', type: 'realization', s: 'fn-portal', t: 'svc-enrol' },
    { id: 'r-enrol-proc', type: 'serving', s: 'svc-enrol', t: 'proc-enrol' },
    { id: 'r-enrol-pay', type: 'triggering', s: 'proc-enrol', t: 'proc-pay' },
    { id: 'r-payment-pay', type: 'serving', s: 'svc-payment', t: 'proc-pay' },
    { id: 'r-identity-portal', type: 'serving', s: 'svc-identity', t: 'app-portal' },
    { id: 'r-email-portal', type: 'serving', s: 'svc-email', t: 'app-portal' },
    { id: 'r-hosting-portal', type: 'serving', s: 'svc-hosting', t: 'app-portal' },
  ];
  return assemble('Supplier risk', 'Original example: four third-party services with synthetic outage probabilities and durations behind online enrolment.', 'Supplier dependencies', els, rels);
}

function enrolmentCapacity(): Project {
  const els: El[] = [
    { id: 'role-advisor', type: 'role', name: 'Enrolment advisor', ctx: 'business', doc: 'Four advisors on duty during peak days (synthetic).' },
    { id: 'proc-advise', type: 'process', name: 'Advise and enrol student', ctx: 'business' },
    { id: 'svc-enrolment', type: 'service', name: 'Enrolment application service', ctx: 'application' },
    { id: 'fn-enrol', type: 'function', name: 'Record enrolment', ctx: 'application' },
    { id: 'app-sis', type: 'application-component', name: 'Student information system' },
    { id: 'svc-hosting', type: 'service', name: 'SIS hosting service', ctx: 'technology' },
    { id: 'fn-host', type: 'function', name: 'Host SIS', ctx: 'technology' },
    { id: 'node-sis', type: 'node', name: 'SIS server' },
  ];
  const rels: Rel[] = [
    { id: 'r-advisor-advise', type: 'assignment', s: 'role-advisor', t: 'proc-advise' },
    { id: 'r-enrolment-advise', type: 'serving', s: 'svc-enrolment', t: 'proc-advise' },
    { id: 'r-fn-enrolment', type: 'realization', s: 'fn-enrol', t: 'svc-enrolment' },
    { id: 'r-sis-fn', type: 'assignment', s: 'app-sis', t: 'fn-enrol' },
    { id: 'r-hosting-sis', type: 'serving', s: 'svc-hosting', t: 'app-sis' },
    { id: 'r-host-hosting', type: 'realization', s: 'fn-host', t: 'svc-hosting' },
    { id: 'r-node-host', type: 'assignment', s: 'node-sis', t: 'fn-host' },
  ];
  return assemble('Enrolment capacity', 'Original example: peak-day enrolment demand against advisors and the student information system.', 'Enrolment capacity', els, rels);
}

export const EXAMPLES: ExampleDef[] = [
  {
    id: 'campus-outage',
    title: 'Campus service outage',
    kind: 'guided',
    brief: 'A single campus data centre hosts the virtualization cluster behind the learning management system. Trace what a facility outage affects and how fast.',
    objectives: [
      'Read a layered view from business process to technology',
      'Distinguish serving, realization, assignment and access',
      'Run an impact propagation with explicit delays and interpret the trace',
      'Publish the model as an offline HTML file',
    ],
    status: 'available',
    build: campusOutage,
    scenarios: [
      {
        id: 'scn-campus-outage',
        name: 'Data centre outage at 08:00',
        expected: 'The outage reaches “Submit coursework” through the database service and file upload service, and the availability requirement and goal through the LMS.',
        spec: {
          mode: 'impact-propagation',
          params: {
            seeds: [{ elementId: 'fac-dc', time: 0 }],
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
            maxTime: 48,
            maxEvents: 10_000,
            seed: 20261204,
            timeUnit: 'h',
          },
        },
      },
    ],
  },
  {
    id: 'admissions',
    title: 'Admissions workflow',
    kind: 'guided',
    brief: 'Application intake to offer letter, with explicit branch rules and equal-time tie-breaking.',
    objectives: ['Model triggers and flows between processes', 'Define branch semantics explicitly', 'Read an ordered event trace'],
    status: 'available',
    build: admissions,
    scenarios: [
      {
        id: 'scn-admissions',
        name: 'One application, with rework',
        expected: 'With seed 4 the application is incomplete once and loops back through “Request missing documents” (weight 1 against 3). “Decide on offer” waits for both the reference check and the scoring, then the offer is sent exactly once.',
        spec: {
          mode: 'behaviour',
          params: {
            starts: [{ elementId: 'ev-received', time: 0 }],
            relationshipTypes: ['triggering', 'flow'],
            durations: {
              'ev-received': { kind: 'fixed', value: 0 },
              'proc-check': { kind: 'fixed', value: 1 },
              'proc-request': { kind: 'uniform', min: 2, max: 5 },
              'proc-assess': { kind: 'fixed', value: 2 },
              'proc-references': { kind: 'uniform', min: 3, max: 6 },
              'proc-score': { kind: 'fixed', value: 1 },
              'proc-decide': { kind: 'fixed', value: 1 },
              'proc-offer': { kind: 'fixed', value: 0.5 },
              'ev-sent': { kind: 'fixed', value: 0 },
            },
            defaultDuration: { kind: 'fixed', value: 1 },
            linkDelays: {},
            branchRules: { 'proc-check': { kind: 'exclusive', weights: { 'r-check-request': 1, 'r-check-assess': 3 } }, 'proc-assess': { kind: 'all' } },
            defaultSplit: 'all',
            joinRules: { 'proc-decide': 'all', 'proc-check': 'any' },
            defaultJoin: 'any',
            maxTime: 365,
            maxEvents: 5_000,
            seed: 4,
            timeUnit: 'day',
          },
        },
      },
    ],
  },
  {
    id: 'cloud-migration',
    title: 'Cloud migration',
    kind: 'guided',
    brief: 'Baseline, transition and target plateaus with dated work packages and prerequisites.',
    objectives: ['Model plateaus and work packages', 'Compare architecture states', 'Detect conflicting transitions'],
    status: 'available',
    build: cloudMigration,
    scenarios: [
      {
        id: 'scn-cloud-migration',
        name: 'Move the LMS to the cloud',
        expected: 'The hybrid transition is reached in week 4 and the target in week 12. The cut-over is pinned to week 10, but the re-platforming it depends on only finishes in week 12, so the run keeps the pinned start and reports a conflict.',
        spec: {
          mode: 'migration',
          params: {
            plateaus: ['pl-baseline', 'pl-hybrid', 'pl-target'],
            work: {
              'wp-landing': { duration: 4 },
              'wp-sso': { duration: 3 },
              'wp-data': { duration: 6 },
              'wp-replatform': { duration: 8 },
              'wp-cutover': { duration: 2, fixedStart: 10 },
            },
            dependencies: [],
            transitions: {},
            maxTime: 104,
            maxEvents: 10_000,
            seed: 1,
            timeUnit: 'week',
          },
        },
      },
    ],
  },
  {
    id: 'supplier-risk',
    title: 'Supplier risk',
    kind: 'guided',
    brief: 'Third-party services with uncertain outage durations; quantiles, exceedance and convergence.',
    objectives: ['State distribution assumptions', 'Read quantiles with sample count and seed', 'Compare against an analytic baseline'],
    status: 'available',
    build: supplierRisk,
    scenarios: [
      {
        id: 'scn-supplier-risk',
        name: 'Supplier outages in one term',
        expected: 'The analytic mean is Σ p × E[outage] = 0.05×21.33 + 0.10×3 + 0.08×6 + 0.20×2 ≈ 2.25 h per term. The run’s 95% interval for the mean should contain it, and most terms see no outage at all.',
        spec: {
          mode: 'monte-carlo-risk',
          params: {
            risks: [
              { elementId: 'svc-hosting', probability: 0.05, impact: { kind: 'triangular', min: 4, mode: 12, max: 48 } },
              { elementId: 'svc-payment', probability: 0.1, impact: { kind: 'uniform', min: 1, max: 5 } },
              { elementId: 'svc-identity', probability: 0.08, impact: { kind: 'exponential', mean: 6 } },
              { elementId: 'svc-email', probability: 0.2, impact: { kind: 'fixed', value: 2 } },
            ],
            dependence: { kind: 'independent' },
            samples: 20_000,
            seed: 20261204,
            unit: 'h',
            quantiles: [0.5, 0.9, 0.95, 0.99],
            thresholds: [],
          },
        },
      },
    ],
  },
  {
    id: 'enrolment-capacity',
    title: 'Enrolment capacity',
    kind: 'guided',
    brief: 'Peak enrolment demand against advisor and system capacity, with queues and utilization.',
    objectives: ['Declare demand, capacity and units', 'Read utilization, backlog and latency', 'Check conservation'],
    status: 'available',
    build: enrolmentCapacity,
    scenarios: [
      {
        id: 'scn-enrolment-capacity',
        name: 'Peak enrolment day',
        expected: 'Four advisors carry an offered load of about 0.92 (12 students an hour, 18.3 min each), so the queue builds at the advisors while the systems stay below 25% utilisation. The request count balances.',
        spec: {
          mode: 'capacity',
          params: {
            stations: [
              { elementId: 'proc-advise', servers: 4, service: { kind: 'triangular', min: 10, mode: 15, max: 30 }, discipline: 'fifo' },
              { elementId: 'app-sis', servers: 2, service: { kind: 'exponential', mean: 2 }, discipline: 'fifo' },
              { elementId: 'node-sis', servers: 1, service: { kind: 'exponential', mean: 0.8 }, discipline: 'fifo' },
            ],
            arrivals: { kind: 'poisson', rate: 0.2 },
            warmup: 60,
            seriesPoints: 97,
            maxTime: 480,
            maxEvents: 100_000,
            seed: 20261204,
            timeUnit: 'min',
          },
        },
      },
    ],
  },
  {
    id: 'online-retail-platform',
    title: 'Online retail platform',
    kind: 'case-study',
    brief:
      'A fictional outdoor retailer on 13 microservices across three cloud availability zones, with an external payment provider, fraud scoring, email and CDN. Nineteen views from goals to containers, several with nested elements, two saved generated views and five scenarios.',
    objectives: [
      'Trace a requirement from a stakeholder’s concern down to the cluster that realizes it',
      'Find single points of failure that a multi-zone platform still hides',
      'Model a saga with AND junctions and read its behaviour trace',
      'Find a capacity bottleneck at a provider and compare runs before and after the fix',
      'Price outages that propagate to the value stream, and check the run against the analytic mean',
    ],
    status: 'available',
    build: buildRetail,
    scenarios: RETAIL_SCENARIOS,
  },
  {
    id: 'core-banking-modernisation',
    title: 'Core banking modernisation',
    kind: 'case-study',
    brief:
      'A fictional retail bank replaces its mainframe step by step: an API layer and events, instant payments on a new engine to meet a regulatory deadline, then a cloud-native ledger. Four plateaus, sixteen dated work packages and a payment flow with AND and OR junctions.',
    objectives: [
      'Read baseline, transition and target plateaus and compare their architecture states',
      'Find the conflict a regulatory date creates in a roadmap, and the plan change that removes it',
      'Follow a payment through parallel screening, a three-way decision and manual review',
      'See what still depends on the mainframe while two ledgers run side by side',
      'Price programme risks and check the run against the analytic mean',
    ],
    status: 'available',
    build: buildBanking,
    scenarios: BANKING_SCENARIOS,
  },
  {
    id: 'security-operations',
    title: 'Security operations and incident response',
    kind: 'case-study',
    brief:
      'A fictional SaaS company’s security operations centre: alerts from a SIEM are enriched, triaged and, when malicious, handled as incidents with parallel containment, evidence and a data-protection assessment. Tools, identities, crown-jewel data and a one-year uplift plan. Uses all five simulation modes.',
    objectives: [
      'Follow an alert to a closed incident through exclusive choices, an AND split and join, and an OR merge',
      'See how one identity provider takes most security tools down, and how break-glass access limits the damage',
      'Size a triage team with a queueing model and measure what automation buys',
      'Estimate annual cyber losses from seven risks with six different loss distributions',
      'Schedule an uplift programme with an earliest start and a fixed date',
      'Select restricted data and fast-recovery systems with property-based generated views',
    ],
    status: 'available',
    build: buildSecurity,
    scenarios: SECURITY_SCENARIOS,
  },
  {
    id: 'it-value-chain',
    title: 'Running IT as a value chain',
    kind: 'case-study',
    brief:
      'The 150-person IT department of a fictional freight and logistics group, organised along the four value streams of the IT4IT™ standard: Strategy to Portfolio, Requirement to Deploy, Request to Fulfill and Detect to Correct. Twenty-two views, several with nested elements, five generated views and six scenarios across all five simulation modes.',
    objectives: [
      'Read an IT operating model as four value streams and the records they hand on',
      'See what a configuration database outage stops, and why production keeps running',
      'Follow an incident through three ways to restore service, with an AND junction and a rework loop',
      'Measure what a self-service portal does to the service desk queue',
      'Price failures whose losses reach several value streams, and check the run against the analytic mean',
      'Find a fixed audit date that comes before its prerequisite',
    ],
    status: 'available',
    build: buildItValueChain,
    scenarios: IT_SCENARIOS,
  },
  {
    id: 'devops-delivery',
    title: 'DevOps: from commit to customer',
    kind: 'case-study',
    brief:
      'A fictional booking-software company’s product teams deliver and run their own product: a merge to trunk runs a gated pipeline, one signed image moves through the environments, canaries and feature flags bring it to customers, and SLOs with error budgets decide when to page someone. Fourteen views, most with nested elements, four generated views, a two-year roadmap from a monthly release train to continuous delivery, and six scenarios across all five simulation modes.',
    objectives: [
      'Follow a change from merge to production and see the AND junction hold the quality gate until every parallel check is done',
      'See how a failed gate and a rolled-back canary both return to the author through one OR junction, and count the rework',
      'Compare the build runners at a release-day peak with and without a build cache',
      'Find what a feature-flag outage reaches, and how the SDK’s cached rules and a rollback stop it before customers notice',
      'Weigh a year of downtime against a 99.9% error budget and find which cause spends most of it',
      'Plan the roadmap from a release train to continuous delivery with a purchase date and a fixed cut-over',
    ],
    status: 'available',
    build: buildDevops,
    scenarios: DEVOPS_SCENARIOS,
  },
  {
    id: 'platform-engineering',
    title: 'Platform engineering',
    kind: 'case-study',
    brief:
      'A fictional freight software company runs its internal developer platform as a product for 24 stream-aligned teams: golden paths with self-service provisioning, a multi-tenant cluster with quotas and cost per tenant, and policy, secrets and observability built in. Fourteen views, five generated views and a two-year roadmap away from tickets. Uses all five simulation modes.',
    objectives: [
      'Follow a new service down a golden path through an AND split and join, a three-way policy decision, a rework loop and an OR merge',
      'See how far a control-plane outage reaches, and why the running workloads of every tenant keep serving',
      'Compare a ticket queue with self-service and a light review, using the same requests',
      'Price platform incidents whose blast radius reaches several tenant products at once',
      'Schedule a platform roadmap with earliest starts and a fixed contract date, and read the conflict it reports',
      'Read team structure, the platform product and the cluster in nested views, and select tenants with property-based generated views',
    ],
    status: 'available',
    build: buildPlatform,
    scenarios: PLATFORM_SCENARIOS,
  },
];
