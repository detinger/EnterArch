import { addElement, addRelationship, createProject, type DomainId, type Element, type Project, type Relationship } from '@enterarch/archimate-core';

/**
 * Realistic EnterArch-authored fixture: a public library moving its lending system to a
 * hosted platform. Covers every domain, Common Domain instances with and without a declared
 * context, an and-junction, two plateaus with overlapping members, numeric / non-numeric /
 * missing properties with units, and a serving cycle (app-ils ⇄ app-portal).
 */

type El = [id: string, type: string, name: string, extra?: Partial<Element>];
type Rel = [id: string, type: Relationship['type'], source: string, target: string, extra?: Partial<Relationship>];

const ctx = (domainContext: DomainId): Partial<Element> => ({ domainContext });

export const ELEMENTS: El[] = [
  // Motivation
  ['stk-members', 'stakeholder', 'Library members'],
  ['drv-demand', 'driver', 'Rising demand for e-books'],
  ['goal-access', 'goal', 'Lend anywhere, any time'],
  ['req-online', 'requirement', 'Online loans within 2 minutes'],
  ['prin-reuse', 'principle', 'Reuse shared platforms'],
  // Strategy
  ['cap-lending', 'capability', 'Lending'],
  ['cap-catalogue', 'capability', 'Catalogue management'],
  ['res-collection', 'resource', 'Collection'],
  ['vs-borrow', 'value-stream', 'Borrow a title'],
  ['coa-digital', 'course-of-action', 'Go digital first'],
  // Business
  ['act-member', 'business-actor', 'Member'],
  ['act-desk', 'business-actor', 'Front desk team'],
  ['act-it', 'business-actor', 'IT team'],
  ['bif-portal', 'business-interface', 'Member portal'],
  ['bo-loan', 'business-object', 'Loan record'],
  ['prod-membership', 'product', 'Membership'],
  // Common Domain
  ['role-borrower', 'role', 'Borrower', ctx('business')],
  ['proc-lend', 'process', 'Lend item', ctx('business')],
  ['proc-return', 'process', 'Return item', ctx('business')],
  ['proc-stocktake', 'process', 'Stocktake'],
  ['svc-lending', 'service', 'Lending service', ctx('business')],
  ['svc-loans-api', 'service', 'Loans API', { ...ctx('application'), properties: [{ key: 'availability', value: '99.5', unit: '%' }] }],
  ['fn-loans', 'function', 'Manage loans', ctx('application')],
  ['svc-hosting', 'service', 'Hosting service', ctx('technology')],
  ['evt-overdue', 'event', 'Item overdue', ctx('business')],
  ['loc-main', 'location', 'Main branch'],
  ['j-and', 'junction', '', { junctionType: 'and' }],
  // Application
  [
    'app-ils',
    'application-component',
    'Integrated library system',
    {
      properties: [
        { key: 'cost', value: '12000', unit: 'EUR' },
        { key: 'criticality', value: 'high' },
        { key: 'cost', value: '99999', unit: 'EUR' },
      ],
    },
  ],
  ['app-portal', 'application-component', 'Portal web app', { properties: [{ key: 'cost', value: ' 4500 ', unit: 'EUR' }] }],
  ['aif-api', 'application-interface', 'Loans REST API', { properties: [{ key: 'cost', value: 'n/a' }] }],
  ['do-loan', 'data-object', 'Loan table'],
  // Technology
  ['node-vm', 'node', 'Library VM', { properties: [{ key: 'cost', value: '300', unit: 'EUR/month' }] }],
  ['sys-db', 'system-software', 'PostgreSQL', { properties: [{ key: 'cost', value: '' }] }],
  ['art-ils', 'artifact', 'ils-2.4.war'],
  ['dev-kiosk', 'device', 'Self-service kiosk'],
  ['net-lan', 'communication-network', 'Branch LAN'],
  ['mat-book', 'material', 'Printed book'],
  // Implementation and migration
  ['plat-base', 'plateau', 'Baseline 2026'],
  ['plat-target', 'plateau', 'Target 2027'],
  ['wp-migrate', 'work-package', 'Migrate to hosted ILS'],
  ['del-cloud', 'deliverable', 'Hosted ILS deployment'],
  ['evt-golive', 'event', 'Go-live', ctx('implementation-migration')],
];

