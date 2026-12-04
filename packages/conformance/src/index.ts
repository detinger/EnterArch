/**
 * @enterarch/conformance — the versioned coverage manifest, the P0 release gate and the
 * capability-evidence manifest (PLAN.md 4.2, 4.4, 6.3).
 *
 * Every record in the edition inventory, rule package and notation registry carries a
 * ReviewStatus. The gate opens only when every advertised record is 'reviewed' against the
 * authorized specification. Until then, builds are pre-release and must name their
 * incomplete scope; this module produces that statement.
 */
import { getEdition, JUNCTION_TYPE, MAPPING_32_TO_4, type EditionId, type ReviewStatus } from '@enterarch/archimate-core';
import { ELEMENT_NOTATION_4, NOTATION_REVISION, RELATIONSHIP_NOTATION_4 } from '@enterarch/archimate-notation';
import { allRules, RULES_PACKAGE } from '@enterarch/archimate-rules';

export const COVERAGE_REPORT_VERSION = 1;

/**
 * Human sign-offs required by PLAN.md 4.4 items 2–3. They are recorded here only after the
 * named reviewer has signed the source-to-implementation trace or the rights inventory.
 */
export const SIGN_OFFS = { standardsReviewer: false, distributionOwner: false } as const;

export type CoverageArea =
  | 'element-inventory'
  | 'relationship-inventory'
  | 'junction'
  | 'semantic-rules'
  | 'element-notation'
  | 'relationship-notation'
  | 'edition-mapping';

export const AREA_LABELS: Record<CoverageArea, string> = {
  'element-inventory': 'Element inventory',
  'relationship-inventory': 'Relationship inventory',
  junction: 'Junction',
  'semantic-rules': 'Semantic rule patterns',
  'element-notation': 'Element notation',
  'relationship-notation': 'Relationship notation',
  'edition-mapping': 'ArchiMate 3.2 → 4 mapping',
};

export interface CoverageRow {
  area: CoverageArea;
  id: string;
  name: string;
  status: ReviewStatus;
  /** Number of source records; 'reviewed' additionally needs a specification locator. */
  sources: number;
  hasSpecificationLocator: boolean;
  note?: string;
}

export interface CoverageReport {
  reportVersion: number;
  edition: EditionId;
  editionName: string;
  revisions: { inventory: string; rules: string; notation: string };
  rows: CoverageRow[];
  summary: Record<CoverageArea, Record<ReviewStatus, number>>;
  totals: Record<ReviewStatus, number>;
  /** PLAN.md 4.4 item 1: zero unresolved (and nothing short of reviewed) for the advertised edition. */
  releaseGate: { open: boolean; blockers: number; reasons: string[] };
  /** Plain statement of the incomplete scope, for pre-release builds (PLAN.md 4.4 item 5). */
  incompleteScope: string[];
}

const hasLocator = (sources: { kind: string; locator?: string }[]) => sources.some((s) => s.kind === 'specification' && Boolean(s.locator));

