import { type CSSProperties } from 'react';
import { typeLabel, type Project } from '@enterarch/archimate-core';

/** Single-letter code per relationship type, as shown in the matrix cells and the legend. */
const LETTERS: Record<string, string> = {
  composition: 'c', aggregation: 'g', assignment: 'i', realization: 'r', serving: 'v', access: 'a', influence: 'n', triggering: 't', flow: 'f', specialization: 's', association: 'o',
};
/** ArchiMate relationship categories — one colour each, so the grid reads at a glance. */
const CATEGORY: Record<string, 'structural' | 'dependency' | 'dynamic' | 'other'> = {
  composition: 'structural', aggregation: 'structural', assignment: 'structural', realization: 'structural',
  serving: 'dependency', access: 'dependency', influence: 'dependency', association: 'dependency',
  triggering: 'dynamic', flow: 'dynamic',
  specialization: 'other',
};
export const relationshipCategory = (type: string) => CATEGORY[type] ?? 'other';
export const relationshipLetter = (type: string) => LETTERS[type] ?? '?';

/** Coloured single-letter chip for a relationship type (matrix cells and the legend share it). */
export function RelChip({ type }: { type: string }) {
  return <span className={`relk relk--${relationshipCategory(type)}`}>{relationshipLetter(type)}</span>;
}

type Rel = { id: string; type: string };
export type MatrixCellRef = { row: string; col: string };

/**
 * Colour-coded relationship matrix (sources in rows, targets in columns). Pure presentation,
 * shared by the Studio Explorer and the published viewer so both stay in step. The host supplies
 * the ordered row/column element ids and a `getCell` lookup; selection and activation are callbacks.
 */
export function LetterMatrix(props: {
  project: Project;
  rows: string[];
  columns: string[];
  getCell: (row: string, col: string) => readonly Rel[];
  selected?: ReadonlySet<string>;
  activeCell?: MatrixCellRef | null;
  onHeaderSelect?: (conceptId: string) => void;
  onCellSelect?: (cell: MatrixCellRef, rels: readonly Rel[]) => void;
}) {
  const { project, rows, columns, getCell } = props;
  const name = (id: string) => project.elements[id]?.name || '(unnamed)';
  const tlabel = (id: string) => typeLabel(project.edition, project.elements[id]?.type ?? '');
  // Rotated headers don't auto-grow reliably: size the header band to the longest column name.
  const headPx = Math.min(340, 44 + Math.max(6, ...columns.map((id) => name(id).length)) * 8);

  return (
    <table className="letter-matrix" style={{ '--mx-head': `${headPx}px` } as CSSProperties}>
      <caption className="visually-hidden">Relationship matrix, sources in rows and targets in columns</caption>
      <thead>
        <tr>
          <th />
          {columns.map((id) => (
            <th key={id} scope="col" title={`${name(id)} — ${tlabel(id)}`}>
              <button type="button" className="link-btn" aria-pressed={props.selected?.has(id) || undefined} onClick={() => props.onHeaderSelect?.(id)}>
                {name(id)}
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s}>
            <th scope="row" title={tlabel(s)}>
              <button type="button" className="link-btn" aria-pressed={props.selected?.has(s) || undefined} onClick={() => props.onHeaderSelect?.(s)}>
                {name(s)}
              </button>
            </th>
            {columns.map((t) => {
              const rels = getCell(s, t);
              if (!rels.length)
                return (
                  <td key={t} className="is-empty" aria-hidden="true">
                    ·
                  </td>
                );
              const active = props.activeCell?.row === s && props.activeCell?.col === t;
              const label = rels.map((r) => typeLabel(project.edition, r.type)).join(', ');
              return (
                <td key={t} className={active ? 'is-active' : undefined}>
                  <button type="button" className="link-btn" aria-pressed={active} aria-label={`${name(s)} to ${name(t)}: ${label}`} title={label} onClick={() => props.onCellSelect?.({ row: s, col: t }, rels)}>
                    {rels.map((r) => (
                      <RelChip key={r.id} type={r.type} />
                    ))}
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
