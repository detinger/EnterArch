import { useMemo, useState } from 'react';
import { Download, Info } from 'lucide-react';
import { JUNCTION_TYPE, getEdition, typeLabel, type Project, type RelationshipTypeId } from '@enterarch/archimate-core';
import { DOMAIN_BAND_ORDER, classify, matrixToCsv, relationshipMatrixFull } from '@enterarch/archimate-views';
import { useStudio } from '../../state/store.ts';
import { downloadText } from '../../lib/util.ts';
import { Evidence } from './Evidence.tsx';

const LETTERS: Record<string, string> = { composition: 'c', aggregation: 'g', assignment: 'i', realization: 'r', serving: 'v', access: 'a', influence: 'n', triggering: 't', flow: 'f', specialization: 's', association: 'o' };
const CAP = 80;

/** Relationship matrix (PLAN.md 2.4): direct relationships between two element sets, filterable by domain and type. */
export function RelationshipMatrixTab({ project }: { project: Project }) {
  const select = useStudio((s) => s.select);
  const selection = useStudio((s) => s.selection.conceptIds);
  const edition = getEdition(project.edition);
  const [rowDomain, setRowDomain] = useState('');
  const [colDomain, setColDomain] = useState('');
  const [types, setTypes] = useState<RelationshipTypeId[]>([]);
  const [hideEmpty, setHideEmpty] = useState(true);
  const [cell, setCell] = useState<{ row: string; col: string } | null>(null);

  const domainName = (d: string) => (d === 'other' ? 'Other' : (edition.domains.find((x) => x.id === d)?.name ?? d));
  const domainOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of Object.values(project.elements)) if (e.type !== JUNCTION_TYPE) m.set(e.id, classify(project, e).domain);
    return m;
  }, [project]);
  const domains = DOMAIN_BAND_ORDER.filter((d) => [...domainOf.values()].includes(d));
  const usedTypes = useMemo(() => edition.relationshipTypes.filter((t) => Object.values(project.relationships).some((r) => r.type === t.id)), [edition, project]);
  const relTypes = types.length ? types : undefined;

  const shown = useMemo(() => {
    const pick = (d: string) => [...domainOf.keys()].filter((id) => !d || domainOf.get(id) === d);
    const full = relationshipMatrixFull(project, { rowIds: pick(rowDomain), columnIds: pick(colDomain), relationshipTypes: relTypes });
    let rows = full.rows;
    let cols = full.columns;
    if (hideEmpty) {
      const usedRows = new Set<string>();
      const usedCols = new Set<string>();
      for (const k of full.cells.keys()) {
        const [r, c] = k.split('|');
        if ((full.cells.get(k) ?? []).length) {
          usedRows.add(r);
          usedCols.add(c);
        }
      }
      rows = rows.filter((r) => usedRows.has(r));
      cols = cols.filter((c) => usedCols.has(c));
    }
    const truncated = { rows: Math.max(0, rows.length - CAP), cols: Math.max(0, cols.length - CAP) };
    const m = relationshipMatrixFull(project, { rowIds: rows.slice(0, CAP), columnIds: cols.slice(0, CAP), relationshipTypes: relTypes });
    return { m, truncated, total: full.relationshipCount };
  }, [project, domainOf, rowDomain, colDomain, relTypes, hideEmpty]);

  const { m } = shown;
  const name = (id: string) => project.elements[id]?.name || '(unnamed)';
  const toggleType = (t: RelationshipTypeId) => setTypes((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]));
  const activeRels = cell ? (m.cells.get(`${cell.row}|${cell.col}`) ?? []) : [];

  return (
    <div className="explorer">
      <div className="stack" style={{ minWidth: 0 }}>
        <section className="card">
          <div className="field-row">
            <div className="field">
              <label htmlFor="mx-rows">Rows (sources)</label>
              <select id="mx-rows" className="select" value={rowDomain} onChange={(e) => setRowDomain(e.target.value)}>
                <option value="">All domains</option>
                {domains.map((d) => (
                  <option key={d} value={d}>
                    {domainName(d)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="mx-cols">Columns (targets)</label>
              <select id="mx-cols" className="select" value={colDomain} onChange={(e) => setColDomain(e.target.value)}>
                <option value="">All domains</option>
                {domains.map((d) => (
                  <option key={d} value={d}>
                    {domainName(d)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <fieldset className="cluster explorer__chips">
            <legend className="hint">Relationship types {types.length === 0 && '(all)'}</legend>
            {usedTypes.map((t) => (
              <button key={t.id} type="button" className="chip" aria-pressed={types.includes(t.id)} onClick={() => toggleType(t.id)}>
                <span className="mono">{LETTERS[t.id] ?? t.id[0]}</span> {t.name}
              </button>
            ))}
            {types.length > 0 && (
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => setTypes([])}>
                Clear
              </button>
            )}
          </fieldset>
          <div className="cluster" style={{ marginTop: 8 }}>
            <label className="check">
              <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} /> Hide rows and columns without relationships
            </label>
            <span style={{ flex: 1 }} />
            <button type="button" className="btn btn--sm" disabled={!m.rows.length || !m.columns.length} onClick={() => downloadText('relationship-matrix.csv', matrixToCsv(project, m), 'text/csv')}>
              <Download size={14} /> CSV
            </button>
          </div>
        </section>

        <p className="hint">
          Rows are sources, columns are targets; direct relationships only (no derivation). <span className="num">{m.relationshipCount}</span> relationships in <span className="num">{m.nonEmptyCells}</span> cells.
        </p>
        {(shown.truncated.rows > 0 || shown.truncated.cols > 0) && (
          <div className="callout callout--warning">
            <Info aria-hidden="true" />
            <div>
              Showing the first {CAP} rows and {CAP} columns in model order ({shown.truncated.rows} rows and {shown.truncated.cols} columns not shown). Narrow by domain or type to see the rest; CSV contains what is shown.
            </div>
          </div>
        )}
        {m.rows.length === 0 || m.columns.length === 0 ? (
          <p className="muted">No relationships match these filters.</p>
        ) : (
          <div className="table-wrap" style={{ maxHeight: '68vh' }}>
            <table className="letter-matrix">
              <caption className="visually-hidden">Relationship matrix, sources in rows and targets in columns</caption>
              <thead>
                <tr>
                  <th />
                  {m.columns.map((id) => (
                    <th key={id} scope="col" title={typeLabel(project.edition, project.elements[id].type)}>
                      <button type="button" className="link-btn" onClick={() => select([id], 'explorer')}>
                        {name(id)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {m.rows.map((s) => (
                  <tr key={s}>
                    <th scope="row" title={typeLabel(project.edition, project.elements[s].type)}>
                      <button type="button" className="link-btn" onClick={() => select([s], 'explorer')} aria-pressed={selection.includes(s)}>
                        {name(s)}
                      </button>
                    </th>
                    {m.columns.map((t) => {
                      const rels = m.cells.get(`${s}|${t}`) ?? [];
                      if (!rels.length) return <td key={t} className="is-empty" aria-hidden="true">·</td>;
                      const active = cell?.row === s && cell.col === t;
                      return (
                        <td key={t} className={active ? 'is-active' : undefined}>
                          <button
                            type="button"
                            className="link-btn"
                            aria-pressed={active}
                            aria-label={`${name(s)} to ${name(t)}: ${rels.map((r) => typeLabel(project.edition, r.type)).join(', ')}`}
                            title={rels.map((r) => typeLabel(project.edition, r.type)).join(', ')}
                            onClick={() => {
                              setCell({ row: s, col: t });
                              select(rels.map((r) => r.id), 'explorer');
                            }}
                          >
                            {rels.map((r) => LETTERS[r.type] ?? '?').join('')}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Evidence
        project={project}
        ids={cell && activeRels.length ? [cell.row, cell.col].filter((id, i, a) => a.indexOf(id) === i) : []}
        title={cell && activeRels.length ? `${name(cell.row)} → ${name(cell.col)}` : 'Evidence'}
        empty="Activate a cell to see its elements and relationships."
      />
    </div>
  );
}
