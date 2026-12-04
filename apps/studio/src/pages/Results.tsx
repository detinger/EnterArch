import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CircleAlert, Download, Trash2, TriangleAlert } from 'lucide-react';
import { snapshotHash, type Project } from '@enterarch/archimate-core';
import { MODE_LABELS, runToCsv, type RunRecord } from '@enterarch/simulation';
import { useStudio } from '../state/store.ts';
import { downloadText, formatNumber, slug } from '../lib/util.ts';
import { NeedsProject, PageHeader } from './common.tsx';
import { runHeadline } from './results/summary.ts';
import { Conventions } from './results/parts.tsx';
import { Compare } from './results/Compare.tsx';
import { ImpactResult } from './results/ImpactResult.tsx';
import { BehaviourResult } from './results/BehaviourResult.tsx';
import { MigrationResult } from './results/MigrationResult.tsx';
import { RiskResult } from './results/RiskResult.tsx';
import { CapacityResult } from './results/CapacityResult.tsx';

export function ResultsPage() {
  return <NeedsProject>{(p) => <Results project={p} />}</NeedsProject>;
}

function useModelHash(project: Project): string | null {
  const [hash, setHash] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void snapshotHash(project).then((h) => live && setHash(h));
    return () => {
      live = false;
    };
  }, [project.elements, project.relationships, project.views, project.edition]); // eslint-disable-line react-hooks/exhaustive-deps
  return hash;
}

