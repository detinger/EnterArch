/**
 * Performance harness (PLAN.md Phase 7: performance tuning and larger fixture profiles).
 * Measures the main UI-independent operations on each generated fixture profile and prints
 * the median of several runs. Writes conformance/perf-report.json and conformance/perf-report.md;
 * when conformance/perf-baseline.json exists, the summary compares against it.
 *
 * Run with `npm run perf` (scripts/perf.mjs loads this file through Vite's module runner).
 * Options: --profiles S,M,L,XL  --runs 5  --seed N  --baseline <json>  --no-write
 *          --save-baseline [--note <text>]  (write conformance/perf-baseline.json instead of the report)
 * Timings are informative only; nothing here runs in `npm test`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moveNodes, parseProject, snapshotHash, type Project, type View } from '@enterarch/archimate-core';
import { buildScene } from '@enterarch/archimate-renderer';
import { validateProject } from '@enterarch/archimate-rules';
import { applyViewFilter, layoutView, materializeView, routeViewConnections } from '@enterarch/archimate-views';
import { candidateBottlenecks } from '@enterarch/analysis';
import { createRun } from '@enterarch/simulation';
import { assembleHtml, buildBundle, type PublishBundle } from '@enterarch/publisher';
import { applyMigration, exportArchimate3, parseExchangeXml, planMigration, type ExchangeModel, type MigrationPlan } from '@enterarch/io';
import {
  DEFAULT_FIXTURE_SEED,
  FIXTURE_PROFILES,
  FIXTURE_PROFILE_IDS,
  fixtureStats,
  generateFixture,
  largestView,
  type FixtureProfileId,
  type FixtureStats,
} from '@enterarch/fixtures';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BASELINE_PATH = join(ROOT, 'conformance', 'perf-baseline.json');
const TEMPLATE_PATH = join(ROOT, 'apps', 'viewer', 'dist', 'viewer-template.html');
const FALLBACK_TEMPLATE =
  '<!doctype html><html><head><meta charset="utf-8"><title>__ENTERARCH_TITLE__</title></head>' +
  '<body><script type="application/json" id="enterarch-bundle">__ENTERARCH_BUNDLE__</script></body></html>';
const FIXED_NOW = '2026-01-01T00:00:00.000Z';

export interface OpResult {
  op: string;
  runs: number;
  medianMs: number;
  minMs: number;
  maxMs: number;
}

export interface ProfileResult {
  profile: FixtureProfileId;
  stats: FixtureStats & { jsonBytes: number; exchangeXmlBytes: number };
  ops: OpResult[];
}

export interface PerfReport {
  harness: 'enterarch-perf/1';
  generatedAt: string;
  /** Free text recorded with --note, e.g. which code state a baseline measures. */
  note?: string;
  seed: number;
  runs: number;
  machine: { cpu: string; cores: number; memoryGb: number; platform: string; arch: string; osRelease: string };
  node: string;
  v8: string;
  template: 'viewer-template' | 'fallback';
  xmlParser: string;
  profiles: ProfileResult[];
}

interface Op {
  name: string;
  /** Not measured for these profiles (too slow to be useful). */
  skip?: FixtureProfileId[];
  run: () => unknown;
}

const gc = (globalThis as { gc?: () => void }).gc;

async function measure(op: Op, runs: number): Promise<OpResult> {
  await op.run(); // warm-up
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    gc?.();
    const t0 = performance.now();
    await op.run();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  const median = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
  return { op: op.name, runs, medianMs: round(median), minMs: round(times[0]), maxMs: round(times[times.length - 1]) };
}

const round = (ms: number) => Math.round(ms * 100) / 100;