/** Collect every status-bearing record for an edition. Deterministic order. */
export function coverageReport(edition: EditionId = 'archimate-4'): CoverageReport {
  const ed = getEdition(edition);
  const rows: CoverageRow[] = [];
  for (const t of ed.elementTypes) {
    rows.push({ area: 'element-inventory', id: t.id, name: t.name, status: t.status, sources: t.sources.length, hasSpecificationLocator: hasLocator(t.sources) });
  }
  for (const r of ed.relationshipTypes) {
    rows.push({ area: 'relationship-inventory', id: r.id, name: r.name, status: r.status, sources: r.sources.length, hasSpecificationLocator: hasLocator(r.sources), note: r.note });
  }
  rows.push({ area: 'junction', id: JUNCTION_TYPE, name: 'Junction (And / Or)', status: ed.junction.status, sources: ed.junction.sources.length, hasSpecificationLocator: hasLocator(ed.junction.sources), note: ed.junction.note });
  if (edition === 'archimate-4') {
    for (const p of allRules(edition)) {
      rows.push({ area: 'semantic-rules', id: p.id, name: `${p.relationships.join(', ')} (${p.basis})`, status: p.status, sources: p.sources.length, hasSpecificationLocator: hasLocator(p.sources), note: p.note });
    }
    for (const n of Object.values(ELEMENT_NOTATION_4)) {
      rows.push({ area: 'element-notation', id: n.typeId, name: `${n.outline} outline, ${n.glyph} glyph`, status: n.status, sources: n.sources.length, hasSpecificationLocator: hasLocator(n.sources), note: n.note });
    }
    for (const n of Object.values(RELATIONSHIP_NOTATION_4)) {
      rows.push({ area: 'relationship-notation', id: n.typeId, name: `${n.dash ? `dash ${n.dash}` : 'solid'}, ${n.sourceEnd} → ${n.targetEnd}`, status: n.status, sources: n.sources.length, hasSpecificationLocator: hasLocator(n.sources), note: n.note });
    }
    for (const m of MAPPING_32_TO_4) {
      // A mapping entry is only as reviewed as its sources: secondary or derived sources leave it provisional.
      const status: ReviewStatus = hasLocator(m.sources) ? 'reviewed' : m.sources.length ? 'provisional' : 'unresolved';
      rows.push({ area: 'edition-mapping', id: m.from, name: `${m.kind}${m.to ? ` → ${m.to}` : ''}`, status, sources: m.sources.length, hasSpecificationLocator: hasLocator(m.sources), note: m.suggestion });
    }
  }
  // 'reviewed' without a specification locator is not accepted (PLAN.md 4.3: annotate figure/table locators).
  for (const r of rows) if (r.status === 'reviewed' && !r.hasSpecificationLocator) r.status = 'provisional';

  const empty = (): Record<ReviewStatus, number> => ({ unresolved: 0, provisional: 0, reviewed: 0 });
  const summary = Object.fromEntries((Object.keys(AREA_LABELS) as CoverageArea[]).map((a) => [a, empty()])) as CoverageReport['summary'];
  const totals = empty();
  for (const r of rows) {
    summary[r.area][r.status] += 1;
    totals[r.status] += 1;
  }
  const blockers = totals.unresolved + totals.provisional;
  const reasons: string[] = [];
  if (totals.unresolved) reasons.push(`${totals.unresolved} records are unresolved (no usable source, or sources conflict).`);
  if (totals.provisional) reasons.push(`${totals.provisional} records are provisional (public secondary evidence only; not reviewed against the licensed C260 text).`);
  if (!SIGN_OFFS.standardsReviewer) reasons.push('Standards reviewer sign-off of the source-to-implementation trace is outstanding (PLAN.md 4.4 item 2).');
  if (!SIGN_OFFS.distributionOwner) reasons.push('Distribution owner sign-off of rights and notices is outstanding (PLAN.md 4.4 item 3).');

  const incompleteScope = [
    `Edition ${ed.name}: ${totals.reviewed} of ${rows.length} coverage records are reviewed against the authorized specification.`,
    `Element and relationship inventory: derived from the publisher’s public change list and secondary sources (${ed.elementTypes.length} element types).`,
    `Semantic rules: EnterArch-authored provisional patterns (${RULES_PACKAGE.revision}); not C260 Appendix B.`,
    `Notation: application-drawn symbols (${NOTATION_REVISION}); not compared with official figures.`,
    'Common Domain symbols and junction rules are unresolved in public sources.',
    'Exchange XML: import of ArchiMate 3.x files with a provisional 3.x → 4 migration, and export as ArchiMate 3.2 for Archi, as an Archi model file or exchange XML; tested with original fixtures and the schemas, not yet opened in Archi by a test. Archi .archimate files (model version 4 and later) are read and written; older Archi files are refused.',
    'Not yet available: the ArchiMate 4 viewpoint catalogue (needs the licensed text); challenges filter views with EnterArch-generated views instead.',
    'Published files replay the impact, behaviour and migration runs the publisher includes; scenarios cannot be run inside the offline viewer.',
  ];
  return {
    reportVersion: COVERAGE_REPORT_VERSION,
    edition,
    editionName: ed.name,
    revisions: { inventory: ed.revision, rules: RULES_PACKAGE.revision, notation: NOTATION_REVISION },
    rows,
    summary,
    totals,
    releaseGate: { open: blockers === 0 && SIGN_OFFS.standardsReviewer && SIGN_OFFS.distributionOwner, blockers, reasons },
    incompleteScope,
  };
}

