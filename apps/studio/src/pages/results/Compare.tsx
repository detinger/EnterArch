import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { diffProjects, snapshotHash, type Project, type ProjectDiff } from '@enterarch/archimate-core';
import { MODE_LABELS, type RunRecord } from '@enterarch/simulation';
import { useStudio } from '../../state/store.ts';
import { RevisionDiff } from '../../components/RevisionDiff.tsx';
import { KeyedCompare } from './parts.tsx';

/** Flatten parameters to path → JSON value, so two parameter sets compare key by key. */
export function flattenParams(value: unknown, prefix = '', out = new Map<string, string>()): Map<string, string> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const k of Object.keys(value).sort()) flattenParams((value as Record<string, unknown>)[k], prefix ? `${prefix}.${k}` : k, out);
  } else if (Array.isArray(value) && value.every((v) => v && typeof v === 'object' && 'elementId' in v)) {
    for (const v of value as { elementId: string }[]) flattenParams(v, `${prefix}[${v.elementId}]`, out);
  } else out.set(prefix, JSON.stringify(value));
  return out;
}

function paramDiff(a: RunRecord, b: RunRecord) {
  const fa = flattenParams(a.params);
  const fb = flattenParams(b.params);
  const keys = [...new Set([...fa.keys(), ...fb.keys()])].sort();
  return keys.filter((k) => fa.get(k) !== fb.get(k)).map((k) => ({ key: k, a: fa.get(k), b: fb.get(k) }));
}

/** Rows to compare beyond the shared metrics, per mode. */
function modeRows(a: RunRecord, b: RunRecord): { title: string; unit?: string; rows: { key: string; label: string; a?: number | null; b?: number | null }[] } | null {
  const join = <T,>(xs: T[], ys: T[], key: (t: T) => string, label: (t: T) => string, val: (t: T) => number | null) => {
    const ma = new Map(xs.map((x) => [key(x), x]));
    const mb = new Map(ys.map((y) => [key(y), y]));
    return [...new Set([...ma.keys(), ...mb.keys()])].map((k) => {
      const x = ma.get(k);
      const y = mb.get(k);
      return { key: k, label: label((x ?? y)!), a: x ? val(x) : undefined, b: y ? val(y) : undefined };
    });
  };
  if (a.mode === 'impact-propagation' && b.mode === 'impact-propagation')
    return { title: 'First impact time per element', unit: a.timeUnit, rows: join(a.affected, b.affected, (r) => r.elementId, (r) => r.elementName || r.elementId, (r) => r.firstTime).sort((x, y) => (x.a ?? x.b ?? 0) - (y.a ?? y.b ?? 0)) };
  if (a.mode === 'behaviour' && b.mode === 'behaviour') return { title: 'Activations per element', rows: join(a.activations, b.activations, (r) => r.elementId, (r) => r.elementName || r.elementId, (r) => r.count) };
  if (a.mode === 'migration' && b.mode === 'migration') return { title: 'Plateau reached at', unit: a.timeUnit, rows: join(a.timeline, b.timeline, (r) => r.plateauId, (r) => r.name || r.plateauId, (r) => r.reachedAt) };
  if (a.mode === 'monte-carlo-risk' && b.mode === 'monte-carlo-risk') return { title: 'Loss quantiles', unit: a.params.unit, rows: join(a.quantiles, b.quantiles, (q) => String(q.p), (q) => `P${+(q.p * 100).toFixed(1)}`, (q) => q.value) };
  if (a.mode === 'capacity' && b.mode === 'capacity') return { title: 'Mean wait per station', unit: a.timeUnit, rows: join(a.stations, b.stations, (s) => s.elementId, (s) => s.elementName || s.elementId, (s) => s.meanWait) };
  return null;
}

type ModelDiffState = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; diff: ProjectDiff; notes: string[]; from: number; to: number } | { state: 'unavailable'; message: string };

/** Load the snapshot a run used: the current model when the hash matches, else the stored revision (checked against the run's hash). */
async function snapshotFor(run: RunRecord, current: Project, currentHash: string | null, load: (rev: number) => Promise<Project | undefined>): Promise<{ project?: Project; note?: string }> {
  if (currentHash === run.modelHash) return { project: current };
  const p = await load(run.modelRevision);
  if (!p) return { note: `Revision ${run.modelRevision} is no longer stored (older revisions are pruned unless saved as checkpoints).` };
  const h = await snapshotHash(p);
  return h === run.modelHash ? { project: p } : { project: p, note: `Stored revision ${run.modelRevision} differs from the exact snapshot the run used (it included unsaved edits), so the model differences below are approximate.` };
}