function args(argv: string[]): { profiles: FixtureProfileId[]; runs: number; seed: number; baseline?: string; write: boolean; saveBaseline: boolean; note?: string } {
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const profiles = (get('profiles')?.split(',') ?? FIXTURE_PROFILE_IDS).map((p) => p.trim().toUpperCase()) as FixtureProfileId[];
  for (const p of profiles) if (!FIXTURE_PROFILES[p]) throw new Error(`Unknown profile ${p}; use ${FIXTURE_PROFILE_IDS.join(', ')}.`);
  return {
    profiles,
    runs: Math.max(1, Number(get('runs') ?? 5)),
    seed: Number(get('seed') ?? DEFAULT_FIXTURE_SEED),
    baseline: get('baseline') ?? (existsSync(BASELINE_PATH) ? BASELINE_PATH : undefined),
    write: !argv.includes('--no-write'),
    saveBaseline: argv.includes('--save-baseline'),
    note: get('note'),
  };
}

type DomParserLike = { parseFromString(text: string, type: string): Document };

/** Environment supplied by scripts/perf.mjs: Node has no DOMParser, so the launcher injects jsdom's. */
export interface PerfEnv {
  domParser: DomParserLike;
  xmlParser: string;
}

function opsFor(project: Project, raw: unknown, view: View, template: string, xml: string, parser: DomParserLike, id: FixtureProfileId): Op[] {
  const focusId = view.nodes.find((n) => project.elements[n.conceptId]?.type === 'application-component')?.conceptId ?? view.nodes[0].conceptId;
  const scenario = project.scenarios[0];
  let bundle: PublishBundle | undefined;
  let staged: ExchangeModel | undefined;
  let plan: MigrationPlan | undefined;
  const publishOptions = { scope: 'full-model' as const, includeDocumentation: true, includeProperties: true, includeScenarios: false, appVersion: 'perf' };
  const ops: Op[] = [
    { name: 'generateFixture', run: () => generateFixture(id) },
    { name: 'parseProject', run: () => parseProject(raw) },
    { name: 'validateProject', run: () => validateProject(project) },
    { name: 'snapshotHash', run: () => snapshotHash(project) },
    { name: 'buildScene (largest view)', run: () => buildScene(project, view) },
    {
      name: 'applyViewFilter (criteria)',
      run: () => applyViewFilter(project, view, { text: 'serv', domains: ['business', 'application', 'common'], properties: [{ key: 'availability', op: 'gte', value: '99.5' }] }),
    },
    { name: 'applyViewFilter (focus, depth 3)', run: () => applyViewFilter(project, view, { focus: { elementIds: [focusId], direction: 'both', depth: 3 } }) },
    { name: 'layoutView layered (largest view)', run: () => layoutView(project, view, { kind: 'layered' }) },
    { name: 'layoutView domain-bands (largest view)', run: () => layoutView(project, view, { kind: 'domain-bands' }) },
    {
      name: 'route connections after arrange (largest view)',
      run: () => {
        const moved = moveNodes(project, view.id, layoutView(project, view, { kind: 'domain-bands' }));
        return routeViewConnections(moved, moved.views.find((v) => v.id === view.id)!, 'reset');
      },
    },
    { name: 'route blocked connections (largest view)', run: () => routeViewConnections(project, view, 'blocked') },
    { name: 'materializeView domain overview (all elements)', run: () => materializeView(project, { name: 'Domains', query: {}, layout: { kind: 'domain-bands' } }, 'domains') },
    {
      name: 'impact run (createRun → runToEnd)',
      run: () => {
        const run = createRun(project, { mode: 'impact-propagation', params: scenario.parameters as never }, { scenarioName: scenario.name, modelHash: 'perf', runId: 'perf', now: () => FIXED_NOW });
        run.runToEnd();
        return run.result();
      },
    },
    {
      name: 'buildBundle',
      run: async () => {
        const r = await buildBundle(project, publishOptions, FIXED_NOW);
        if (!r.ok) throw new Error(r.errors.slice(0, 3).join('; '));
        bundle = r.bundle;
      },
    },
    { name: 'assembleHtml', run: () => assembleHtml(template, bundle!) },
    { name: 'exportArchimate3', run: () => exportArchimate3(project, { now: FIXED_NOW }) },
    {
      name: 'parseExchangeXml',
      run: () => {
        const r = parseExchangeXml(xml, { domParser: parser });
        if (!r.ok || !r.model) throw new Error(`exchange parse failed: ${r.issues[0]?.message}`);
        staged = r.model;
      },
    },
    { name: 'planMigration', run: () => (plan = planMigration(staged!)) },
    { name: 'applyMigration', run: () => applyMigration(staged!, plan!, {}, { projectId: 'perf-import', now: FIXED_NOW }) },
    { name: 'candidateBottlenecks (Analysis page)', skip: ['XL'], run: () => candidateBottlenecks(project, 5) },
  ];
  return ops.filter((o) => !o.skip?.includes(id));
}

