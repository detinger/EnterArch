import { useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { JUNCTION_TYPE, typeLabel, type Project } from '@enterarch/archimate-core';
import { LetterMatrix, RelChip, type MatrixCellRef } from '@enterarch/archimate-renderer';
import { relationshipMatrixFull } from '@enterarch/archimate-views';

const CAP = 80;

/** Directed relationship matrix (sources in rows, targets in columns), shared renderer with the Studio Explorer. */
export function RelationshipMatrixPanel(props: { project: Project; selectedId: string | null; onSelectElement: (id: string) => void }) {
  const { project } = props;
  const [active, setActive] = useState<MatrixCellRef | null>(null);

  const elementIds = useMemo(
    () => Object.values(project.elements).filter((e) => e.type !== JUNCTION_TYPE).map((e) => e.id),
    [project],
  );
  const full = useMemo(() => relationshipMatrixFull(project, { rowIds: elementIds, columnIds: elementIds }), [project, elementIds]);
  const { rows, columns, hidden } = useMemo(() => {
    const usedRows = new Set<string>();
    const usedCols = new Set<string>();
    for (const k of full.cells.keys()) {
      const [r, c] = k.split('|');
      usedRows.add(r);
      usedCols.add(c);
    }
    const r = full.rows.filter((x) => usedRows.has(x));
    const c = full.columns.filter((x) => usedCols.has(x));
    return { rows: r.slice(0, CAP), columns: c.slice(0, CAP), hidden: Math.max(0, r.length - CAP) + Math.max(0, c.length - CAP) };
  }, [full]);
  const presentTypes = useMemo(() => {
    const s = new Set<string>();
    for (const rels of full.cells.values()) for (const rel of rels) s.add(rel.type);
    return [...s].sort();
  }, [full]);

  return (
    <div className="vw-matrix">
      <div className="callout" role="note">
        <Info aria-hidden="true" />
        <p>
          Rows are sources, columns are targets; direct relationships only (no derivation). <span className="num">{full.relationshipCount}</span> relationships in{' '}
          <span className="num">{full.nonEmptyCells}</span> cells.
        </p>
      </div>
      {presentTypes.length > 0 && (
        <div className="vw-relk-legend">
          {presentTypes.map((t) => (
            <span key={t}>
              <RelChip type={t} /> {typeLabel(project.edition, t)}
            </span>
          ))}
        </div>
      )}
      {rows.length === 0 || columns.length === 0 ? (
        <p className="hint">This model has no direct relationships to show.</p>
      ) : (
        <div className="table-wrap vw-matrix__table">
          <LetterMatrix
            project={project}
            rows={rows}
            columns={columns}
            getCell={(s, t) => full.cells.get(`${s}|${t}`) ?? []}
            selected={props.selectedId ? new Set([props.selectedId]) : undefined}
            activeCell={active}
            onHeaderSelect={props.onSelectElement}
            onCellSelect={(c) => {
              setActive(c);
              props.onSelectElement(c.row);
            }}
          />
        </div>
      )}
      {hidden > 0 && <p className="hint">Showing the first {CAP} rows and columns with relationships.</p>}
    </div>
  );
}
