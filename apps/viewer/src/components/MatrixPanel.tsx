import { useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import type { Project } from '@enterarch/archimate-core';
import type { NotationTheme } from '@enterarch/archimate-notation';
import { TypePreview } from '@enterarch/archimate-renderer';
import { PROJECTION_NOTE, domainAspectMatrix, type MatrixCell } from '@enterarch/archimate-views';
import { conceptName, safeTypeLabel } from '../model-index.ts';

/** Domain × aspect projection (STYLE.md 11) as an accessible table; cells list their elements. */
export function MatrixPanel(props: { project: Project; theme: NotationTheme; selectedId: string | null; onSelectElement: (id: string) => void }) {
  const { project } = props;
  const matrix = useMemo(() => domainAspectMatrix(project), [project]);
  const [active, setActive] = useState<{ domain: string; aspect: string } | null>(null);
  const cellOf = (domain: string, aspect: string): MatrixCell | undefined => matrix.cells.find((c) => c.domain === domain && c.aspect === aspect);
  const rowName = (id: string) => matrix.rows.find((r) => r.id === id)?.name ?? id;
  const colName = (id: string) => matrix.columns.find((c) => c.id === id)?.name ?? id;
  const activeCell = active ? cellOf(active.domain, active.aspect) : undefined;
  const columnTotals = matrix.columns.map((c) => matrix.cells.filter((cell) => cell.aspect === c.id).reduce((n, cell) => n + cell.elementIds.length, 0));
  const classified = columnTotals.reduce((a, b) => a + b, 0);

  return (
    <div className="vw-matrix">
      <div className="callout" role="note">
        <Info aria-hidden="true" />
        <p>{PROJECTION_NOTE}</p>
      </div>
      <div className="table-wrap vw-matrix__table">
        <table className="table">
          <caption className="vw-caption">
            Elements by domain and aspect. Common Domain elements with a declared context are counted in that domain. {classified} of {matrix.distinctElements} elements classified.
          </caption>
          <thead>
            <tr>
              <th scope="col">Domain</th>
              {matrix.columns.map((c) => (
                <th key={c.id} scope="col" className="num">
                  {c.name}
                </th>
              ))}
              <th scope="col" className="num">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((r) => {
              let total = 0;
              return (
                <tr key={r.id}>
                  <th scope="row">{r.name}</th>
                  {matrix.columns.map((c) => {
                    const cell = cellOf(r.id, c.id);
                    const n = cell?.elementIds.length ?? 0;
                    total += n;
                    const ctx = cell?.contextualIds.length ?? 0;
                    const pressed = active?.domain === r.id && active?.aspect === c.id;
                    return (
                      <td key={c.id} className="num">
                        {n === 0 ? (
                          <span className="subtle" aria-label={`${r.name}, ${c.name}: no elements`}>
                            0
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="vw-cell"
                            aria-pressed={pressed}
                            aria-label={`${r.name}, ${c.name}: ${n} ${n === 1 ? 'element' : 'elements'}${ctx ? `, ${ctx} by declared context` : ''}`}
                            onClick={() => setActive(pressed ? null : { domain: r.id, aspect: c.id })}
                          >
                            {n}
                            {ctx > 0 && <span className="vw-cell__ctx" aria-hidden="true">*</span>}
                          </button>
                        )}
                      </td>
                    );
                  })}
                  <td className="num vw-total">{total}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              {columnTotals.map((n, i) => (
                <td key={matrix.columns[i].id} className="num vw-total">
                  {n}
                </td>
              ))}
              <td className="num vw-total">{classified}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="hint">* includes elements placed by a declared domain context. Junctions are not counted.</p>
      {matrix.unclassified.length > 0 && (
        <p className="hint">
          {matrix.unclassified.length} element(s) have a type outside the edition inventory and are not classified:{' '}
          {matrix.unclassified.map((id) => conceptName(project, id)).join(', ')}.
        </p>
      )}

      <section className="vw-section" aria-live="polite" aria-label="Cell contents">
        {active && activeCell ? (
          <>
            <h3 className="vw-section__title">
              {rowName(active.domain)} × {colName(active.aspect)} <span className="num subtle">({activeCell.elementIds.length})</span>
            </h3>
            <ul className="row-list vw-cell-list">
              {activeCell.elementIds.map((id) => {
                const e = project.elements[id];
                return (
                  <li key={id}>
                    <button type="button" className={`row row--interactive${props.selectedId === id ? ' row--selected' : ''}`} onClick={() => props.onSelectElement(id)}>
                      <TypePreview typeId={e.type} theme={props.theme} size={28} />
                      <span className="row__label">{conceptName(project, id)}</span>
                      <span className="row__meta">
                        {safeTypeLabel(project, e.type)}
                        {activeCell.contextualIds.includes(id) ? ' · by context' : ''}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="hint">Choose a count to list its elements.</p>
        )}
      </section>
    </div>
  );
}
