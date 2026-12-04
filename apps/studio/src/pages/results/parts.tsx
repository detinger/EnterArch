import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { Project } from '@enterarch/archimate-core';
import type { RunReplay } from '@enterarch/simulation';
import { ViewDiagram } from '@enterarch/archimate-renderer';
import { formatNumber, useNotationTheme } from '../../lib/util.ts';
import { viewsShowing } from '../common.tsx';

export interface TabDef {
  id: string;
  label: string;
  render: () => ReactNode;
}

/** Result tabs (WAI-ARIA tabs; arrow keys move between tabs). Controlled when `active` is given. */
export function ResultTabs({ tabs, active, onChange }: { tabs: TabDef[]; active?: string; onChange?: (id: string) => void }) {
  const [own, setOwn] = useState(tabs[0]?.id);
  const current = tabs.find((t) => t.id === (active ?? own)) ?? tabs[0];
  const select = (id: string) => (onChange ? onChange(id) : setOwn(id));
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const next = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : -1;
    if (next < 0) return;
    e.preventDefault();
    select(tabs[next].id);
    document.getElementById(`tab-${tabs[next].id}`)?.focus();
  };
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Result views">
        {tabs.map((t, i) => (
          <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={t.id === current?.id} tabIndex={t.id === current?.id ? 0 : -1} aria-controls={`panel-${t.id}`} className="tab" onClick={() => select(t.id)} onKeyDown={(e) => onKey(e, i)}>
            {t.label}
          </button>
        ))}
      </div>
      {current && (
        <div role="tabpanel" id={`panel-${current.id}`} aria-labelledby={`tab-${current.id}`} className="card" style={{ marginTop: 12 }}>
          {current.render()}
        </div>
      )}
    </>
  );
}

export function Conventions({ items }: { items?: string[] }) {
  if (!items?.length) return null;
  return (
    <details className="conventions-box">
      <summary>Conventions this run applied ({items.length})</summary>
      <ul className="conventions">
        {items.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Time scrubber over a view: the shared replay (@enterarch/simulation, also used by the offline
 * viewer) colours concepts for the state at time t. The overlay is simulation output, not
 * ArchiMate notation.
 */
export function ViewReplay({ project, replay }: { project: Project; replay: RunReplay }) {
  const { times, unit, legend, focusIds } = replay;
  const theme = useNotationTheme();
  const [viewId, setViewId] = useState(() => {
    const showing = viewsShowing(project, focusIds);
    return showing.find((v) => v.id === project.workspace.lastViewId)?.id ?? showing[0]?.id ?? project.workspace.lastViewId ?? project.views[0]?.id;
  });
  const view = project.views.find((v) => v.id === viewId) ?? project.views[0];
  const [idx, setIdx] = useState(Math.max(0, times.length - 1));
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
  const overlay = useMemo(() => replay.marksAt(t), [replay, t]);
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
        <input type="range" min={0} max={Math.max(0, times.length - 1)} value={idx} onChange={(e) => setIdx(Number(e.target.value))} aria-label="Replay time" aria-valuetext={`t = ${t} ${unit}`} />
        <span className="num" aria-live="polite">
          t = {formatNumber(t)} {unit} · {replay.statusAt(t)}
        </span>
      </div>
      <div className="legend" style={{ marginBottom: 8 }}>
        {legend.map((l) => (
          <span key={l.label}>
            <span className="legend__swatch" style={{ background: l.color }} />
            {l.label}
          </span>
        ))}
        <span>Overlay is simulation output, not ArchiMate notation.</span>
      </div>
      <div className="diagram-frame">
        <ViewDiagram project={project} view={view} theme={theme} overlay={overlay} dimUnhighlighted naturalSize />
      </div>
    </>
  );
}

/** Side-by-side numeric comparison of keyed rows from two runs. */
export function KeyedCompare({ rows, unit, aLabel = 'This run', bLabel = 'Other run', missing = '—' }: { rows: { key: string; label: string; a?: number | null; b?: number | null }[]; unit?: string; aLabel?: string; bLabel?: string; missing?: string }) {
  return (
    <div className="table-wrap" style={{ maxHeight: 420 }}>
      <table className="table table--compact">
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">
              {aLabel}
              {unit ? ` (${unit})` : ''}
            </th>
            <th className="num">
              {bLabel}
              {unit ? ` (${unit})` : ''}
            </th>
            <th className="num">Difference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const has = (v?: number | null): v is number => typeof v === 'number' && Number.isFinite(v);
            return (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td className="num">{has(r.a) ? formatNumber(r.a) : missing}</td>
                <td className="num">{has(r.b) ? formatNumber(r.b) : missing}</td>
                <td className="num">{has(r.a) && has(r.b) ? formatNumber(r.a - r.b) : has(r.a) ? 'only this run' : has(r.b) ? 'only other run' : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
