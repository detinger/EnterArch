import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Crosshair, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { typeLabel, type EditionId, type Project } from '@enterarch/archimate-core';
import { ViewDiagram } from '@enterarch/archimate-renderer';
import { replayOf, type AffectedRow, type ImpactRunRecord, type TraceEvent } from '@enterarch/simulation';
import { formatNumber, slug, useNotationTheme } from '../../lib/util.ts';
import { useRevealInModeler, viewsShowing } from '../common.tsx';
import { DataTable } from '../../components/DataTable.tsx';
import { ResultTabs } from './parts.tsx';

/** Impact-propagation result views: affected elements with first-arrival paths, replay, timeline and trace. */
export function ImpactResult({ project, run, stale, compare }: { project: Project; run: ImpactRunRecord; stale: boolean; compare: ReactNode }) {
  const [tab, setTab] = useState('affected');
  const [focusId, setFocusId] = useState<string | null>(null);
  const reveal = useRevealInModeler();
  const focused = focusId ? run.affected.find((a) => a.elementId === focusId) : undefined;
  const focusPath = useMemo(() => (focusId ? propagationPath(run, focusId) : []), [run, focusId]);
  const nm = (id?: string) => (id ? (run.affected.find((a) => a.elementId === id)?.elementName ?? project.elements[id]?.name ?? id) : '');
  const relLabel = (id?: string) => {
    const r = id ? project.relationships[id] : undefined;
    return r ? typeLabel(project.edition, r.type) : (id ?? '');
  };
  const unit = run.timeUnit;
  return (
    <ResultTabs
      active={tab}
      onChange={setTab}
      tabs={[
        {
          id: 'affected',
          label: 'Affected elements',
          render: () => (
            <div className="results-drill">
              <DataTable<AffectedRow>
                caption="Affected elements"
                rows={run.affected}
                rowKey={(a) => a.elementId}
                activeKey={focusId}
                onRowActivate={(a) => setFocusId(focusId === a.elementId ? null : a.elementId)}
                maxHeight={520}
                exportName={`${slug(run.scenarioName)}-affected`}
                exportPreamble={[['run', run.id], ['model hash', run.modelHash], ['seed', run.seed], ['time unit', unit], ['policy', run.policyId], []]}
                columns={[
                  { id: 'name', header: 'Element', value: (a) => a.elementName || a.elementId },
                  { id: 'type', header: 'Type', value: (a) => typeLabel(run.edition as EditionId, a.elementType) },
                  { id: 'time', header: `First impact (${unit})`, value: (a) => a.firstTime, render: (a) => formatNumber(a.firstTime), numeric: true },
                  { id: 'depth', header: 'Depth', value: (a) => a.depth, numeric: true },
                  { id: 'from', header: 'Reached from', value: (a) => (a.fromElementId ? nm(a.fromElementId) : 'seed'), render: (a) => (a.fromElementId ? nm(a.fromElementId) : <span className="badge badge--accent">seed</span>) },
                  { id: 'via', header: 'Via', value: (a) => (a.via?.length ? a.via.map(relLabel).join(' → ') : relLabel(a.relationshipId)) },
                  { id: 'seed', header: 'Seed', value: (a) => nm(a.seed) },
                ]}
              />
              {focused && (
                <PathPanel
                  run={run}
                  path={focusPath}
                  relLabel={relLabel}
                  onReplay={() => setTab('replay')}
                  onReveal={() => reveal([focused.elementId, ...focusPath.flatMap((a) => a.via ?? (a.relationshipId ? [a.relationshipId] : []))].filter((id) => project.elements[id] || project.relationships[id]))}
                  stale={stale}
                />
              )}
            </div>
          ),
        },
        { id: 'replay', label: 'Replay on view', render: () => <Replay project={project} run={run} highlight={focused ? focusPath : null} onClearHighlight={() => setFocusId(null)} /> },
        { id: 'timeline', label: 'Timeline', render: () => <Timeline run={run} /> },
        {
          id: 'trace',
          label: 'Event trace',
          render: () => (
            <DataTable<TraceEvent>
              caption="Event trace"
              rows={run.trace}
              rowKey={(e) => String(e.seq)}
              maxHeight={520}
              limit={1000}
              exportName={`${slug(run.scenarioName)}-trace`}
              exportPreamble={[['run', run.id], ['model hash', run.modelHash], ['seed', run.seed], ['time unit', unit], []]}
              columns={[
                { id: 'seq', header: '#', value: (e) => e.seq, numeric: true },
                { id: 'time', header: `Time (${unit})`, value: (e) => e.time, render: (e) => formatNumber(e.time), numeric: true },
                { id: 'kind', header: 'Event', value: (e) => e.kind, render: (e) => <span className={`badge${e.kind === 'disrupted' ? ' badge--accent' : e.kind === 'blocked' ? ' badge--success' : ''}`}>{e.kind}</span> },
                { id: 'el', header: 'Element', value: (e) => nm(e.elementId) },
                { id: 'from', header: 'From', value: (e) => nm(e.fromElementId) },
                { id: 'rel', header: 'Relationship', value: (e) => (e.via?.length ? e.via.map(relLabel).join(' → ') : relLabel(e.relationshipId)) },
                { id: 'depth', header: 'Depth', value: (e) => e.depth, numeric: true },
              ]}
            />
          ),
        },
        { id: 'compare', label: 'Compare runs', render: () => compare },
      ]}
    />
  );
}