/* ── Capability evidence (PLAN.md 6.3: "require evidence for each advertised capability") ── */

export type CapabilityStatus = 'available' | 'partial' | 'planned';

export interface Capability {
  id: string;
  module: string;
  title: string;
  status: CapabilityStatus;
  /** Repo-relative test files that exercise the capability. Required for 'available' and 'partial'. */
  evidence: string[];
  note?: string;
}

/**
 * Advertised capabilities. The coverage script fails if an available or partial
 * capability names no evidence, or names a file that does not exist.
 */
export const CAPABILITIES: Capability[] = [
  { id: 'inventory-4', module: 'Core', title: 'ArchiMate 4 provisional inventory (42 element types, 11 relationships) with per-record status and sources', status: 'partial', evidence: ['packages/archimate-core/test/core.test.ts', 'packages/conformance/test/conformance.test.ts'], note: 'Provisional: not reviewed against the licensed C260 text.' },
  { id: 'history', module: 'Core', title: 'Transactional edit history: one undo reverts a combined graph and view change', status: 'available', evidence: ['packages/archimate-core/test/core.test.ts'] },
  { id: 'remove-vs-delete', module: 'Core', title: 'Remove from view keeps the concept; delete from model cascades with an impact preview', status: 'available', evidence: ['packages/archimate-core/test/core.test.ts'] },
  { id: 'rules', module: 'Validator', title: 'One rule engine for palette, connect menus, validation, import and publish', status: 'partial', evidence: ['packages/archimate-rules/test/rules.test.ts'], note: 'EnterArch-authored provisional patterns, not Appendix B.' },
  { id: 'validator', module: 'Validator', title: 'Errors, warnings, recommendations and info with repairs; commits refused on new Errors', status: 'available', evidence: ['packages/archimate-rules/test/rules.test.ts'] },
  { id: 'notation', module: 'Renderer', title: 'Single notation registry and pure SVG scene shared by editor, viewer and export', status: 'partial', evidence: ['packages/archimate-renderer/test/renderer.test.ts'], note: 'Symbols unresolved until compared with official figures.' },
  { id: 'modeler', module: 'Modeler', title: 'React Flow modeler: palette drop, rule-filtered keyboard connection, undo/redo, autosave and reopen after reload', status: 'available', evidence: ['tests/e2e/studio-slice.spec.ts'] },
  { id: 'slice', module: 'Studio', title: 'Rendering-to-publishing slice: example → modeler → worker simulation → results → offline HTML opened with networking blocked', status: 'available', evidence: ['tests/e2e/studio-slice.spec.ts', 'tests/e2e/offline-publish.spec.ts'] },
  { id: 'repository', module: 'Repository', title: 'Local IndexedDB storage with revisions, optimistic concurrency and last-valid recovery', status: 'available', evidence: ['packages/repository/test/repository.test.ts'] },
  { id: 'backup', module: 'Repository', title: 'Native project backup and staged restore', status: 'available', evidence: ['packages/repository/test/repository.test.ts'] },
  { id: 'views-projection', module: 'MultiView', title: 'Domain × aspect matrix, domain view, relationship matrix with CSV, and view filters that explain hidden items', status: 'available', evidence: ['packages/archimate-views/test/views.test.ts', 'packages/archimate-views/test/filter.test.ts', 'packages/archimate-views/test/matrix.test.ts', 'tests/e2e/explorer.spec.ts'] },
  {
    id: 'views-generated',
    module: 'MultiView',
    title: 'Generated views: catalogue of saved queries and layouts, resolved live, explained per element, saved or turned into editable views',
    status: 'partial',
    evidence: ['packages/archimate-views/test/query.test.ts', 'packages/archimate-views/test/catalogue.test.ts', 'tests/e2e/explorer.spec.ts'],
    note: 'EnterArch-generated catalogue only; the C260 example viewpoints need the licensed text.',
  },
  { id: 'layout', module: 'MultiView', title: 'Deterministic domain-band, layered, tree and grid layout; arrange as one undoable command', status: 'available', evidence: ['packages/archimate-views/test/layout.test.ts', 'tests/e2e/explorer.spec.ts'] },
  {
    id: 'connection-routing',
    module: 'MultiView',
    title: 'Connections that would run through an element are routed around it with right-angled bends (arrange, generated views, on request); connections are drawn above elements',
    status: 'available',
    evidence: ['packages/archimate-views/test/route.test.ts', 'apps/studio/src/examples/examples.test.ts', 'tests/e2e/routing.spec.ts'],
    note: 'Views with more than 1,500 elements are not routed, and very large views may leave some connections unrouted (a fixed work limit); the Modeler says how many.',
  },
  { id: 'analysis', module: 'Analysis', title: 'Directional reachability with explicit traversal policy, paths, cycles and bottleneck candidates', status: 'available', evidence: ['packages/analysis/test/reach.test.ts', 'packages/analysis/test/metrics.test.ts'] },
  {
    id: 'analysis-states-metrics',
    module: 'Analysis',
    title: 'Property metrics and heatmap with method, thresholds, units and unknown values; architecture-state comparison',
    status: 'available',
    evidence: ['packages/analysis/test/properties.test.ts', 'packages/analysis/test/states.test.ts', 'tests/e2e/explorer.spec.ts'],
    note: 'State membership is an EnterArch convention (plateau composes or aggregates the element), shown next to results.',
  },
  { id: 'drill-through', module: 'Results', title: 'Drill-through from matrices, bands, results and analysis to the elements, propagation paths and the Modeler', status: 'available', evidence: ['tests/e2e/explorer.spec.ts', 'tests/e2e/studio-slice.spec.ts'] },
  { id: 'sim-impact', module: 'Simulation', title: 'Deterministic discrete-event impact propagation with seed, trace and run provenance', status: 'available', evidence: ['packages/simulation/test/engine.test.ts', 'packages/simulation/test/params-csv.test.ts'] },
  {
    id: 'sim-behaviour',
    module: 'Simulation',
    title: 'Behaviour mode: ordered event trace over triggering and flow with explicit split, join and tie-break rules',
    status: 'available',
    evidence: ['packages/simulation/test/behaviour.test.ts', 'apps/studio/src/examples/examples.test.ts'],
    note: 'Token semantics are EnterArch conventions stated with each run, not normative ArchiMate semantics.',
  },
  {
    id: 'sim-migration',
    module: 'Simulation',
    title: 'Migration mode: plateau order, work-package schedule, critical path, transition rules and conflicts',
    status: 'available',
    evidence: ['packages/simulation/test/migration.test.ts', 'apps/studio/src/examples/examples.test.ts', 'tests/e2e/phase5.spec.ts'],
    note: 'Plateau membership and the default transition rule are EnterArch conventions stated with each run.',
  },
  {
    id: 'sim-risk',
    module: 'Simulation',
    title: 'Monte Carlo risk mode: seeded sampling, quantiles, exceedance, convergence and per-element shares, checked against analytic baselines',
    status: 'available',
    evidence: ['packages/simulation/test/risk.test.ts', 'apps/studio/src/examples/examples.test.ts', 'tests/e2e/phase5.spec.ts'],
  },
  {
    id: 'sim-capacity',
    module: 'Simulation',
    title: 'Capacity mode: discrete-event queueing with utilization, backlog, latency and a conservation check, checked against queueing formulas',
    status: 'available',
    evidence: ['packages/simulation/test/capacity.test.ts', 'apps/studio/src/examples/examples.test.ts'],
  },
  {
    id: 'sim-workbench',
    module: 'Results',
    title: 'Scenario editor and result views for all five modes, run in a worker with progress, cancel, conventions, charts with tables and CSV',
    status: 'available',
    evidence: ['tests/e2e/phase5.spec.ts', 'tests/e2e/studio-slice.spec.ts'],
  },
  {
    id: 'revision-compare',
    module: 'Results',
    title: 'Revision comparison: field-level model differences in project history and between runs on different snapshots',
    status: 'available',
    evidence: ['packages/archimate-core/test/diff.test.ts', 'tests/e2e/phase5.spec.ts'],
  },
  { id: 'publish-html', module: 'Publisher', title: 'Single-file offline HTML with safe embedding, redaction and validation gate', status: 'available', evidence: ['packages/publisher/test/publisher.test.ts', 'packages/publisher/test/read.test.ts', 'tests/e2e/offline-publish.spec.ts'] },
  {
    id: 'publish-replay',
    module: 'Publisher',
    title: 'Opt-in run records in published files, scoped to the published content, replayed on the views in the offline viewer with the same replay code as Studio',
    status: 'partial',
    note: 'Impact, behaviour and migration runs replay; risk and capacity runs show their results only. Running scenarios inside the viewer is not included.',
    evidence: ['packages/simulation/test/replay.test.ts', 'packages/publisher/test/publisher.test.ts', 'tests/e2e/offline-publish.spec.ts', 'tests/e2e/phase7-publish.spec.ts'],
  },
  {
    id: 'publish-presets',
    module: 'Publisher',
    title: 'Sharing presets (full model, stakeholder views, names only, analysis handover); custom settings named as such and remembered per project',
    status: 'available',
    evidence: ['packages/publisher/test/publisher.test.ts', 'tests/e2e/phase7-publish.spec.ts'],
  },
  { id: 'example-campus', module: 'Examples', title: 'Guided example: campus service outage (starter and completed, with scenario)', status: 'available', evidence: ['apps/studio/src/examples/examples.test.ts'] },
  { id: 'examples-modes', module: 'Examples', title: 'Four further guided examples, one per simulation mode, each with a checked expected outcome', status: 'available', evidence: ['apps/studio/src/examples/examples.test.ts', 'tests/e2e/phase5.spec.ts'] },
  {
    id: 'exchange-xml',
    module: 'Interchange',
    title: 'Open Group exchange format (3.1 schemas): hardened parse, preview, original file kept; export of ArchiMate 4 projects as 3.2 content for Archi with every type change listed',
    status: 'partial',
    evidence: ['packages/io/test/exchange.test.ts', 'packages/io/test/xsd.test.ts', 'packages/io/test/dom-parser.test.ts', 'packages/io/test/export3.test.ts', 'tests/e2e/phase5.spec.ts'],
    note: 'Export writes ArchiMate 3.2 types (no ArchiMate 4 exchange schema exists to target) and follows the structure Archi 5 reads; it has not yet been imported into Archi by a test. XSDs are fetched locally by npm run fetch:xsd and pinned by SHA-256. Tested with original fixtures only.',
  },
  {
    id: 'fixture-profiles',
    module: 'Conformance',
    title: 'Seeded fixture profiles S, M, L and XL (up to 10,000 elements, 20,000 relationships and a 1,021-node view) built only from relationships the rules permit; npm run perf times 17 core operations on them',
    status: 'available',
    evidence: ['packages/fixtures/test/fixtures.test.ts', 'tests/e2e/large-model.spec.ts', 'conformance/perf-report.md'],
    note: 'S, M and L are unit-tested for zero Error diagnostics and identical output per seed; XL is used by the perf harness only. Timings are informative and not asserted in npm test.',
  },
  {
    id: 'archi-model-import',
    module: 'Interchange',
    title: 'Import of Archi model files (.archimate, model version 4.0.0 and later, plain XML or zip archive) through the same reviewed 3.x → 4 migration as exchange XML',
    status: 'partial',
    evidence: ['packages/io/test/archi.test.ts', 'packages/io/test/archi-write.test.ts', 'tests/e2e/archi-import.spec.ts'],
    note: 'Nested bounds, default sizes (-1) and centre-offset bendpoints are converted as Archi’s exchange exporter does. Sketch and canvas views, images, colours and fonts are left out with a listed issue. Tested with original fixtures; Archi’s format is not a published standard.',
  },
  {
    id: 'archi-model-export',
    module: 'Interchange',
    title: 'Export as an Archi model file (.archimate, Archi 5 model version 5.0.0) that opens with File → Open…, written from the same 3.2 mapping as the exchange export',
    status: 'partial',
    evidence: ['packages/io/test/archi-write.test.ts', 'tests/e2e/phase5.spec.ts'],
    note: 'Archi’s format is not a published standard. Folder types, access-type values, junction types, profiles and the model version were read from Archi 5.12’s own model package; no test opens the file in Archi yet (scripts/archi-import-check.sh does, with a local Archi).',
  },
  {
    id: 'migration-32',
    module: 'Interchange',
    title: 'ArchiMate 3.x → 4 migration: per-item preview and decisions, live destination validation, recorded origin and losses',
    status: 'partial',
    evidence: ['packages/io/test/migrate.test.ts', 'tests/e2e/phase5.spec.ts'],
    note: 'Mappings follow the provisional 3.2 → 4 table, not the licensed C260 migration guidance.',
  },
  {
    id: 'challenges',
    module: 'Challenges',
    title: 'Six formative challenge types (selection, connect from/to, model repair, view filtering, impact interpretation, scenario comparison): legality first, then the task, equivalent valid answers accepted, retry without changing any project',
    status: 'available',
    evidence: ['apps/studio/src/challenges/challenges.test.ts', 'tests/e2e/phase6-challenges.spec.ts', 'tests/e2e/studio-slice.spec.ts'],
    note: 'Checked against EnterArch’s provisional rules. View filtering uses EnterArch-generated views, not the C260 viewpoints.',
  },
  {
    id: 'learn',
    module: 'Learn',
    title: 'Six lesson units: explanation with sources, validated canvas example (opens as a copy), activity with engine-computed answers, debrief and Archi (3.2) notes',
    status: 'partial',
    evidence: ['apps/studio/src/learn/lessons.test.ts', 'tests/e2e/phase6-learn.spec.ts'],
    note: 'Explanations are EnterArch wording on the provisional inventory; not reviewed against the licensed specification.',
  },
  {
    id: 'reference-archi',
    module: 'Reference',
    title: 'Reference element types list their ArchiMate 3.2 (Archi) names and the lessons that use them',
    status: 'available',
    evidence: ['packages/io/test/export3.test.ts', 'apps/studio/src/learn/lessons.test.ts'],
  },
];