export async function main(argv: string[], env: PerfEnv): Promise<PerfReport> {
  const opts = args(argv);
  const hasTemplate = existsSync(TEMPLATE_PATH);
  const template = hasTemplate ? readFileSync(TEMPLATE_PATH, 'utf8') : FALLBACK_TEMPLATE;
  const { domParser: parser, xmlParser } = env;
  const cpu = cpus();
  const report: PerfReport = {
    harness: 'enterarch-perf/1',
    generatedAt: new Date().toISOString(),
    ...(opts.note ? { note: opts.note } : {}),
    seed: opts.seed,
    runs: opts.runs,
    machine: { cpu: cpu[0]?.model ?? 'unknown', cores: cpu.length, memoryGb: Math.round(totalmem() / 2 ** 30), platform: platform(), arch: arch(), osRelease: release() },
    node: process.version,
    v8: process.versions.v8,
    template: hasTemplate ? 'viewer-template' : 'fallback',
    xmlParser,
    profiles: [],
  };
  console.log(`EnterArch perf · node ${process.version} · ${report.machine.cpu} (${report.machine.cores} cores) · median of ${opts.runs} runs${gc ? '' : ' · run with --expose-gc for steadier numbers'}`);

  for (const id of opts.profiles) {
    const project = generateFixture(id, { seed: opts.seed });
    const text = JSON.stringify(project);
    const view = largestView(project);
    const xml = exportArchimate3(project, { now: FIXED_NOW }).xml ?? '';
    const stats = { ...fixtureStats(project), jsonBytes: Buffer.byteLength(text), exchangeXmlBytes: Buffer.byteLength(xml) };
    console.log(`\n${id}: ${stats.elements} elements, ${stats.relationships} relationships, ${stats.views} views; largest view ${stats.largestView?.nodes} nodes / ${stats.largestView?.connections} connections; JSON ${kb(stats.jsonBytes)}`);
    const ops: OpResult[] = [];
    for (const op of opsFor(project, JSON.parse(text), view, template, xml, parser, id)) {
      const r = await measure(op, opts.runs);
      ops.push(r);
      console.log(`  ${op.name.padEnd(40)} ${fmt(r.medianMs).padStart(10)} ms  (min ${fmt(r.minMs)})`);
    }
    report.profiles.push({ profile: id, stats, ops });
  }

  const baseline = opts.baseline && existsSync(opts.baseline) ? (JSON.parse(readFileSync(opts.baseline, 'utf8')) as PerfReport) : undefined;
  console.log(`\n${table(report)}`);
  if (opts.saveBaseline) {
    writeFileSync(BASELINE_PATH, `${JSON.stringify(report, null, 2)}\n`);
    console.log('Wrote conformance/perf-baseline.json');
  } else if (opts.write) {
    writeFileSync(join(ROOT, 'conformance', 'perf-report.json'), `${JSON.stringify(report, null, 2)}\n`);
    writeFileSync(join(ROOT, 'conformance', 'perf-report.md'), markdown(report, baseline));
    console.log('Wrote conformance/perf-report.json and conformance/perf-report.md');
  }
  return report;
}

