import {
  ASPECT_LABELS,
  JUNCTION_TYPE,
  elementType,
  getEdition,
  type AspectId,
  type DomainId,
  type Element,
  type Project,
} from '@enterarch/archimate-core';
import { classify } from './filter.ts';

/**
 * Canonical view projections (PLAN.md 2.4, 2.8). The Domain × aspect matrix is an
 * EnterArch exploration affordance, NOT the official C260 framework depiction (which is
 * a concentric “hexagon” per the publisher's public summary and is pending review).
 */

export const PROJECTION_NOTE =
  'Domain × aspect is an EnterArch projection for exploration. The official ArchiMate 4 framework is depicted differently; see Reference.';

export const ASPECT_COLUMNS: AspectId[] = ['active-structure', 'behavior', 'passive-structure', 'structure', 'motivation', 'composite'];

export interface MatrixCell {
  domain: DomainId | 'unclassified';
  aspect: AspectId | 'unclassified';
  /** Element types of the edition that belong to this cell (Framework mode). */
  typeIds: string[];
  /** Model elements classified in this cell. */
  elementIds: string[];
  /** Subset of elementIds placed here through a declared domain context. */
  contextualIds: string[];
}

export interface DomainAspectMatrix {
  rows: { id: DomainId | 'unclassified'; name: string }[];
  columns: { id: AspectId | 'unclassified'; name: string }[];
  cells: MatrixCell[];
  distinctElements: number;
  unclassified: string[];
  note: string;
}

export function domainAspectMatrix(project: Project, opts: { useDomainContext?: boolean; filter?: (e: Element) => boolean } = {}): DomainAspectMatrix {
  const edition = getEdition(project.edition);
  const useCtx = opts.useDomainContext ?? true;
  const rows: DomainAspectMatrix['rows'] = edition.domains.map((d) => ({ id: d.id, name: d.name }));
  const columns: DomainAspectMatrix['columns'] = ASPECT_COLUMNS.filter((a) => edition.elementTypes.some((t) => t.aspect === a)).map((a) => ({ id: a, name: ASPECT_LABELS[a] }));
  const cells = new Map<string, MatrixCell>();
  const key = (d: string, a: string) => `${d}|${a}`;
  for (const r of rows) {
    for (const c of columns) {
      cells.set(key(r.id, c.id), {
        domain: r.id,
        aspect: c.id,
        typeIds: edition.elementTypes.filter((t) => t.domain === r.id && t.aspect === c.id).map((t) => t.id),
        elementIds: [],
        contextualIds: [],
      });
    }
  }
  const unclassified: string[] = [];
  const elements = Object.values(project.elements)
    .filter((e) => e.type !== JUNCTION_TYPE)
    .filter((e) => (opts.filter ? opts.filter(e) : true))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  for (const e of elements) {
    const def = elementType(project.edition, e.type);
    if (!def) {
      unclassified.push(e.id);
      continue;
    }
    const placed = classify(project, e, useCtx);
    const cell = cells.get(key(placed.domain, placed.aspect));
    if (!cell) {
      unclassified.push(e.id);
      continue;
    }
    cell.elementIds.push(e.id);
    if (placed.domain !== def.domain) cell.contextualIds.push(e.id);
  }
  return {
    rows,
    columns,
    cells: [...cells.values()],
    distinctElements: elements.length,
    unclassified,
    note: PROJECTION_NOTE,
  };
}

export interface CoverageRow {
  typeId: string;
  name: string;
  domain: DomainId;
  count: number;
}

/** Inventory coverage: which edition types the model uses. Denominator = edition types. */
export function typeCoverage(project: Project): { rows: CoverageRow[]; usedTypes: number; totalTypes: number; denominator: string } {
  const edition = getEdition(project.edition);
  const counts = new Map<string, number>();
  for (const e of Object.values(project.elements)) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
  const rows = edition.elementTypes.map((t) => ({ typeId: t.id, name: t.name, domain: t.domain, count: counts.get(t.id) ?? 0 }));
  return {
    rows,
    usedTypes: rows.filter((r) => r.count > 0).length,
    totalTypes: rows.length,
    denominator: `${edition.name} provisional inventory (${rows.length} element types)`,
  };
}
