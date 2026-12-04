import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, Info, PencilRuler, Save, Trash2, TriangleAlert } from 'lucide-react';
import { GeneratedViewQuerySchema, LayoutOptionsSchema, createId, type GeneratedViewQueryInput, type LayoutOptions, type LayoutOptionsInput, type Project } from '@enterarch/archimate-core';
import { plateaus } from '@enterarch/analysis';
import { ViewDiagram } from '@enterarch/archimate-renderer';
import { LAYOUT_CONVENTIONS, OFFICIAL_VIEWPOINTS_NOTE, VIEW_CATALOGUE, instantiate, materializeView, type CatalogueEntry, type CatalogueFamily } from '@enterarch/archimate-views';
import { useStudio } from '../../state/store.ts';
import { exportViewSvg, useNotationTheme } from '../../lib/util.ts';
import { ElementPicker } from '../Analysis.tsx';
import { BandUnderlay } from './Bands.tsx';
import { Evidence } from './Evidence.tsx';

const FAMILY_LABELS: Record<CatalogueFamily, string> = {
  domain: 'Domains',
  network: 'Network',
  portfolio: 'Portfolio',
  intent: 'Intent',
  service: 'Services',
  organization: 'Organization',
  information: 'Information',
  migration: 'Migration',
  dependency: 'Dependencies',
};

const LAYOUT_LABELS: Record<LayoutOptions['kind'], string> = { 'domain-bands': 'Domain bands', layered: 'Layered', grid: 'Grid', tree: 'Tree' };

type Pick = { kind: 'catalogue'; id: string } | { kind: 'saved'; id: string };

