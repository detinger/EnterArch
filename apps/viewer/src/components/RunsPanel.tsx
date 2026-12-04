import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, SkipBack, SkipForward, TriangleAlert } from 'lucide-react';
import type { Project } from '@enterarch/archimate-core';
import type { NotationTheme } from '@enterarch/archimate-notation';
import type { PublishBundle } from '@enterarch/publisher/read';
import { MODE_LABELS, REPLAY_MODES, replayOf, runLabel } from '@enterarch/simulation/replay';
import type { RunRecord } from '@enterarch/simulation';
import { Canvas, type Filters, type FocusRequest } from './Canvas.tsx';
import type { ModelIndex } from '../model-index.ts';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const num = (v: number) => (Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 3 }));

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

/**
 * Run records the publisher chose to include (PLAN.md 2.9): provenance, metrics and, for
 * impact, behaviour and migration runs, a replay on the views. Every value is rendered as
 * text. The replay is simulation output, not ArchiMate notation.
 */
export function RunsPanel(props: {
  bundle: PublishBundle;
  runs: RunRecord[];
  unreadable: number;
  project: Project;
  index: ModelIndex;
  viewId: string | undefined;
  onViewChange: (viewId: string) => void;
  theme: NotationTheme;
  selectedId: string | null;
  onSelect: (conceptId: string | null) => void;
  filters: Filters;
  onFiltersChange: (filters: Filters) => void;
  focusRequest: FocusRequest | null;
}) {
  const { bundle, runs, project, index } = props;
  const [runId, setRunId] = useState(() => (runs.find((r) => REPLAY_MODES.includes(r.mode)) ?? runs[0])?.id);
  const run = runs.find((r) => r.id === runId) ?? runs[0];
  const replay = useMemo(() => (run ? replayOf(run) : null), [run]);
  const times = replay?.times ?? [];
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const t = times[Math.max(0, Math.min(idx, times.length - 1))] ?? 0;
  const marks = useMemo(() => (replay ? replay.marksAt(t) : undefined), [replay, t]);
  const view = project.views.find((v) => v.id === props.viewId) ?? project.views[0];

  // A new run starts at its end state, on a view that shows where it starts.
  useEffect(() => {
    setPlaying(false);
    setIdx(Math.max(0, (replay?.times.length ?? 1) - 1));
    if (!replay) return;
    const showing = new Set(replay.focusIds.flatMap((id) => index.viewsByConcept.get(id) ?? []));
    if (showing.size && !(props.viewId && showing.has(props.viewId))) {
      const first = project.views.find((v) => showing.has(v.id));
      if (first) props.onViewChange(first.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay]);

  useEffect(() => {
    if (!playing) return;
    if (idx >= times.length - 1) {
      setPlaying(false);
      return;
    }
    const h = setTimeout(() => setIdx((i) => i + 1), 600);
    return () => clearTimeout(h);
  }, [playing, idx, times.length]);

  if (!run) {
    return (
      <div className="empty">
        <h3>No readable runs</h3>
        <p>{plural(props.unreadable, 'run record')} in this file could not be read.</p>
      </div>
    );
  }
  const sameRevision = run.modelHash === bundle.snapshot.hash;

  return (
    <div className="vw-runs">
      <div className="vw-runs__head">
        <div className="vw-runs__pick">
          <label className="vw-label" htmlFor="vw-run">
            Run
          </label>
          <select id="vw-run" className="select select--sm" value={run.id} onChange={(e) => setRunId(e.target.value)}>
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {runLabel(r, formatDateTime)}
              </option>
            ))}
          </select>
        </div>
        <p className="hint vw-runs__note">
          The publisher chose to include {plural(runs.length, 'run record')}. Each holds its scenario’s parameters, event trace and results.
          {props.unreadable > 0 && ` ${plural(props.unreadable, 'other record')} could not be read and ${props.unreadable === 1 ? 'is' : 'are'} not shown.`}
        </p>
      </div>

      <details className="vw-runs__details" open={!replay}>
        <summary>Run details and results</summary>
        <div className="vw-runs__grid">
          <dl className="vw-fields" data-testid="run-provenance">
            <dt>Scenario</dt>
            <dd>{run.scenarioName || 'Unnamed scenario'}</dd>
            <dt>Type</dt>
            <dd>{MODE_LABELS[run.mode]}</dd>
            <dt>Recorded</dt>
            <dd>
              <time dateTime={run.startedAt}>{formatDateTime(run.startedAt)}</time>
            </dd>
            <dt>Model revision</dt>
            <dd className="num">
              {run.modelRevision}
              {sameRevision ? ' (the published revision)' : ''}
            </dd>
            <dt>Status</dt>
            <dd>
              {run.status}
              {run.termination ? ` (${run.termination})` : ''}
            </dd>
            <dt>Seed</dt>
            <dd className="num">{run.seed}</dd>
            <dt>Engine</dt>
            <dd className="vw-break">{run.engineVersion}</dd>
          </dl>
          {run.metrics.length > 0 && (
            <table className="table table--compact vw-runs__metrics">
              <caption className="visually-hidden">Run results</caption>
              <thead>
                <tr>
                  <th scope="col">Result</th>
                  <th scope="col" className="num">
                    Value
                  </th>
                </tr>
              </thead>
              <tbody>
                {run.metrics.map((m) => (
                  <tr key={m.key}>
                    <td>{m.label}</td>
                    <td className="num">
                      {num(m.value)} {m.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {run.warnings.length > 0 && (
          <>
            <h4 className="vw-subtitle">Warnings</h4>
            <ul className="vw-plain-list">
              {run.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </>
        )}
        {(run.conventions ?? []).length > 0 && (
          <>
            <h4 className="vw-subtitle">Assumptions</h4>
            <ul className="vw-plain-list">
              {run.conventions!.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </>
        )}
      </details>

      {!sameRevision && (
        <div className="callout callout--warning vw-runs__stale">
          <TriangleAlert aria-hidden="true" />
          <div>
            This run was recorded on model revision {run.modelRevision}. The file shows revision {bundle.snapshot.revision}, so concepts added or removed since then may be missing from the replay.
          </div>
        </div>
      )}

      {replay && view ? (
        <>
          <div className="vw-replay" role="group" aria-label="Replay">
            <label className="vw-label" htmlFor="vw-replay-view">
              View
            </label>
            <select id="vw-replay-view" className="select select--sm" value={view.id} onChange={(e) => props.onViewChange(e.target.value)}>
              {project.views.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name || 'Untitled view'}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn--icon btn--sm" aria-label="Previous event time" onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx <= 0}>
              <SkipBack size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn--icon btn--sm"
              aria-label={playing ? 'Pause replay' : 'Play replay'}
              disabled={times.length < 2}
              onClick={() => {
                if (!playing && idx >= times.length - 1) setIdx(0);
                setPlaying(!playing);
              }}
            >
              {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            </button>
            <button type="button" className="btn btn--icon btn--sm" aria-label="Next event time" onClick={() => setIdx((i) => Math.min(times.length - 1, i + 1))} disabled={idx >= times.length - 1}>
              <SkipForward size={14} aria-hidden="true" />
            </button>
            <input type="range" min={0} max={Math.max(0, times.length - 1)} value={idx} onChange={(e) => setIdx(Number(e.target.value))} aria-label="Replay time" aria-valuetext={`t = ${t} ${replay.unit}`} />
            <output className="num vw-replay__time" aria-live="polite" data-testid="replay-status">
              t = {num(t)} {replay.unit} · {replay.statusAt(t)}
            </output>
          </div>
          <div className="vw-legend" aria-label="Replay legend">
            {replay.legend.map((l) => (
              <span key={l.label}>
                <span className="vw-legend__swatch" style={{ background: l.color }} aria-hidden="true" />
                {l.label}
              </span>
            ))}
            <span>Simulation output, not ArchiMate notation. Unmarked concepts are dimmed.</span>
          </div>
          <Canvas
            project={project}
            view={view}
            theme={props.theme}
            selectedId={props.selectedId}
            onSelect={props.onSelect}
            filters={props.filters}
            onFiltersChange={props.onFiltersChange}
            focusRequest={props.focusRequest}
            overlay={marks}
          />
        </>
      ) : (
        <div className="empty">
          <h3>No replay for this run</h3>
          <p>
            {replay
              ? 'This publication contains no views to replay on.'
              : `${MODE_LABELS[run.mode]} runs are sampled summaries with no time sequence to replay. The results are listed under Run details and results.`}
          </p>
        </div>
      )}
    </div>
  );
}
