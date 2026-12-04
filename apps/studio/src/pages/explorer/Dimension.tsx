import { useMemo, useState } from 'react';
import { Info, TriangleAlert } from 'lucide-react';
import { ASPECT_LABELS, JUNCTION_TYPE, getEdition, typeLabel, type Project } from '@enterarch/archimate-core';
import { ViewDiagram, type OverlayMark } from '@enterarch/archimate-renderer';
import { domainAspectMatrix, materializeView, typeCoverage, type MatrixCell } from '@enterarch/archimate-views';
import { heatScale, propertyKeys, propertyMetric } from '@enterarch/analysis';
import { useStudio } from '../../state/store.ts';
import { useNotationTheme } from '../../lib/util.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { BandUnderlay } from './Bands.tsx';
import { Evidence } from './Evidence.tsx';

/** Domain × aspect projection (EnterArch exploration affordance, not the C260 framework figure). */
export function DomainAspect({ project }: { project: Project }) {
  const [useCtx, setUseCtx] = useState(true);
  const [cell, setCell] = useState<MatrixCell | null>(null);
  const edition = getEdition(project.edition);
  const matrix = useMemo(() => domainAspectMatrix(project, { useDomainContext: useCtx }), [project, useCtx]);
  const maxCount = Math.max(1, ...matrix.cells.map((c) => c.elementIds.length));
  const live = cell ? matrix.cells.find((c) => c.domain === cell.domain && c.aspect === cell.aspect) : undefined;
  return (
    <div className="explorer">
      <div className="stack">
        <div className="callout">
          <Info aria-hidden="true" />
          <div>
            <strong>Domain × aspect</strong> — {matrix.note} Counts are distinct elements; each element appears in one cell.
          </div>
        </div>
        <label className="check">
          <input type="checkbox" checked={useCtx} onChange={(e) => setUseCtx(e.target.checked)} /> Place Common Domain elements by their declared domain context
        </label>
        <div className="table-wrap" style={{ border: 0, background: 'transparent' }}>
          <table className="matrix" aria-label="Domain by aspect matrix">
            <caption className="visually-hidden">Element counts by domain (rows) and aspect (columns)</caption>
            <thead>
              <tr>
                <th scope="col">Domain</th>
                {matrix.columns.map((c) => (
                  <th key={c.id} scope="col">
                    {c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{r.name}</th>
                  {matrix.columns.map((c) => {
                    const cl = matrix.cells.find((x) => x.domain === r.id && x.aspect === c.id)!;
                    if (cl.typeIds.length === 0 && cl.elementIds.length === 0) {
                      return (
                        <td key={c.id}>
                          <div className="matrix__cell matrix__cell--na" aria-label={`${r.name}, ${c.name}: no types in this cell`}>
                            —
                          </div>
                        </td>
                      );
                    }
                    const active = cell?.domain === cl.domain && cell?.aspect === cl.aspect;
                    return (
                      <td key={c.id}>
                        <button type="button" className="matrix__cell" aria-pressed={active} onClick={() => setCell(cl)} aria-label={`${r.name}, ${c.name}: ${cl.elementIds.length} elements`}>
                          <span className="matrix__count">{cl.elementIds.length}</span>
                          <span className="heat" aria-hidden="true">
                            <span style={{ width: `${(cl.elementIds.length / maxCount) * 100}%` }} />
                          </span>
                          <span className="matrix__types">
                            {cl.typeIds.length} type{cl.typeIds.length === 1 ? '' : 's'}
                            {cl.contextualIds.length > 0 && ` · ${cl.contextualIds.length} by context`}
                          </span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">
          {matrix.distinctElements} distinct elements. Unclassified: {matrix.unclassified.length}. Bar length is relative to the largest cell ({maxCount}).
        </p>
      </div>
      <Evidence
        project={project}
        ids={live?.elementIds ?? []}
        title={live ? `${edition.domains.find((d) => d.id === live.domain)?.name} · ${ASPECT_LABELS[live.aspect as keyof typeof ASPECT_LABELS]}` : 'Evidence'}
        note={live ? `Types in this cell: ${live.typeIds.map((t) => typeLabel(project.edition, t)).join(', ') || 'none'}.` : undefined}
      />
    </div>
  );
}

const fmt = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const BIN_VARS = [1, 2, 3, 4, 5].map((i) => `var(--heat-${i})`);

interface MetricRow {
  id: string;
  name: string;
  type: string;
  value: number | null;
  raw: string;
  unit: string;
  bin: number | null;
  status: 'value' | 'missing' | 'non-numeric';
}

/**
 * Property heatmap (PLAN.md 2.5, 2.8): a numeric element property drawn as rings on a
 * diagram, with the scale method, thresholds, units and missing values visible, and a
 * table carrying the same data.
 */
export function MetricHeatmap({ project }: { project: Project }) {
  const theme = useNotationTheme();
  const select = useStudio((s) => s.select);
  const selection = useStudio((s) => s.selection.conceptIds);
  const keys = useMemo(() => propertyKeys(project).filter((k) => k.numeric > 0), [project]);
  const [key, setKey] = useState<string>('');
  const [scope, setScope] = useState<string>('generated');
  const activeKey = keys.some((k) => k.key === key) ? key : (keys[0]?.key ?? '');

  const diagram = useMemo(() => {
    if (scope !== 'generated') {
      const view = project.views.find((v) => v.id === scope);
      if (view) return { view, bands: [] as ReturnType<typeof materializeView>['layout']['bands'] };
    }
    const m = materializeView(project, { name: 'Domain overview', query: {}, layout: { kind: 'domain-bands' } }, 'heatmap');
    return { view: m.view, bands: m.layout.bands };
  }, [project, scope]);
  const scopeIds = useMemo(() => [...new Set(diagram.view.nodes.map((n) => n.conceptId))].filter((id) => project.elements[id] && project.elements[id].type !== JUNCTION_TYPE), [diagram, project]);
  const metric = useMemo(() => (activeKey ? propertyMetric(project, activeKey, scopeIds) : null), [project, activeKey, scopeIds]);
  const scale = useMemo(() => (metric ? heatScale(metric) : null), [metric]);

  const rows = useMemo((): MetricRow[] => {
    if (!metric) return [];
    const row = (id: string, status: MetricRow['status'], value: number | null, unit = '', bin: number | null = null): MetricRow => {
      const e = project.elements[id];
      const raw = e.properties.find((p) => p.key === metric.key)?.value ?? '';
      return { id, name: e.name || '(unnamed)', type: typeLabel(project.edition, e.type), value, raw, unit, bin, status };
    };
    return [
      ...metric.values.map((v) => row(v.elementId, 'value', v.value, v.unit ?? '', scale ? scale.binOf(v.value) : null)),
      ...metric.nonNumeric.map((id) => row(id, 'non-numeric', null)),
      ...metric.unknown.map((id) => row(id, 'missing', null)),
    ];
  }, [metric, scale, project]);

  const overlay = useMemo(() => {
    const m = new Map<string, OverlayMark>();
    for (const r of rows) {
      if (r.status === 'value' && r.bin !== null) m.set(r.id, { color: BIN_VARS[r.bin], label: `${fmt.format(r.value!)}${r.unit ? ` ${r.unit}` : ''}` });
      // Unknown values: dashed ring only (the legend names it), so labels do not crowd the diagram.
      else m.set(r.id, { color: 'var(--heat-missing)', dashed: true });
    }
    return m;
  }, [rows]);

  const unit = metric?.units.length === 1 ? ` ${metric.units[0]}` : '';
  const binLabel = (i: number) => {
    if (!scale || !metric || metric.min === null || metric.max === null) return '';
    const lo = i === 0 ? metric.min : scale.thresholds[i - 1];
    const hi = i === scale.bins - 1 ? metric.max : scale.thresholds[i];
    return i === 0 ? `${fmt.format(lo)}–${fmt.format(hi)}` : `>${fmt.format(lo)}–${fmt.format(hi)}`;
  };
  const binCounts = scale ? Array.from({ length: scale.bins }, (_, i) => rows.filter((r) => r.bin === i).length) : [];
  const missingCount = rows.filter((r) => r.status !== 'value').length;

  if (keys.length === 0) {
    return (
      <div className="callout">
        <Info aria-hidden="true" />
        <div>No element in this model has a numeric property. Add one in the Inspector (Properties tab), for example “cost” with unit “EUR/month”, to draw a heatmap.</div>
      </div>
    );
  }

  return (
    <div className="explorer">
      <div className="stack" style={{ minWidth: 0 }}>
        <section className="card">
          <div className="field-row">
            <div className="field">
              <label htmlFor="hm-key">Property</label>
              <select id="hm-key" className="select" value={activeKey} onChange={(e) => setKey(e.target.value)}>
                {keys.map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.key}
                    {k.units.length ? ` (${k.units.join(', ')})` : ''} · {k.numeric} numeric of {k.total}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="hm-scope">Diagram</label>
              <select id="hm-scope" className="select" value={scope} onChange={(e) => setScope(e.target.value)}>
                <option value="generated">All elements (generated domain overview)</option>
                {project.views.map((v) => (
                  <option key={v.id} value={v.id}>
                    View: {v.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {metric?.mixedUnits && (
            <div className="callout callout--warning" style={{ marginTop: 10 }}>
              <TriangleAlert aria-hidden="true" />
              <div>
                Mixed units: {metric.units.join(', ')}
                {metric.values.some((v) => !v.unit) ? ' and values without a unit' : ''}. EnterArch does not convert units, so bins compare raw numbers. Check the table before drawing conclusions.
              </div>
            </div>
          )}
          <div className="heat-legend" aria-label="Heatmap legend">
            {scale ? (
              <ul className="legend">
                {binCounts.map((n, i) => (
                  <li key={i}>
                    <span className="legend__swatch" style={{ background: BIN_VARS[i] }} aria-hidden="true" />
                    <span className="num">
                      {binLabel(i)}
                      {unit}
                    </span>{' '}
                    <span className="subtle">({n})</span>
                  </li>
                ))}
                <li>
                  <span className="legend__swatch legend__swatch--missing" aria-hidden="true" />
                  No numeric value <span className="subtle">({missingCount})</span>
                </li>
              </ul>
            ) : (
              <p className="muted">No numeric values for “{activeKey}” in this diagram.</p>
            )}
            <p className="hint">
              Method: {scale ? `${scale.bins} equal-interval bins` : 'equal-interval bins'} between the smallest and largest value shown
              {metric && metric.min !== null ? ` (${fmt.format(metric.min)}–${fmt.format(metric.max!)}${unit})` : ''}. Source: the first “{activeKey}” property of each element. Units are shown as entered and never converted. Dashed rings mark elements without a numeric value.
            </p>
          </div>
        </section>

        <section className="card" aria-label="Heatmap diagram">
          {diagram.view.nodes.length === 0 ? (
            <p className="muted">This view is empty.</p>
          ) : (
            <div className="diagram-frame diagram-frame--tall">
              <ViewDiagram
                naturalSize
                project={project}
                view={diagram.view}
                theme={theme}
                overlay={overlay}
                selectedConceptIds={new Set(selection)}
                onSelectConcept={(id, additive) => select(additive ? [...new Set([...selection, id])] : [id], 'explorer')}
                underlay={diagram.bands.length ? <BandUnderlay bands={diagram.bands} /> : undefined}
                extendBounds={diagram.bands.map((b) => b.box)}
              />
            </div>
          )}
        </section>

        <section className="card">
          <h3>Values</h3>
          <DataTable<MetricRow>
            rows={rows}
            rowKey={(r) => r.id}
            caption={`Values of ${activeKey}`}
            activeKey={selection.length === 1 ? selection[0] : null}
            onRowActivate={(r) => select([r.id], 'explorer')}
            exportName={`heatmap-${activeKey}`}
            exportPreamble={[
              ['property', activeKey],
              ['method', scale ? `${scale.bins} equal-interval bins` : 'none'],
              ['thresholds', scale ? scale.thresholds.map((t) => fmt.format(t)).join(' | ') : ''],
              ['units', metric?.units.join(' | ') ?? ''],
              [],
            ]}
            maxHeight={360}
            initialSort={{ id: 'value', dir: 'desc' }}
            columns={[
              { id: 'name', header: 'Element', value: (r) => r.name },
              { id: 'type', header: 'Type', value: (r) => r.type },
              { id: 'value', header: 'Value', value: (r) => r.value, numeric: true, render: (r) => (r.value === null ? <span className="subtle">{r.raw ? `“${r.raw}”` : '—'}</span> : fmt.format(r.value)) },
              { id: 'unit', header: 'Unit', value: (r) => r.unit },
              { id: 'bin', header: 'Bin', value: (r) => (r.bin === null ? r.status : r.bin + 1), render: (r) => (r.bin === null ? <span className="subtle">{r.status}</span> : r.bin + 1) },
            ]}
          />
        </section>
      </div>
      <Evidence project={project} ids={rows.filter((r) => r.status !== 'value').map((r) => r.id)} title="Without a numeric value" note="Unknown values are listed, not treated as zero." empty="Every element in this diagram has a numeric value." />
    </div>
  );
}

/** Type coverage (the denominator is shown with the figure). */
export function Coverage({ project }: { project: Project }) {
  const edition = getEdition(project.edition);
  const coverage = useMemo(() => typeCoverage(project), [project]);
  const elements = Object.values(project.elements).filter((e) => e.type !== JUNCTION_TYPE).length;
  return (
    <div className="stack">
      <div className="kpi-grid">
        <div className="kpi">
          <div className="kpi__label">Types used</div>
          <div className="kpi__value">
            {coverage.usedTypes} / {coverage.totalTypes}
          </div>
          <div className="kpi__detail">Denominator: {coverage.denominator}</div>
        </div>
        <div className="kpi">
          <div className="kpi__label">Elements</div>
          <div className="kpi__value">{elements}</div>
          <div className="kpi__detail">Excluding junctions</div>
        </div>
        <div className="kpi">
          <div className="kpi__label">Relationships</div>
          <div className="kpi__value">{Object.keys(project.relationships).length}</div>
          <div className="kpi__detail">All types</div>
        </div>
      </div>
      <DataTable
        rows={coverage.rows}
        rowKey={(r) => r.typeId}
        caption="Element type coverage"
        exportName="type-coverage"
        columns={[
          { id: 'type', header: 'Type', value: (r) => r.name },
          { id: 'domain', header: 'Domain', value: (r) => edition.domains.find((d) => d.id === r.domain)?.name ?? r.domain },
          { id: 'n', header: 'Elements', value: (r) => r.count, numeric: true, render: (r) => r.count || <span className="subtle">0</span> },
        ]}
      />
    </div>
  );
}
