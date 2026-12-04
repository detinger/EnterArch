import { ArrowLeft, ArrowRight } from 'lucide-react';
import { JUNCTION_TYPE, typeLabel, type Project } from '@enterarch/archimate-core';
import { TypePreview } from '@enterarch/archimate-renderer';
import { useStudio } from '../../state/store.ts';
import { useNotationTheme } from '../../lib/util.ts';
import { useRevealInModeler } from '../common.tsx';

/**
 * Evidence panel (PLAN.md 2.8): the elements behind a cell, band or result, and for the
 * selected element its relationships ("selectable paths"). Selection is shared with the
 * Modeler, Inspector, Analysis and Results.
 */
export function Evidence({ project, ids, title, note, empty }: { project: Project; ids: string[]; title: string; note?: string; empty?: string }) {
  const selection = useStudio((s) => s.selection.conceptIds);
  const select = useStudio((s) => s.select);
  const theme = useNotationTheme();
  const reveal = useRevealInModeler();
  const known = selection.filter((id) => project.elements[id] || project.relationships[id]);
  const focusEl = known.length === 1 ? project.elements[known[0]] : undefined;
  const focusRels = known.filter((id) => project.relationships[id]).map((id) => project.relationships[id]);
  const incident = focusEl ? Object.values(project.relationships).filter((r) => r.source === focusEl.id || r.target === focusEl.id) : [];
  const name = (id: string) => {
    const e = project.elements[id];
    if (!e) return id;
    return e.type === JUNCTION_TYPE ? `${e.junctionType ?? 'and'} junction` : e.name || typeLabel(project.edition, e.type);
  };

  return (
    <aside className="card explorer__evidence" aria-label="Evidence">
      <div className="card__title">
        <h3>{title}</h3>
        <span className="badge num">{ids.length}</span>
      </div>
      {note && <p className="hint">{note}</p>}
      {ids.length === 0 ? (
        <p className="muted">{empty ?? 'Select a cell, band or diagram element to see its evidence.'}</p>
      ) : (
        <ul className="row-list" style={{ maxHeight: 320, overflowY: 'auto' }}>
          {ids.map((id) => {
            const e = project.elements[id];
            if (!e) return null;
            const active = selection.includes(id);
            return (
              <li key={id}>
                <button type="button" className={`row row--interactive${active ? ' row--selected' : ''}`} onClick={() => select([id], 'explorer')} aria-pressed={active}>
                  <TypePreview typeId={e.type} theme={theme} size={26} />
                  <span className="row__label">{name(id)}</span>
                  <span className="row__meta">{typeLabel(project.edition, e.type)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {focusEl && (
        <div className="explorer__paths">
          <h4>Relationships of {name(focusEl.id)}</h4>
          {incident.length === 0 ? (
            <p className="muted">None.</p>
          ) : (
            <ul className="row-list">
              {incident.map((r) => {
                const out = r.source === focusEl.id;
                return (
                  <li key={r.id}>
                    <button type="button" className="row row--interactive" onClick={() => select([r.id, out ? r.target : r.source], 'explorer')} title="Select the relationship and the element at its other end">
                      {out ? <ArrowRight size={14} aria-label="outgoing" /> : <ArrowLeft size={14} aria-label="incoming" />}
                      <span className="row__label">
                        {typeLabel(project.edition, r.type)} {out ? 'to' : 'from'} {name(out ? r.target : r.source)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {focusRels.length > 0 && !focusEl && (
        <div className="explorer__paths">
          <h4>Selected relationships</h4>
          <ul className="compact-list">
            {focusRels.map((r) => (
              <li key={r.id}>
                {name(r.source)} — {typeLabel(project.edition, r.type).toLowerCase()} → {name(r.target)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {known.length > 0 && (
        <button type="button" className="btn btn--sm" style={{ marginTop: 10 }} onClick={() => reveal(known)}>
          Show selection in Modeler
        </button>
      )}
    </aside>
  );
}