export function Compare({ project, run, runs, currentHash }: { project: Project; run: RunRecord; runs: RunRecord[]; currentHash: string | null }) {
  const repo = useStudio((s) => s.repo);
  const others = runs.filter((r) => r.id !== run.id && r.mode === run.mode);
  const [otherId, setOtherId] = useState(others[0]?.id ?? '');
  const other = others.find((r) => r.id === otherId);
  const [model, setModel] = useState<ModelDiffState>({ state: 'idle' });
  useEffect(() => setModel({ state: 'idle' }), [otherId, run.id]);

  if (!other) return <p>Run another {MODE_LABELS[run.mode].toLowerCase()} scenario to compare. Comparisons are made between stored run records of the same mode only.</p>;
  const sameModel = run.modelHash === other.modelHash;
  const params = paramDiff(run, other);
  const metricKeys = [...new Set([...run.metrics.map((m) => m.key), ...other.metrics.map((m) => m.key)])];
  const extra = modeRows(run, other);

  const loadModelDiff = async () => {
    if (!repo) return setModel({ state: 'unavailable', message: 'Project storage is not available.' });
    setModel({ state: 'loading' });
    const [older, newer] = run.modelRevision <= other.modelRevision ? [run, other] : [other, run];
    const load = (rev: number) => repo.loadRevision(project.id, rev);
    const [a, b] = await Promise.all([snapshotFor(older, project, currentHash, load), snapshotFor(newer, project, currentHash, load)]);
    const notes = [a.note, b.note].filter((n): n is string => !!n);
    if (!a.project || !b.project) return setModel({ state: 'unavailable', message: notes.join(' ') });
    setModel({ state: 'ready', diff: diffProjects(a.project, b.project), notes, from: older.modelRevision, to: newer.modelRevision });
  };

  return (
    <div className="stack">
      <div className="field" style={{ maxWidth: 420 }}>
        <label htmlFor="cmp-run">Compare with</label>
        <select id="cmp-run" className="select" value={otherId} onChange={(e) => setOtherId(e.target.value)}>
          {others.map((r) => (
            <option key={r.id} value={r.id}>
              {r.scenarioName} · {new Date(r.startedAt).toLocaleString()} · rev {r.modelRevision}
            </option>
          ))}
        </select>
      </div>

      <section>
        <h4>Model</h4>
        {sameModel ? (
          <p>Both runs used the same model snapshot, so differences come from parameters, seeds or engine versions only.</p>
        ) : (
          <>
            <div className="callout callout--warning">
              <TriangleAlert aria-hidden="true" />
              <div>
                The two runs used different model snapshots (revisions {run.modelRevision} and {other.modelRevision}). Differences may come from model changes as well as from parameters.{' '}
                {model.state === 'idle' && (
                  <button type="button" className="btn btn--sm" onClick={() => void loadModelDiff()}>
                    Show model differences
                  </button>
                )}
              </div>
            </div>
            {model.state === 'loading' && <p className="hint">Loading revisions…</p>}
            {model.state === 'unavailable' && <p className="hint">{model.message}</p>}
            {model.state === 'ready' && (
              <>
                {model.notes.map((n) => (
                  <p key={n} className="hint">
                    {n}
                  </p>
                ))}
                <RevisionDiff diff={model.diff} edition={project.edition} fromLabel={`Revision ${model.from}`} toLabel={`revision ${model.to}`} />
              </>
            )}
          </>
        )}
        {run.engineVersion !== other.engineVersion && (
          <p className="hint">
            Engine versions differ: {run.engineVersion} and {other.engineVersion}.
          </p>
        )}
      </section>

      <section>
        <h4>Parameters</h4>
        {params.length === 0 ? (
          <p>Identical parameters.</p>
        ) : (
          <div className="table-wrap" style={{ maxHeight: 260 }}>
            <table className="table table--compact">
              <thead>
                <tr>
                  <th>Parameter</th>
                  <th>This run</th>
                  <th>Other run</th>
                </tr>
              </thead>
              <tbody>
                {params.slice(0, 200).map((p) => (
                  <tr key={p.key}>
                    <td className="mono">{p.key}</td>
                    <td className="mono">{p.a ?? '—'}</td>
                    <td className="mono">{p.b ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h4>Metrics</h4>
        <KeyedCompare
          rows={metricKeys.map((k) => {
            const a = run.metrics.find((m) => m.key === k);
            const b = other.metrics.find((m) => m.key === k);
            return { key: k, label: `${(a ?? b)!.label}${(a ?? b)!.unit ? ` (${(a ?? b)!.unit})` : ''}`, a: a?.value, b: b?.value };
          })}
        />
      </section>

      {extra && (
        <section>
          <h4>{extra.title}</h4>
          <KeyedCompare rows={extra.rows} unit={extra.unit} missing="not present" />
        </section>
      )}
    </div>
  );
}
