import { typeLabel, type Project, type Relationship, type RelationshipTypeId } from '@enterarch/archimate-core';
import { compareIds } from '@enterarch/analysis';
import { sortInQueryOrder } from './order.ts';

/** Relationship (adjacency) matrix over a set of elements. */
export function relationshipMatrix(project: Project, elementIds: string[], types?: RelationshipTypeId[]): { ids: string[]; cells: Map<string, Relationship[]> } {
  const ids = [...elementIds].sort((a, b) => (project.elements[a]?.name ?? '').localeCompare(project.elements[b]?.name ?? '') || a.localeCompare(b));
  const set = new Set(ids);
  const cells = new Map<string, Relationship[]>();
  for (const r of Object.values(project.relationships)) {
    if (!set.has(r.source) || !set.has(r.target)) continue;
    if (types && !types.includes(r.type)) continue;
    const k = `${r.source}|${r.target}`;
    cells.set(k, [...(cells.get(k) ?? []), r]);
  }
  return { ids, cells };
}

export interface RelationshipMatrix {
  /** Source element ids, in query order. */
  rows: string[];
  /** Target element ids, in query order. */
  columns: string[];
  /** Non-empty cells only, keyed `${row}|${col}`; relationships sorted by id. */
  cells: Map<string, Relationship[]>;
  nonEmptyCells: number;
  relationshipCount: number;
}

/**
 * Directed relationship matrix: a cell (row, column) lists the model relationships whose
 * source is the row element and whose target is the column element. Direct relationships
 * only: nothing is derived, junctions are not resolved, and relationships attached to
 * relationships are not shown. Rows and columns are de-duplicated, unknown ids dropped,
 * and ordered like query results (DOMAIN_BAND_ORDER, ASPECT_ORDER, name, id).
 */
export function relationshipMatrixFull(
  project: Project,
  opts: { rowIds: string[]; columnIds: string[]; relationshipTypes?: RelationshipTypeId[] },
): RelationshipMatrix {
  const known = (ids: string[]) => ids.filter((id) => Object.hasOwn(project.elements, id));
  const rows = sortInQueryOrder(project, known(opts.rowIds));
  const columns = sortInQueryOrder(project, known(opts.columnIds));
  const rowSet = new Set(rows);
  const colSet = new Set(columns);
  const cells = new Map<string, Relationship[]>();
  let relationshipCount = 0;
  const rels = Object.values(project.relationships).sort((a, b) => compareIds(a.id, b.id));
  for (const r of rels) {
    if (!rowSet.has(r.source) || !colSet.has(r.target)) continue;
    if (opts.relationshipTypes && !opts.relationshipTypes.includes(r.type)) continue;
    const k = `${r.source}|${r.target}`;
    (cells.get(k) ?? cells.set(k, []).get(k)!).push(r);
    relationshipCount += 1;
  }
  return { rows, columns, cells, nonEmptyCells: cells.size, relationshipCount };
}

/** First characters that make spreadsheets evaluate a cell as a formula (OWASP CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

/** One CSV field: formula-neutralised (leading ' added), then RFC 4180-quoted when needed. */
export function csvField(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * CSV of a relationship matrix (rows = sources, columns = targets). Header row: an empty
 * corner cell, then column element names; first column: row element names (an element
 * with a blank name shows its id). A cell lists the type name of each relationship in it,
 * in id order, joined by '; '. RFC 4180: CRLF line ends, fields with comma, quote, CR or
 * LF are quoted and quotes doubled. Fields starting with =, +, -, @, tab or CR are
 * prefixed with a single quote so spreadsheets do not run them as formulas.
 */
export function matrixToCsv(project: Project, m: RelationshipMatrix): string {
  const label = (id: string) => project.elements[id]?.name.trim() || id;
  const lines = [['', ...m.columns.map(label)]];
  for (const row of m.rows) {
    lines.push([label(row), ...m.columns.map((col) => (m.cells.get(`${row}|${col}`) ?? []).map((r) => typeLabel(project.edition, r.type)).join('; '))]);
  }
  return lines.map((cells) => cells.map(csvField).join(',')).join('\r\n') + '\r\n';
}