function Replay({ project, run, highlight, onClearHighlight }: { project: Project; run: ImpactRunRecord; highlight: AffectedRow[] | null; onClearHighlight: () => void }) {
  const theme = useNotationTheme();
  const pathIds = useMemo(() => (highlight ? new Set(highlight.flatMap((a) => [a.elementId, ...(a.via ?? (a.relationshipId ? [a.relationshipId] : []))])) : null), [highlight]);
  const [viewId, setViewId] = useState(() => {
    const target = highlight?.at(-1)?.elementId;
    const showing = target ? viewsShowing(project, [target]) : [];
    return showing.find((v) => v.id === project.workspace.lastViewId)?.id ?? showing[0]?.id ?? project.workspace.lastViewId ?? project.views[0]?.id;
  });
  const view = project.views.find((v) => v.id === viewId) ?? project.views[0];
  const replay = useMemo(() => replayOf(run)!, [run]);
  const times = replay.times;
  const [idx, setIdx] = useState(times.length - 1);
  const [playing, setPlaying] = useState(false);
  const t = times[Math.max(0, Math.min(idx, times.length - 1))] ?? 0;

  useEffect(() => {
    if (!playing) return;
    if (idx >= times.length - 1) {
      setPlaying(false);
      return;
    }
    const h = setTimeout(() => setIdx((i) => i + 1), 600);
    return () => clearTimeout(h);
  }, [playing, idx, times.length]);

  const overlay = useMemo(() => {
    const m = replay.marksAt(t);
    if (pathIds) for (const id of [...m.keys()]) if (!pathIds.has(id)) m.delete(id);
    return m;
  }, [replay, t, pathIds]);
  const disrupted = run.affected.filter((a) => a.firstTime <= t).length;

  if (!view) return <p>This project has no views to replay on.</p>;
  return (
    <>
      <div className="replay-controls">
        <label className="field__label" htmlFor="replay-view">
          View
        </label>
        <select id="replay-view" className="select select--sm" value={view.id} onChange={(e) => setViewId(e.target.value)}>
          {project.views.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn--icon btn--sm" aria-label="Previous event time" onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx <= 0}>
          <SkipBack size={14} />
        </button>
        <button
          type="button"
          className="btn btn--icon btn--sm"
          aria-label={playing ? 'Pause replay' : 'Play replay'}
          onClick={() => {
            if (!playing && idx >= times.length - 1) setIdx(0);
            setPlaying(!playing);
          }}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <button type="button" className="btn btn--icon btn--sm" aria-label="Next event time" onClick={() => setIdx((i) => Math.min(times.length - 1, i + 1))} disabled={idx >= times.length - 1}>
          <SkipForward size={14} />
        </button>
        <input type="range" min={0} max={Math.max(0, times.length - 1)} value={idx} onChange={(e) => setIdx(Number(e.target.value))} aria-label="Replay time" aria-valuetext={`t = ${t} ${run.timeUnit}`} />
        <span className="num" aria-live="polite">
          t = {formatNumber(t)} {run.timeUnit} · {disrupted} / {run.affected.length} disrupted
        </span>
      </div>
      {highlight && (
        <div className="callout" style={{ marginBottom: 8 }}>
          <Crosshair aria-hidden="true" />
          <div className="cluster" style={{ flex: 1, justifyContent: 'space-between' }}>
            <span>
              Showing only the propagation path to <strong>{highlight.at(-1)?.elementName}</strong> ({highlight.length} elements).
            </span>
            <button type="button" className="btn btn--sm btn--ghost" onClick={onClearHighlight}>
              <X size={14} /> Show all
            </button>
          </div>
        </div>
      )}
      <div className="legend" style={{ marginBottom: 8 }}>
        <span>
          <span className="legend__swatch" style={{ background: 'var(--error)' }} />
          Seed
        </span>
        <span>
          <span className="legend__swatch" style={{ background: 'var(--accent)' }} />
          Disrupted by time t
        </span>
        <span>
          <span className="legend__swatch" style={{ background: 'var(--success)' }} />
          Resilient (blocked)
        </span>
        <span>Overlay is simulation output, not ArchiMate notation.</span>
      </div>
      <div className="diagram-frame">
        <ViewDiagram project={project} view={view} theme={theme} overlay={overlay} dimUnhighlighted naturalSize />
      </div>
    </>
  );
}

/** Chain seed → … → element, following each row's first arrival (fromElementId). */
export function propagationPath(run: ImpactRunRecord, elementId: string): AffectedRow[] {
  const byId = new Map(run.affected.map((a) => [a.elementId, a]));
  const out: AffectedRow[] = [];
  const seen = new Set<string>();
  let cur = byId.get(elementId);
  while (cur && !seen.has(cur.elementId)) {
    out.unshift(cur);
    seen.add(cur.elementId);
    cur = cur.fromElementId ? byId.get(cur.fromElementId) : undefined;
  }
  return out;
}

function PathPanel({ run, path, relLabel, onReplay, onReveal, stale }: { run: ImpactRunRecord; path: AffectedRow[]; relLabel: (id?: string) => string; onReplay: () => void; onReveal: () => void; stale: boolean }) {
  const target = path.at(-1);
  if (!target) return null;
  return (
    <section className="card card--inset" aria-labelledby="path-title">
      <div className="card__title">
        <h4 id="path-title">How the impact reached {target.elementName || target.elementId}</h4>
        <div className="cluster">
          <button type="button" className="btn btn--sm" onClick={onReplay}>
            Show path in replay
          </button>
          <button type="button" className="btn btn--sm" onClick={onReveal} title={stale ? 'The model has changed since this run; the Modeler shows the current model.' : undefined}>
            Show in Modeler
          </button>
        </div>
      </div>
      <ol className="path-steps">
        {path.map((a) => (
          <li key={a.elementId}>
            <span className="num">
              {formatNumber(a.firstTime)} {run.timeUnit}
            </span>
            <span>
              {a.depth === 0 ? <span className="badge badge--accent">seed</span> : null} {a.elementName || a.elementId}
            </span>
            {a.depth > 0 && <span className="path-steps__via">via {a.via?.length ? a.via.map(relLabel).join(' → ') : relLabel(a.relationshipId)} from the element above</span>}
          </li>
        ))}
      </ol>
      <p className="hint">First-arrival path recorded by the engine: each element is disrupted once, by its earliest arriving impact.</p>
    </section>
  );
}

function Timeline({ run }: { run: ImpactRunRecord }) {
  const max = Math.max(1, ...run.affected.map((a) => a.firstTime));
  return (
    <>
      <p className="hint">First impact time for each affected element, ordered by arrival. Scale 0 – {formatNumber(max)} {run.timeUnit}.</p>
      <div className="timeline" role="list">
        {run.affected.map((a) => (
          <div key={a.elementId} role="listitem" style={{ display: 'contents' }}>
            <span className="row__label" title={a.elementName}>
              {a.elementName || a.elementId}
            </span>
            <span className="timeline__track">
              <span className={`timeline__mark${a.depth === 0 ? ' timeline__mark--seed' : ''}`} style={{ left: `calc(${(a.firstTime / max) * 100}% - 2px)` }} />
            </span>
            <span className="num">
              {formatNumber(a.firstTime)} {run.timeUnit}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}
