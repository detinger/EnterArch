import type { ImpactRunRecord, RunProvenance } from './types.ts';

/**
 * RFC 4180 field quoting (quote when the field holds a comma, quote or line break), and
 * spreadsheet formula-injection neutralisation: text starting with = + - @ tab or CR is
 * prefixed with a single quote unless it is a plain number.
 */
export function csvField(value: string | number | null | undefined): string {
  let text = value === undefined || value === null ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text) && !Number.isFinite(Number(text))) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Header comment values stay on one line. */
const oneLine = (value: string | number) => String(value).replace(/[\r\n]+/g, ' ');

/** `# key: value` provenance lines shared by every mode's CSV (PLAN.md 2.7: keep units, seeds and warnings with exported data). */
export function provenanceLines(run: RunProvenance | ImpactRunRecord, extra: [string, string | number][] = []): string[] {
  const meta: [string, string | number][] = [
    ['run', run.id],
    ['scenario', run.scenarioName],
    ['mode', run.mode],
    ['project', `${run.projectName} (${run.projectId})`],
    ['model revision', run.modelRevision],
    ['model hash', run.modelHash],
    ['edition', run.edition],
    ['rules revision', run.rulesRevision],
    ['engine', run.engineVersion],
    ...extra,
    ['seed', run.seed],
    ['clock', run.clock],
    // Monte Carlo risk keeps its loss unit in timeUnit; its CSV states it as "loss unit" instead.
    ...(run.mode === 'monte-carlo-risk' ? [] : ([['time unit', run.timeUnit]] as [string, string][])),
    ['started', run.startedAt],
    ['finished', run.finishedAt],
    ['status', run.status],
    ['termination', run.termination ?? 'none'],
  ];
  if (run.failure) meta.push(['failure', run.failure]);
  for (const m of run.metrics) meta.push([`metric ${m.key}`, `${m.value} ${m.unit}`]);
  for (const w of run.warnings) meta.push(['warning', w]);
  for (const c of run.conventions ?? []) meta.push(['convention', c]);
  return meta.map(([k, v]) => `# ${k}: ${oneLine(v)}`);
}

/**
 * Affected-elements table as CSV, preceded by `# key: value` provenance lines (model hash,
 * engine, policy, seed, units, termination, metrics and warnings).
 */
export function impactRunToCsv(run: ImpactRunRecord): string {
  const header = [
    'element_id',
    'element_name',
    'element_type',
    `first_time_${run.timeUnit}`,
    'depth',
    'from_element_id',
    'relationship_id',
    'via_relationship_ids',
    'seed',
  ];
  const rows = run.affected.map((r) =>
    [r.elementId, r.elementName, r.elementType, r.firstTime, r.depth, r.fromElementId, r.relationshipId, r.via?.join(' '), r.seed]
      .map(csvField)
      .join(','),
  );
  return [...provenanceLines(run, [['policy', run.policyId]]), header.map(csvField).join(','), ...rows].join('\n') + '\n';
}