export const RELATIONSHIPS: Rel[] = [
  // Motivation and strategy
  ['r-infl-stk-drv', 'influence', 'stk-members', 'drv-demand'],
  ['r-infl-drv-goal', 'influence', 'drv-demand', 'goal-access'],
  ['r-real-req-goal', 'realization', 'req-online', 'goal-access'],
  ['r-real-prin-goal', 'realization', 'prin-reuse', 'goal-access'],
  ['r-real-svc-req', 'realization', 'svc-loans-api', 'req-online'],
  ['r-real-coa-goal', 'realization', 'coa-digital', 'goal-access'],
  ['r-real-cap-coa', 'realization', 'cap-lending', 'coa-digital'],
  ['r-assign-res-cap', 'assignment', 'res-collection', 'cap-lending'],
  ['r-real-proc-cap', 'realization', 'proc-lend', 'cap-lending'],
  ['r-real-app-cap', 'realization', 'app-ils', 'cap-catalogue'],
  ['r-serve-cap-vs', 'serving', 'cap-lending', 'vs-borrow'],
  ['r-real-book-res', 'realization', 'mat-book', 'res-collection'],
  // Business
  ['r-assign-member-role', 'assignment', 'act-member', 'role-borrower'],
  ['r-assign-desk-lend', 'assignment', 'act-desk', 'proc-lend'],
  ['r-assign-desk-return', 'assignment', 'act-desk', 'proc-return'],
  ['r-assign-desk-stock', 'assignment', 'act-desk', 'proc-stocktake'],
  ['r-serve-lending-role', 'serving', 'svc-lending', 'role-borrower'],
  ['r-assign-portal-svc', 'assignment', 'bif-portal', 'svc-lending'],
  ['r-serve-portal-member', 'serving', 'bif-portal', 'act-member'],
  ['r-access-lend-loan', 'access', 'proc-lend', 'bo-loan', { accessMode: 'write' }],
  ['r-access-return-loan', 'access', 'proc-return', 'bo-loan', { accessMode: 'readwrite' }],
  ['r-trigger-overdue-return', 'triggering', 'evt-overdue', 'proc-return'],
  ['r-agg-prod-svc', 'aggregation', 'prod-membership', 'svc-lending'],
  ['r-agg-loc-desk', 'aggregation', 'loc-main', 'act-desk'],
  ['r-agg-loc-kiosk', 'aggregation', 'loc-main', 'dev-kiosk'],
  ['r-j1', 'realization', 'proc-lend', 'j-and'],
  ['r-j2', 'realization', 'proc-return', 'j-and'],
  ['r-j3', 'realization', 'j-and', 'svc-lending'],
  // Application
  ['r-real-fn-api', 'realization', 'fn-loans', 'svc-loans-api'],
  ['r-assign-ils-fn', 'assignment', 'app-ils', 'fn-loans'],
  ['r-serve-api-lend', 'serving', 'svc-loans-api', 'proc-lend'],
  ['r-assign-aif-api', 'assignment', 'aif-api', 'svc-loans-api'],
  ['r-comp-ils-aif', 'composition', 'app-ils', 'aif-api'],
  ['r-access-fn-do', 'access', 'fn-loans', 'do-loan', { accessMode: 'write' }],
  ['r-real-do-bo', 'realization', 'do-loan', 'bo-loan'],
  ['r-serve-ils-portal', 'serving', 'app-ils', 'app-portal'],
  ['r-serve-portal-ils', 'serving', 'app-portal', 'app-ils'],
  ['r-serve-app-member', 'serving', 'app-portal', 'act-member'],
  // Technology
  ['r-real-art-ils', 'realization', 'art-ils', 'app-ils'],
  ['r-assign-vm-art', 'assignment', 'node-vm', 'art-ils'],
  ['r-assign-vm-sys', 'assignment', 'node-vm', 'sys-db'],
  ['r-assign-vm-host', 'assignment', 'node-vm', 'svc-hosting'],
  ['r-serve-host-ils', 'serving', 'svc-hosting', 'app-ils'],
  ['r-agg-vm-lan', 'aggregation', 'node-vm', 'net-lan'],
  ['r-serve-lan-kiosk', 'serving', 'net-lan', 'dev-kiosk'],
  ['r-serve-kiosk-member', 'serving', 'dev-kiosk', 'act-member'],
  // Implementation and migration
  ['r-pb-ils', 'composition', 'plat-base', 'app-ils'],
  ['r-pb-vm', 'composition', 'plat-base', 'node-vm'],
  ['r-pb-lend', 'aggregation', 'plat-base', 'proc-lend'],
  ['r-pt-ils', 'composition', 'plat-target', 'app-ils'],
  ['r-pt-aif', 'composition', 'plat-target', 'aif-api'],
  ['r-pt-lend', 'aggregation', 'plat-target', 'proc-lend'],
  ['r-pt-portal', 'aggregation', 'plat-target', 'app-portal'],
  ['r-trigger-plateaus', 'triggering', 'plat-base', 'plat-target'],
  ['r-real-wp-del', 'realization', 'wp-migrate', 'del-cloud'],
  ['r-real-del-pt', 'realization', 'del-cloud', 'plat-target'],
  ['r-trigger-wp-golive', 'triggering', 'wp-migrate', 'evt-golive'],
  ['r-assign-it-wp', 'assignment', 'act-it', 'wp-migrate'],
];

const FIXED_TIME = '2026-12-04T00:00:00.000Z';

/** Deterministic Fisher–Yates shuffle (mulberry32), for insertion-order independence tests. */
export function shuffled<T>(list: readonly T[], seed: number): T[] {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Build the library project; `seed` shuffles the insertion order of elements and relationships. */
export function library(seed?: number): Project {
  let p = createProject({ name: 'Library lending', id: 'prj-library', now: FIXED_TIME });
  p = { ...p, views: [{ ...p.views[0], id: 'view-main' }], workspace: { ...p.workspace, lastViewId: 'view-main' } };
  const els = seed === undefined ? ELEMENTS : shuffled(ELEMENTS, seed);
  const rels = seed === undefined ? RELATIONSHIPS : shuffled(RELATIONSHIPS, seed + 1);
  for (const [id, type, name, extra] of els) p = addElement(p, { id, type, name, ...extra }).project;
  for (const [id, type, source, target, extra] of rels) {
    p = addRelationship(p, { id, type, source, target, provenance: { origin: 'user', createdAt: FIXED_TIME }, ...extra }).project;
  }
  return p;
}

/** Small project of application components with explicit relationships. */
export function mini(elements: (string | [string, string, string?])[], relationships: Rel[] = []): Project {
  let p = createProject({ name: 'Mini', id: 'prj-mini', now: FIXED_TIME });
  for (const e of elements) {
    const [id, type, name] = typeof e === 'string' ? [e, 'application-component', e] : e;
    p = addElement(p, { id, type, name: name ?? id }).project;
  }
  for (const [id, type, source, target, extra] of relationships) {
    p = addRelationship(p, { id, type, source, target, provenance: { origin: 'user', createdAt: FIXED_TIME }, ...extra }).project;
  }
  return p;
}
