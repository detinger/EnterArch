import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ClipboardCopy, Download } from 'lucide-react';
import { downloadText, toCsv } from '../lib/util.ts';
import { useStudio } from '../state/store.ts';

export interface Column<T> {
  id: string;
  header: string;
  /** Value used for sorting, filtering and export. */
  value: (row: T) => string | number | null | undefined;
  render?: (row: T) => ReactNode;
  numeric?: boolean;
}

/**
 * Sortable, filterable table with copy/CSV of the visible rows (PLAN.md 2.7).
 * Exports carry the same columns and order as shown, so filters are preserved.
 */
export function DataTable<T>(props: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  caption: string;
  onRowActivate?: (row: T) => void;
  activeKey?: string | null;
  initialSort?: { id: string; dir: 'asc' | 'desc' };
  maxHeight?: number | string;
  exportName?: string;
  /** Extra lines written above the CSV header (units, seeds, filters…). */
  exportPreamble?: (string | number)[][];
  limit?: number;
}) {
  const { rows, columns, rowKey } = props;
  const toast = useStudio((s) => s.toast);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ id: string; dir: 'asc' | 'desc' } | null>(props.initialSort ?? null);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = needle ? rows.filter((r) => columns.some((c) => String(c.value(r) ?? '').toLowerCase().includes(needle))) : [...rows];
    if (sort) {
      const col = columns.find((c) => c.id === sort.id);
      if (col) {
        const dir = sort.dir === 'asc' ? 1 : -1;
        out = out
          .map((r, i) => ({ r, i }))
          .sort((a, b) => {
            const va = col.value(a.r);
            const vb = col.value(b.r);
            if (va == null && vb == null) return a.i - b.i;
            if (va == null) return 1;
            if (vb == null) return -1;
            const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
            return c * dir || a.i - b.i;
          })
          .map((x) => x.r);
      }
    }
    return out;
  }, [rows, columns, q, sort]);

  const shown = props.limit ? visible.slice(0, props.limit) : visible;
  const matrix = () => [columns.map((c) => c.header), ...visible.map((r) => columns.map((c) => c.value(r) ?? ''))];
  const copy = async () => {
    const tsv = matrix()
      .map((row) => row.map((v) => String(v).replace(/[\t\n\r]+/g, ' ')).join('\t'))
      .join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      toast(`Copied ${visible.length} row${visible.length === 1 ? '' : 's'} as tab-separated text.`, 'success');
    } catch {
      toast('The browser did not allow copying to the clipboard.', 'error');
    }
  };
  const toggle = (id: string) => setSort((s) => (s?.id === id ? (s.dir === 'asc' ? { id, dir: 'desc' } : null) : { id, dir: 'asc' }));

  return (
    <div className="data-table">
      <div className="cluster data-table__tools">
        <input className="input input--sm" style={{ maxWidth: 260 }} type="search" placeholder="Filter rows" aria-label={`Filter ${props.caption}`} value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="hint num" aria-live="polite">
          {visible.length === rows.length ? `${rows.length} rows` : `${visible.length} of ${rows.length} rows`}
          {props.limit && visible.length > props.limit ? ` · first ${props.limit} shown` : ''}
        </span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => void copy()}>
          <ClipboardCopy size={14} /> Copy
        </button>
        {props.exportName && (
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => downloadText(`${props.exportName}.csv`, toCsv([...(props.exportPreamble ?? []), ...matrix()]), 'text/csv')}>
            <Download size={14} /> CSV
          </button>
        )}
      </div>
      <div className="table-wrap" style={{ maxHeight: props.maxHeight }}>
        <table className="table table--compact">
          <caption className="visually-hidden">{props.caption}</caption>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.id} className={c.numeric ? 'num' : undefined} aria-sort={sort?.id === c.id ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="th-sort" onClick={() => toggle(c.id)}>
                    {c.header}
                    {sort?.id === c.id && (sort.dir === 'asc' ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const key = rowKey(r);
              const active = props.activeKey === key;
              return (
                <tr key={key} className={props.onRowActivate ? `tr-interactive${active ? ' is-active' : ''}` : undefined} aria-selected={props.onRowActivate ? active : undefined}>
                  {columns.map((c, i) => (
                    <td key={c.id} className={c.numeric ? 'num' : undefined}>
                      {i === 0 && props.onRowActivate ? (
                        <button type="button" className="link-btn" onClick={() => props.onRowActivate!(r)} aria-pressed={active}>
                          {c.render ? c.render(r) : String(c.value(r) ?? '')}
                        </button>
                      ) : c.render ? (
                        c.render(r)
                      ) : (
                        String(c.value(r) ?? '')
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="muted">
                  No rows match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