/** Generated views (PLAN.md 2.4): catalogue entries and saved definitions, resolved live against the model. */
export function GeneratedViews({ project, initial }: { project: Project; initial?: { entryId?: string; stateId?: string } }) {
  const theme = useNotationTheme();
  const navigate = useNavigate();
  const commit = useStudio((s) => s.commit);
  const select = useStudio((s) => s.select);
  const toast = useStudio((s) => s.toast);
  const setActiveView = useStudio((s) => s.setActiveView);
  const selection = useStudio((s) => s.selection.conceptIds);
  const [pick, setPick] = useState<Pick>({ kind: 'catalogue', id: initial?.entryId ?? 'domain-overview' });
  const [focusIds, setFocusIds] = useState<string[]>(() => selection.filter((id) => project.elements[id]));
  const [stateId, setStateId] = useState<string>(initial?.stateId ?? '');
  const [layoutOverride, setLayoutOverride] = useState<Partial<LayoutOptionsInput>>({});
  const [depth, setDepth] = useState<number | null>(null);
  const plateauIds = useMemo(() => plateaus(project), [project]);

  const entry: CatalogueEntry | undefined = pick.kind === 'catalogue' ? VIEW_CATALOGUE.find((e) => e.id === pick.id) : undefined;
  const saved = pick.kind === 'saved' ? project.generatedViews.find((g) => g.id === pick.id) : undefined;

  const definition = useMemo((): { name: string; query: GeneratedViewQueryInput; layout: LayoutOptionsInput } | { error: string } => {
    try {
      if (saved) return { name: saved.name, query: saved.query, layout: { ...saved.layout, ...layoutOverride } };
      if (!entry) return { error: 'Choose a view from the catalogue.' };
      const base = instantiate(entry, { focusIds, stateId: stateId || undefined });
      const query = base.query.focus && depth !== null ? { ...base.query, focus: { ...base.query.focus, depth } } : base.query;
      return { name: entry.name, query, layout: { ...base.layout, ...layoutOverride } };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [saved, entry, focusIds, stateId, layoutOverride, depth]);

  const resolved = useMemo(() => ('error' in definition ? null : materializeView(project, definition, 'preview')), [project, definition]);
  const counts = useMemo(() => {
    const c = { match: 0, focus: 0, expand: 0, junction: 0 };
    if (resolved) for (const v of Object.values(resolved.query.inclusion)) c[v.reason] += 1;
    return c;
  }, [resolved]);
  const layoutKind = ('error' in definition ? undefined : definition.layout.kind) ?? 'domain-bands';
  const needs = entry?.needs;
  const focusDepth = 'error' in definition ? undefined : definition.query.focus?.depth;

  const choose = (p: Pick) => {
    setPick(p);
    setLayoutOverride({});
    setDepth(null);
  };

  const saveDefinition = () => {
    if ('error' in definition) return;
    const id = saved?.id ?? createId('gen');
    const ok = commit(saved ? 'Update generated view' : 'Save generated view', (p) => ({
      ...p,
      generatedViews: [
        ...p.generatedViews.filter((g) => g.id !== id),
        { id, name: definition.name, catalogueId: saved?.catalogueId ?? entry?.id, documentation: saved?.documentation ?? '', query: GeneratedViewQuerySchema.parse(definition.query), layout: LayoutOptionsSchema.parse(definition.layout) },
      ],
    }));
    if (ok) {
      setPick({ kind: 'saved', id });
      setLayoutOverride({});
      toast('Saved the view definition. It is resolved against the current model each time it is shown.', 'success');
    }
  };

  const createEditable = () => {
    if ('error' in definition) return;
    const viewId = createId('view');
    const m = materializeView(project, { ...definition, name: `${definition.name} (generated)` }, viewId);
    const view = { ...m.view, viewpoint: `enterarch:${saved?.catalogueId ?? entry?.id ?? 'generated'}`, documentation: `Created from the EnterArch generated view “${definition.name}”. Later model changes are not applied to this copy.` };
    if (commit('Create view from generated view', (p) => ({ ...p, views: [...p.views, view] }))) {
      setActiveView(view.id);
      navigate('/modeler');
    }
  };

  const families = [...new Set(VIEW_CATALOGUE.map((e) => e.family))];

  return (
    <div className="explorer explorer--catalogue">
      <nav className="card explorer__catalogue" aria-label="View catalogue">
        {project.generatedViews.length > 0 && (
          <div className="explorer__family">
            <h4>Saved in this project</h4>
            <ul className="row-list">
              {project.generatedViews.map((g) => (
                <li key={g.id}>
                  <button type="button" className={`row row--interactive${pick.kind === 'saved' && pick.id === g.id ? ' row--selected' : ''}`} aria-pressed={pick.kind === 'saved' && pick.id === g.id} onClick={() => choose({ kind: 'saved', id: g.id })}>
                    <span className="row__label">{g.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {families.map((f) => (
          <div key={f} className="explorer__family">
            <h4>{FAMILY_LABELS[f]}</h4>
            <ul className="row-list">
              {VIEW_CATALOGUE.filter((e) => e.family === f).map((e) => (
                <li key={e.id}>
                  <button type="button" className={`row row--interactive${pick.kind === 'catalogue' && pick.id === e.id ? ' row--selected' : ''}`} aria-pressed={pick.kind === 'catalogue' && pick.id === e.id} onClick={() => choose({ kind: 'catalogue', id: e.id })} title={e.purpose}>
                    <span className="row__label">{e.name}</span>
                    {e.needs && <span className="row__meta">{e.needs === 'focus' ? 'needs focus' : 'needs state'}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="hint">{OFFICIAL_VIEWPOINTS_NOTE}</p>
      </nav>

      <div className="stack" style={{ minWidth: 0 }}>
        <section className="card">
          <div className="card__title">
            <div>
              <h3 style={{ margin: 0 }}>{saved?.name ?? entry?.name}</h3>
              <p className="muted" style={{ margin: '4px 0 0' }}>{saved ? 'Saved definition (query and layout), resolved against the current model.' : entry?.purpose}</p>
            </div>
            <span className="badge" title="Source and review status">
              EnterArch-generated · {entry?.status ?? 'provisional'}
            </span>
          </div>
          <div className="field-row">
            {needs === 'focus' && (
              <>
                <ElementPicker project={project} id="gv-focus" label="Focus elements" value={focusIds} onChange={setFocusIds} />
                <div className="field">
                  <label htmlFor="gv-depth">Depth</label>
                  <input id="gv-depth" className="input num" type="number" min={0} max={10} value={focusDepth ?? 3} onChange={(e) => setDepth(Math.max(0, Math.min(10, Number(e.target.value) || 0)))} />
                </div>
              </>
            )}
            {needs === 'state' && (
              <div className="field">
                <label htmlFor="gv-state">Architecture state (plateau)</label>
                <select id="gv-state" className="select" value={stateId} onChange={(e) => setStateId(e.target.value)}>
                  <option value="">Choose…</option>
                  {plateauIds.map((id) => (
                    <option key={id} value={id}>
                      {project.elements[id]?.name || id}
                    </option>
                  ))}
                </select>
                {plateauIds.length === 0 && <span className="hint">This model has no plateaus.</span>}
              </div>
            )}
            <div className="field">
              <label htmlFor="gv-layout">Layout</label>
              <select id="gv-layout" className="select" value={layoutKind} onChange={(e) => setLayoutOverride((o) => ({ ...o, kind: e.target.value as LayoutOptions['kind'] }))}>
                {(Object.keys(LAYOUT_LABELS) as LayoutOptions['kind'][]).map((k) => (
                  <option key={k} value={k}>
                    {LAYOUT_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="gv-orient">Orientation</label>
              <select
                id="gv-orient"
                className="select"
                value={('error' in definition ? undefined : definition.layout.orientation) ?? 'vertical'}
                onChange={(e) => setLayoutOverride((o) => ({ ...o, orientation: e.target.value as 'vertical' | 'horizontal' }))}
              >
                <option value="vertical">Vertical</option>
                <option value="horizontal">Horizontal</option>
              </select>
            </div>
          </div>
          <p className="hint">
            {LAYOUT_CONVENTIONS[layoutKind]}
            {entry?.note ? ` ${entry.note}` : ''}
          </p>
          <div className="cluster">
            <button type="button" className="btn btn--sm" onClick={saveDefinition} disabled={'error' in definition}>
              <Save size={14} /> {saved ? 'Update definition' : 'Save definition'}
            </button>
            <button type="button" className="btn btn--sm btn--primary" onClick={createEditable} disabled={'error' in definition || !resolved?.view.nodes.length}>
              <PencilRuler size={14} /> Create editable view
            </button>
            <button type="button" className="btn btn--sm" onClick={() => resolved && exportViewSvg(project, { ...resolved.view, name: 'error' in definition ? 'view' : definition.name }, 'light')} disabled={!resolved?.view.nodes.length}>
              <Download size={14} /> SVG
            </button>
            {saved && (
              <button
                type="button"
                className="btn btn--sm btn--ghost btn--danger"
                onClick={() => {
                  if (commit('Delete generated view', (p) => ({ ...p, generatedViews: p.generatedViews.filter((g) => g.id !== saved.id) }))) choose({ kind: 'catalogue', id: saved.catalogueId ?? 'domain-overview' });
                }}
              >
                <Trash2 size={14} /> Delete definition
              </button>
            )}
          </div>
        </section>

        {'error' in definition ? (
          <div className="callout">
            <Info aria-hidden="true" />
            <div>{definition.error}</div>
          </div>
        ) : (
          resolved && (
            <section className="card" aria-label="Generated view">
              <div className="cluster" style={{ marginBottom: 8 }}>
                <span className="num">
                  {resolved.query.elementIds.length} elements · {resolved.query.relationshipIds.length} relationships
                </span>
                <span className="hint">
                  {counts.match} matched{counts.focus ? ` · ${counts.focus} focus` : ''}
                  {counts.expand ? ` · ${counts.expand} by expansion` : ''}
                  {counts.junction ? ` · ${counts.junction} junctions` : ''}
                </span>
              </div>
              {(resolved.query.warnings.length > 0 || resolved.query.unknownIds.length > 0) && (
                <div className="callout callout--warning" style={{ marginBottom: 8 }}>
                  <TriangleAlert aria-hidden="true" />
                  <div>
                    {resolved.query.warnings.map((w) => (
                      <div key={w}>{w}</div>
                    ))}
                    {resolved.query.unknownIds.length > 0 && <div>Ignored ids that are not in the model: {resolved.query.unknownIds.join(', ')}.</div>}
                  </div>
                </div>
              )}
              {resolved.view.nodes.length === 0 ? (
                <p className="muted">No elements match this view in the current model.</p>
              ) : (
                <div className="diagram-frame diagram-frame--tall">
                  <ViewDiagram
                    naturalSize
                    project={project}
                    view={resolved.view}
                    theme={theme}
                    selectedConceptIds={new Set(selection)}
                    onSelectConcept={(id, additive) => select(additive ? [...new Set([...selection, id])] : [id], 'explorer')}
                    underlay={resolved.layout.bands.length ? <BandUnderlay bands={resolved.layout.bands} /> : undefined}
                    extendBounds={resolved.layout.bands.map((b) => b.box)}
                  />
                </div>
              )}
            </section>
          )
        )}
      </div>
      <Evidence project={project} ids={resolved?.query.elementIds ?? []} title="In this view" empty="Nothing to list." />
    </div>
  );
}