const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`);
const fmt = (ms: number) => (ms >= 100 ? ms.toFixed(0) : ms >= 10 ? ms.toFixed(1) : ms.toFixed(2));

function opNames(report: PerfReport): string[] {
  const names: string[] = [];
  for (const p of report.profiles) for (const o of p.ops) if (!names.includes(o.op)) names.push(o.op);
  return names;
}

function cell(report: PerfReport | undefined, profile: FixtureProfileId, op: string): number | undefined {
  return report?.profiles.find((p) => p.profile === profile)?.ops.find((o) => o.op === op)?.medianMs;
}

/** Plain-text table, ops by profile (median ms). */
function table(report: PerfReport): string {
  const ids = report.profiles.map((p) => p.profile);
  const head = ['operation (median ms)'.padEnd(40), ...ids.map((id) => id.padStart(10))].join(' ');
  const rows = opNames(report).map((op) => [op.padEnd(40), ...ids.map((id) => (cell(report, id, op) === undefined ? '—' : fmt(cell(report, id, op)!)).padStart(10))].join(' '));
  return [head, '-'.repeat(head.length), ...rows].join('\n');
}

function markdown(report: PerfReport, baseline?: PerfReport): string {
  const ids = report.profiles.map((p) => p.profile);
  const m = report.machine;
  const lines = [
    '# EnterArch performance report',
    '',
    `Generated by \`npm run perf\` (scripts/perf.ts) on ${report.generatedAt.slice(0, 10)}. Median of ${report.runs} runs after one warm-up run, in milliseconds.`,
    '',
    `- Machine: ${m.cpu}, ${m.cores} cores, ${m.memoryGb} GB RAM, ${m.platform} ${m.arch} (${m.osRelease})`,
    `- Node.js ${report.node} (V8 ${report.v8})`,
    `- Fixtures: @enterarch/fixtures profiles, seed ${report.seed}`,
    `- XML parser for the exchange import: ${report.xmlParser}`,
    `- Publish template: ${report.template === 'viewer-template' ? 'apps/viewer/dist/viewer-template.html' : 'minimal fallback template (viewer not built)'}`,
    '',
    'Timings are informative and machine-dependent. They are not asserted in `npm test`.',
    '',
    '## Profiles',
    '',
    '| Profile | Elements | Relationships | Junctions | Views | Nodes (all views) | Largest view (nodes / connections) | Native JSON | Exchange XML |',
    '| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |',
    ...report.profiles.map(
      (p) =>
        `| ${p.profile} | ${p.stats.elements} | ${p.stats.relationships} | ${p.stats.junctions} | ${p.stats.views} | ${p.stats.nodes} | ${p.stats.largestView?.nodes ?? 0} / ${p.stats.largestView?.connections ?? 0} | ${kb(p.stats.jsonBytes)} | ${kb(p.stats.exchangeXmlBytes)} |`,
    ),
    '',
    '## Median time (ms)',
    '',
    `| Operation | ${ids.join(' | ')} |`,
    `| --- | ${ids.map(() => '---:').join(' | ')} |`,
    ...opNames(report).map((op) => `| ${op} | ${ids.map((id) => (cell(report, id, op) === undefined ? '—' : fmt(cell(report, id, op)!))).join(' | ')} |`),
    '',
    '“—”: not measured for that profile (candidate bottlenecks is quadratic by design: one reach per element).',
  ];
  if (baseline) {
    lines.push(
      '',
      '## Compared with the baseline',
      '',
      `Baseline: ${baseline.generatedAt.slice(0, 10)}, Node.js ${baseline.node}, ${baseline.machine.cpu}, median of ${baseline.runs} runs (conformance/perf-baseline.json, recorded with \`npm run perf -- --save-baseline\`).${baseline.note ? ` ${baseline.note}` : ''}`,
      '',
      'Cells show baseline → now; speed-ups of at least 1.5× and 1 ms are marked. Smaller differences are within run-to-run variance.',
      '',
      `| Operation | ${ids.join(' | ')} |`,
      `| --- | ${ids.map(() => '---:').join(' | ')} |`,
      ...opNames(report).map(
        (op) =>
          `| ${op} | ${ids
            .map((id) => {
              const now = cell(report, id, op);
              const before = cell(baseline, id, op);
              if (now === undefined) return '—';
              if (before === undefined) return fmt(now);
              const ratio = before / Math.max(now, 0.01);
              return `${fmt(before)} → ${fmt(now)}${ratio >= 1.5 && before - now >= 1 ? ` (${ratio.toFixed(ratio >= 10 ? 0 : 1)}×)` : ''}`;
            })
            .join(' | ')} |`,
      ),
    );
  }
  return `${lines.join('\n')}\n`;
}