function Results({ project }: { project: Project }) {
  const { runId } = useParams();
  const navigate = useNavigate();
  const allRuns = useStudio((s) => s.runs);
  const deleteRun = useStudio((s) => s.deleteRun);
  const toast = useStudio((s) => s.toast);
  const runs = useMemo(
    () => (allRuns as unknown as RunRecord[]).filter((r) => r.projectId === project.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    [allRuns, project.id],
  );
  const hash = useModelHash(project);
  const run = runs.find((r) => r.id === runId) ?? (runId ? undefined : runs[0]);

  if (runs.length === 0) {
    return (
      <div className="page">
        <PageHeader title="Results" />
        <div className="empty">
          <h3>No runs yet</h3>
          <p>Configure a scenario and run it. Each run is stored with its snapshot hash, parameters and engine version.</p>
          <Link className="btn btn--primary" to="/simulation">
            Go to Simulation
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page page--wide">
      <PageHeader
        title="Results"
        description="Run records are immutable. They describe the snapshot they ran on, not the current model."
        actions={
          <Link className="btn" to="/simulation">
            New run
          </Link>
        }
      />
      <section className="card" style={{ marginBottom: 16 }}>
        <h3>Runs</h3>
        <div className="table-wrap">
          <table className="table table--compact">
            <thead>
              <tr>
                <th>Scenario</th>
                <th>Mode</th>
                <th>Started</th>
                <th>Status</th>
                <th>Model</th>
                <th>Key figure</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const stale = hash !== null && r.modelHash !== hash;
                return (
                  <tr key={r.id} aria-current={r.id === run?.id ? 'true' : undefined} style={r.id === run?.id ? { background: 'var(--primary-soft)' } : undefined}>
                    <td>
                      <Link to={`/results/${r.id}`}>{r.scenarioName}</Link>
                    </td>
                    <td>{MODE_LABELS[r.mode] ?? r.mode}</td>
                    <td className="num">{new Date(r.startedAt).toLocaleString()}</td>
                    <td>
                      <StatusBadge run={r} />
                    </td>
                    <td>
                      rev {r.modelRevision}{' '}
                      {stale ? (
                        <span className="badge badge--warning" title="The model has changed since this run.">
                          Model changed
                        </span>
                      ) : (
                        hash && <span className="badge badge--success">Current</span>
                      )}
                    </td>
                    <td>{safeHeadline(r)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn--icon btn--ghost btn--sm"
                        aria-label={`Delete run ${r.scenarioName} ${r.startedAt}`}
                        onClick={() => {
                          void deleteRun(r.id);
                          toast('Run deleted.');
                          if (r.id === run?.id) navigate('/results');
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {run ? <RunDetail project={project} run={run} runs={runs} hash={hash} /> : <div className="callout callout--warning">Run “{runId}” was not found for this project.</div>}
    </div>
  );
}

/** Older or partial records may lack fields a headline needs; never let the list crash on them. */
function safeHeadline(r: RunRecord): string {
  try {
    return runHeadline(r);
  } catch {
    return '—';
  }
}

function StatusBadge({ run }: { run: RunRecord }) {
  const cls = run.status === 'completed' ? 'badge--success' : run.status === 'failed' ? 'badge--error' : run.status === 'cancelled' ? 'badge--warning' : 'badge--accent';
  return (
    <span className={`badge ${cls}`}>
      {run.status}
      {run.termination && run.termination !== 'queue-empty' ? ` · ${run.termination}` : ''}
    </span>
  );
}

/** Parameters worth showing in the provenance block, per mode. */
function modeProvenance(run: RunRecord): [string, string][] {
  switch (run.mode) {
    case 'impact-propagation':
      return [['Traversal policy', run.policyId]];
    case 'behaviour':
      return [['Splits · joins', `${run.params.defaultSplit} · ${run.params.defaultJoin}`]];
    case 'migration':
      return [['Plateaus', String(run.params.plateaus.length)]];
    case 'monte-carlo-risk':
      return [
        ['Samples', run.samples.toLocaleString()],
        ['Dependence', run.params.dependence.kind === 'propagate' ? `propagate (${run.params.dependence.policyId})` : 'independent'],
      ];
    case 'capacity':
      return [['Stations · arrivals', `${run.params.stations.length} · ${run.params.arrivals.kind}`]];
  }
}

function RunDetail({ project, run, runs, hash }: { project: Project; run: RunRecord; runs: RunRecord[]; hash: string | null }) {
  const stale = hash !== null && run.modelHash !== hash;
  const compare = <Compare project={project} run={run} runs={runs} currentHash={hash} />;
  return (
    <>
      <section className="card" style={{ marginBottom: 16 }} aria-labelledby="run-prov">
        <div className="card__title">
          <h3 id="run-prov">Run provenance</h3>
          <div className="cluster">
            <button type="button" className="btn btn--sm" onClick={() => downloadText(`${slug(run.scenarioName)}-${run.id}.csv`, runToCsv(run), 'text/csv')}>
              <Download size={14} /> CSV
            </button>
            <button type="button" className="btn btn--sm" onClick={() => downloadText(`${slug(run.scenarioName)}-${run.id}.json`, JSON.stringify(run, null, 2), 'application/json')}>
              <Download size={14} /> Run record (JSON)
            </button>
          </div>
        </div>
        <div className="provenance">
          <div>
            <span>Scenario</span>
            {run.scenarioName}
          </div>
          <div>
            <span>Mode</span>
            {MODE_LABELS[run.mode] ?? run.mode}
          </div>
          <div>
            <span>Status</span>
            <StatusBadge run={run} />
          </div>
          <div>
            <span>Project</span>
            {run.projectName}
          </div>
          <div>
            <span>Model revision</span>
            <span className="num">{run.modelRevision}</span>
          </div>
          <div>
            <span>Snapshot hash</span>
            <code title={run.modelHash}>{run.modelHash.slice(0, 16)}…</code>
          </div>
          <div>
            <span>Edition / rules</span>
            <code>
              {run.edition} · {run.rulesRevision}
            </code>
          </div>
          <div>
            <span>Engine</span>
            <code>{run.engineVersion}</code>
          </div>
          {modeProvenance(run).map(([k, v]) => (
            <div key={k}>
              <span>{k}</span>
              <code>{v}</code>
            </div>
          ))}
          <div>
            <span>Random seed · clock</span>
            <span className="num">
              {run.seed} · {run.clock}
            </span>
          </div>
          <div>
            <span>Started → finished</span>
            <span className="num">
              {new Date(run.startedAt).toLocaleString()} → {run.finishedAt ? new Date(run.finishedAt).toLocaleTimeString() : '—'}
            </span>
          </div>
        </div>
        {stale && (
          <div className="callout callout--warning" style={{ marginTop: 12 }}>
            <TriangleAlert aria-hidden="true" />
            <div>
              The model has changed since this run (it ran on revision {run.modelRevision}). The figures below describe that snapshot. Names are shown as recorded at run time; replay draws on the current view, so moved or deleted elements may not line up. Compare runs shows the model differences.
            </div>
          </div>
        )}
        {run.failure && (
          <div className="callout callout--error" style={{ marginTop: 12 }}>
            <CircleAlert aria-hidden="true" />
            <div>Run failed: {run.failure}</div>
          </div>
        )}
        {run.warnings.length > 0 && (
          <div className="callout callout--warning" style={{ marginTop: 12 }}>
            <TriangleAlert aria-hidden="true" />
            <div>
              <strong>Warnings</strong>
              <ul className="compact-list">{run.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          </div>
        )}
        <Conventions items={run.conventions} />
      </section>

      <div className="kpi-grid" style={{ marginBottom: 16 }}>
        {run.metrics.map((m) => (
          <div className="kpi" key={m.key}>
            <div className="kpi__label">{m.label}</div>
            <div className="kpi__value">{formatNumber(m.value)}</div>
            <div className="kpi__detail">{m.unit}</div>
          </div>
        ))}
      </div>

      {run.mode === 'impact-propagation' && <ImpactResult key={run.id} project={project} run={run} stale={stale} compare={compare} />}
      {run.mode === 'behaviour' && <BehaviourResult key={run.id} project={project} run={run} compare={compare} />}
      {run.mode === 'migration' && <MigrationResult key={run.id} project={project} run={run} compare={compare} />}
      {run.mode === 'monte-carlo-risk' && <RiskResult key={run.id} project={project} run={run} compare={compare} />}
      {run.mode === 'capacity' && <CapacityResult key={run.id} project={project} run={run} compare={compare} />}
    </>
  );
}