export function capabilityProblems(exists: (path: string) => boolean, capabilities: Capability[] = CAPABILITIES): string[] {
  const problems: string[] = [];
  for (const c of capabilities) {
    if (c.status === 'planned') continue;
    if (c.evidence.length === 0) problems.push(`${c.id}: advertised as ${c.status} without evidence.`);
    for (const e of c.evidence) if (!exists(e)) problems.push(`${c.id}: evidence file ${e} does not exist.`);
  }
  return problems;
}

/** Markdown rendering of the report, for conformance/reports. */
export function coverageMarkdown(report: CoverageReport, capabilities: Capability[] = CAPABILITIES): string {
  const lines: string[] = [];
  lines.push(`# EnterArch coverage report — ${report.editionName}`, '');
  lines.push(`Report version ${report.reportVersion} · inventory ${report.revisions.inventory} · rules ${report.revisions.rules} · notation ${report.revisions.notation}`, '');
  lines.push(`**Release gate: ${report.releaseGate.open ? 'open' : 'CLOSED'}** (${report.releaseGate.blockers} blocking records)`, '');
  for (const r of report.releaseGate.reasons) lines.push(`- ${r}`);
  lines.push('', '## Incomplete scope (pre-release statement)', '');
  for (const s of report.incompleteScope) lines.push(`- ${s}`);
  lines.push('', '## Summary by area', '', '| Area | Unresolved | Provisional | Reviewed |', '| --- | ---: | ---: | ---: |');
  for (const [area, c] of Object.entries(report.summary)) lines.push(`| ${AREA_LABELS[area as CoverageArea]} | ${c.unresolved} | ${c.provisional} | ${c.reviewed} |`);
  lines.push(`| **Total** | ${report.totals.unresolved} | ${report.totals.provisional} | ${report.totals.reviewed} |`);
  lines.push('', '## Capabilities and evidence', '', '| Capability | Module | Status | Evidence |', '| --- | --- | --- | --- |');
  for (const c of capabilities) lines.push(`| ${c.title}${c.note ? ` — ${c.note}` : ''} | ${c.module} | ${c.status} | ${c.evidence.map((e) => `\`${e}\``).join('<br>') || '—'} |`);
  lines.push('', '## Records', '', '| Area | Id | Name | Status | Sources |', '| --- | --- | --- | --- | ---: |');
  for (const r of report.rows) lines.push(`| ${AREA_LABELS[r.area]} | \`${r.id}\` | ${r.name.replace(/\|/g, '\\|')} | ${r.status} | ${r.sources} |`);
  lines.push('');
  return lines.join('\n');
}
