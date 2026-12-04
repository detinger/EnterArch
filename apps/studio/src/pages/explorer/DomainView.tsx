import { useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { JUNCTION_TYPE, getEdition, type DomainId, type GeneratedViewQueryInput, type Project } from '@enterarch/archimate-core';
import { ViewDiagram } from '@enterarch/archimate-renderer';
import { DOMAIN_BAND_ORDER, classify, materializeView } from '@enterarch/archimate-views';
import { useStudio } from '../../state/store.ts';
import { useNotationTheme } from '../../lib/util.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { BandUnderlay } from './Bands.tsx';
import { Evidence } from './Evidence.tsx';

type Band = DomainId | 'other';

interface CrossRow {
  key: string;
  from: Band;
  to: Band;
  relationshipIds: string[];
  elementIds: string[];
}

/**
 * Domain view (PLAN.md 2.8): every element in its domain band, with isolate, collapse,
 * cross-domain-only and dependency expansion. Bands are an EnterArch projection.
 */
export function DomainView({ project }: { project: Project }) {
  const theme = useNotationTheme();
  const select = useStudio((s) => s.select);
  const selection = useStudio((s) => s.selection.conceptIds);
  const edition = getEdition(project.edition);
  const [orientation, setOrientation] = useState<'vertical' | 'horizontal'>('vertical');
  const [isolate, setIsolate] = useState<Band | ''>('');
  const [collapsed, setCollapsed] = useState<Band[]>([]);
  const [crossOnly, setCrossOnly] = useState(false);
  const [expand, setExpand] = useState(false);
  const [useCtx, setUseCtx] = useState(true);
  const [activeRow, setActiveRow] = useState<string | null>(null);

  const domainName = (d: Band) => (d === 'other' ? 'Other' : (edition.domains.find((x) => x.id === d)?.name ?? d));
  const bandOf = useMemo(() => {
    const m = new Map<string, Band>();
    for (const e of Object.values(project.elements)) m.set(e.id, classify(project, e, useCtx).domain);
    return m;
  }, [project, useCtx]);

  const cross = useMemo(() => {
    const rows = new Map<string, CrossRow>();
    const crossIds = new Set<string>();
    for (const r of Object.values(project.relationships)) {
      const a = bandOf.get(r.source);
      const b = bandOf.get(r.target);
      if (!a || !b || a === b) continue;
      crossIds.add(r.source);
      crossIds.add(r.target);
      const key = `${a}→${b}`;
      const row = rows.get(key) ?? rows.set(key, { key, from: a, to: b, relationshipIds: [], elementIds: [] }).get(key)!;
      row.relationshipIds.push(r.id);
      for (const id of [r.source, r.target]) if (!row.elementIds.includes(id)) row.elementIds.push(id);
    }
    const order = (d: Band) => DOMAIN_BAND_ORDER.indexOf(d);
    return {
      rows: [...rows.values()].sort((x, y) => order(x.from) - order(y.from) || order(x.to) - order(y.to)),
      ids: crossIds,
    };
  }, [project, bandOf]);

  const allRelTypes = useMemo(() => edition.relationshipTypes.map((t) => t.id), [edition]);
  const query = useMemo((): GeneratedViewQueryInput | null => {
    const base: GeneratedViewQueryInput = { useDomainContext: useCtx };
    if (crossOnly || isolate === 'other') {
      const pool = crossOnly ? [...cross.ids] : [...bandOf.keys()];
      const ids = pool.filter((id) => project.elements[id] && project.elements[id].type !== JUNCTION_TYPE && (!isolate || bandOf.get(id) === isolate)).sort();
      if (ids.length === 0) return null;
      // Focus with depth 0 selects exactly these elements (inclusion reason "focus").
      base.focus = { elementIds: ids, direction: 'both', depth: 0 };
    } else if (isolate) {
      base.domains = [isolate];
    }
    if (isolate && expand) base.expand = [{ relationshipTypes: allRelTypes, direction: 'both' }];
    return base;
  }, [useCtx, crossOnly, cross.ids, isolate, expand, allRelTypes, project, bandOf]);

  const resolved = useMemo(
    () => (query ? materializeView(project, { name: 'Domains', query, layout: { kind: 'domain-bands', orientation, collapsedDomains: collapsed.filter((d): d is DomainId => d !== 'other') } }, 'domains') : null),
    [project, query, orientation, collapsed],
  );
  const toggleCollapse = (d: Band) => setCollapsed((c) => (c.includes(d) ? c.filter((x) => x !== d) : [...c, d]));
  const active = cross.rows.find((r) => r.key === activeRow);
  const bands = DOMAIN_BAND_ORDER.filter((d) => [...bandOf.values()].includes(d));

  return (
    <div className="explorer">
      <div className="stack" style={{ minWidth: 0 }}>
        <section className="card">
          <div className="field-row">
            <div className="field">
              <label htmlFor="dv-isolate">Show</label>
              <select id="dv-isolate" className="select" value={isolate} onChange={(e) => setIsolate(e.target.value as Band | '')}>
                <option value="">All domains</option>
                {bands.map((d) => (
                  <option key={d} value={d}>
                    Only {domainName(d)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="dv-orient">Bands</label>
              <select id="dv-orient" className="select" value={orientation} onChange={(e) => setOrientation(e.target.value as 'vertical' | 'horizontal')}>
                <option value="vertical">Stacked (rows)</option>
                <option value="horizontal">Side by side (columns)</option>
              </select>
            </div>
          </div>
          <div className="cluster" style={{ marginTop: 10 }}>
            <label className="check">
              <input type="checkbox" checked={crossOnly} onChange={(e) => setCrossOnly(e.target.checked)} /> Only elements with cross-domain relationships
            </label>
            <label className="check">
              <input type="checkbox" checked={expand} disabled={!isolate} onChange={(e) => setExpand(e.target.checked)} /> Add directly related elements from other domains
            </label>
            <label className="check">
              <input type="checkbox" checked={useCtx} onChange={(e) => setUseCtx(e.target.checked)} /> Place Common Domain elements by their declared domain context
            </label>
          </div>
          <fieldset className="cluster explorer__chips">
            <legend className="hint">Collapse bands</legend>
            {bands
              .filter((d) => d !== 'other')
              .map((d) => (
                <button key={d} type="button" className="chip" aria-pressed={collapsed.includes(d)} onClick={() => toggleCollapse(d)}>
                  {domainName(d)}
                </button>
              ))}
          </fieldset>
        </section>

        {!resolved ? (
          <div className="callout">
            <Info aria-hidden="true" />
            <div>{crossOnly ? `No elements have relationships to another domain${isolate ? ` in ${domainName(isolate)}` : ''}.` : 'No elements to show.'}</div>
          </div>
        ) : (
          <section className="card" aria-label="Domain view">
            <p className="hint" style={{ marginTop: 0 }}>
              <span className="num">
                {resolved.query.elementIds.length} elements · {resolved.query.relationshipIds.length} relationships
              </span>
              {collapsed.length > 0 && ' · relationships to collapsed bands are hidden'}. Bands follow the domain order motivation → strategy → business → common → application → technology → implementation and migration.
            </p>
            {resolved.query.elementIds.length === 0 ? (
              <p className="muted">No elements to show.</p>
            ) : (
              <div className="diagram-frame diagram-frame--tall">
                <ViewDiagram
                  naturalSize
                  project={project}
                  view={resolved.view}
                  theme={theme}
                  selectedConceptIds={new Set(selection)}
                  onSelectConcept={(id, additive) => select(additive ? [...new Set([...selection, id])] : [id], 'explorer')}
                  underlay={<BandUnderlay bands={resolved.layout.bands} onToggle={(d) => toggleCollapse(d)} />}
                  extendBounds={resolved.layout.bands.map((b) => b.box)}
                />
              </div>
            )}
          </section>
        )}

        <section className="card">
          <h3>Cross-domain relationships</h3>
          <p className="hint">Direct relationships whose ends sit in different bands. Activate a row to list its elements and select its relationships.</p>
          <DataTable<CrossRow>
            rows={cross.rows}
            rowKey={(r) => r.key}
            caption="Cross-domain relationships"
            activeKey={activeRow}
            onRowActivate={(r) => {
              setActiveRow(r.key);
              select(r.relationshipIds, 'explorer');
            }}
            exportName="cross-domain-relationships"
            columns={[
              { id: 'from', header: 'From', value: (r) => domainName(r.from) },
              { id: 'to', header: 'To', value: (r) => domainName(r.to) },
              { id: 'n', header: 'Relationships', value: (r) => r.relationshipIds.length, numeric: true },
              { id: 'e', header: 'Elements', value: (r) => r.elementIds.length, numeric: true },
            ]}
          />
        </section>
      </div>
      <Evidence
        project={project}
        ids={active ? active.elementIds : (resolved?.query.elementIds ?? [])}
        title={active ? `${domainName(active.from)} → ${domainName(active.to)}` : 'In this view'}
        empty="Nothing to list."
      />
    </div>
  );
}
