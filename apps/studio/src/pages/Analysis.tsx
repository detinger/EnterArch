import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Info, Play } from 'lucide-react';
import { JUNCTION_TYPE, typeLabel, type Project, type RelationshipType } from '@enterarch/archimate-core';
import { POLICIES, candidateBottlenecks, getPolicy, orphans, reach, type Reached, type ReachResult } from '@enterarch/analysis';
import { ViewDiagram } from '@enterarch/archimate-renderer';
import { useStudio } from '../state/store.ts';
import { downloadText, toCsv, useNotationTheme } from '../lib/util.ts';
import { NeedsProject, PageHeader, useRevealInModeler } from './common.tsx';
import { DataTable } from '../components/DataTable.tsx';

const REL_TYPES: RelationshipType[] = ['composition', 'aggregation', 'assignment', 'realization', 'serving', 'access', 'influence', 'triggering', 'flow', 'specialization', 'association'];

export function AnalysisPage() {
  return <NeedsProject>{(p) => <Analysis project={p} />}</NeedsProject>;
}

export function ElementPicker({ project, value, onChange, label, id, types, hint }: { project: Project; value: string[]; onChange: (ids: string[]) => void; label: string; id: string; /** Only offer these element types. */ types?: readonly string[]; hint?: string }) {
  const [q, setQ] = useState('');
  const options = Object.values(project.elements)
    .filter((e) => e.type !== JUNCTION_TYPE && (!types || types.includes(e.type)))
    .filter((e) => !q || `${e.name} ${e.id}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="cluster" style={{ gap: 4 }}>
        {value.map((v) => (
          <button key={v} type="button" className="chip" aria-pressed="true" onClick={() => onChange(value.filter((x) => x !== v))} title="Remove">
            {project.elements[v]?.name ?? v} ×
          </button>
        ))}
      </div>
      <input id={id} className="input input--sm" placeholder="Filter elements…" value={q} onChange={(e) => setQ(e.target.value)} />
      {hint && <span className="hint">{hint}</span>}
      <select
        className="select"
        size={6}
        aria-label={`${label}: choose to add`}
        value=""
        onChange={(e) => {
          if (e.target.value && !value.includes(e.target.value)) onChange([...value, e.target.value]);
        }}
      >
        {options.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name || '(unnamed)'} — {typeLabel(project.edition, e.type)}
          </option>
        ))}
      </select>
    </div>
  );
}

function Analysis({ project }: { project: Project }) {
  const selection = useStudio((s) => s.selection.conceptIds);
  const select = useStudio((s) => s.select);
  const theme = useNotationTheme();
  const navigate = useNavigate();
  const reveal = useRevealInModeler();
  const [seeds, setSeeds] = useState<string[]>(() => selection.filter((id) => project.elements[id]));
  const [direction, setDirection] = useState<'downstream' | 'upstream'>('downstream');
  const [policyId, setPolicyId] = useState(POLICIES[0].id);
  const [maxDepth, setMaxDepth] = useState<string>('');
  const [types, setTypes] = useState<RelationshipType[]>([]);
  const [result, setResult] = useState<ReachResult | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const policy = getPolicy(policyId)!;
  const bottlenecks = useMemo(() => candidateBottlenecks(project, 5), [project]);
  const orphanIds = useMemo(() => orphans(project), [project]);
  const view = project.views.find((v) => v.id === project.workspace.lastViewId) ?? project.views[0];

  const run = () => {
    setResult(reach(project, { seeds, policy, direction, maxDepth: maxDepth ? Number(maxDepth) : null, relationshipTypes: types.length ? types : undefined }));
    setFocus(null);
  };
  const nm = (id: string) => project.elements[id]?.name || id;
  const focused = result?.reached.find((r) => r.elementId === focus);
  const overlay = useMemo(() => {
    const m = new Map<string, { color: string; label?: string }>();
    if (!result) return m;
    for (const s of result.seeds) m.set(s, { color: 'var(--accent)', label: 'seed' });
    for (const r of result.reached) m.set(r.elementId, { color: 'var(--chart-1)', label: `d${r.depth}` });
    if (focused) for (const step of focused.path) m.set(step.relationshipId, { color: 'var(--chart-1)' });
    return m;
  }, [result, focused]);

  return (
    <div className="page page--wide">
      <PageHeader title="Analysis" description="Directional reachability and impact. Traversal conventions are explicit; analysis never adds relationships to the model." />
      <div className="split">
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <h3>Impact and dependency</h3>
          <ElementPicker project={project} value={seeds} onChange={setSeeds} label="Start from (seeds)" id="an-seeds" />
          <div className="field">
            <span className="field__label">Direction</span>
            <div className="cluster" role="group" aria-label="Direction">
              <button type="button" className="btn btn--sm" aria-pressed={direction === 'downstream'} onClick={() => setDirection('downstream')}>
                Downstream: what is affected
              </button>
              <button type="button" className="btn btn--sm" aria-pressed={direction === 'upstream'} onClick={() => setDirection('upstream')}>
                Upstream: what it depends on
              </button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="an-policy">Traversal policy</label>
            <select id="an-policy" className="select" value={policyId} onChange={(e) => setPolicyId(e.target.value)}>
              {POLICIES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <span className="hint">{policy.description}</span>
          </div>
          <details className="field">
            <summary className="field__label">Direction per relationship type</summary>
            <table className="table table--compact">
              <tbody>
                {REL_TYPES.map((t) => (
                  <tr key={t}>
                    <td>{typeLabel(project.edition, t)}</td>
                    <td>{t === 'access' ? Object.entries(policy.accessByMode).map(([m, d]) => `${m}: ${d}`).join(', ') : policy.byType[t]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          <div className="field">
            <label htmlFor="an-depth">Maximum depth (blank = unlimited)</label>
            <input id="an-depth" className="input" type="number" min={1} value={maxDepth} onChange={(e) => setMaxDepth(e.target.value)} />
          </div>
          <div className="field">
            <span className="field__label">Only these relationship types (none = all in policy)</span>
            <div className="cluster" style={{ gap: 4 }}>
              {REL_TYPES.map((t) => (
                <button key={t} type="button" className="chip" aria-pressed={types.includes(t)} onClick={() => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t])}>
                  {typeLabel(project.edition, t)}
                </button>
              ))}
            </div>
          </div>
          <button type="submit" className="btn btn--primary" disabled={seeds.length === 0}>
            <Play size={16} /> Run analysis
          </button>
        </form>

        <div className="stack">
          {!result ? (
            <div className="card empty">
              <h3>No analysis yet</h3>
              <p>Choose one or more seeds and run the analysis. Selected elements in other views are used as seeds by default.</p>
            </div>
          ) : (
            <>
              <div className="kpi-grid">
                <div className="kpi">
                  <div className="kpi__label">Reached elements</div>
                  <div className="kpi__value">{result.reached.length}</div>
                  <div className="kpi__detail">excluding seeds and junctions</div>
                </div>
                <div className="kpi">
                  <div className="kpi__label">Maximum depth</div>
                  <div className="kpi__value">{Math.max(0, ...result.reached.map((r) => r.depth))}</div>
                  <div className="kpi__detail">relationships from nearest seed</div>
                </div>
                <div className="kpi">
                  <div className="kpi__label">Cycles</div>
                  <div className="kpi__value">{result.cycles.length}</div>
                  <div className="kpi__detail">{result.cyclesTruncated ? 'listing truncated' : 'in reached subgraph'}</div>
                </div>
                <div className="kpi">
                  <div className="kpi__label">Depth cutoff</div>
                  <div className="kpi__value">{result.cutoff ? 'Yes' : 'No'}</div>
                  <div className="kpi__detail">{result.cutoff ? 'more elements lie beyond the limit' : 'traversal complete'}</div>
                </div>
              </div>
              {(result.unknownSeeds.length > 0 || result.skippedRelationships.length > 0) && (
                <div className="callout callout--warning">
                  <Info aria-hidden="true" />
                  <div>
                    {result.unknownSeeds.length > 0 && <div>Unknown seeds ignored: {result.unknownSeeds.join(', ')}.</div>}
                    {result.skippedRelationships.length > 0 && <div>{result.skippedRelationships.length} relationship(s) to relationships were not traversed.</div>}
                  </div>
                </div>
              )}
              <section className="card">
                <div className="card__title">
                  <h3>Reached elements</h3>
                  <div className="cluster">
                    <button type="button" className="btn btn--sm" onClick={() => select(result.reached.map((r) => r.elementId), 'analysis')}>
                      Select all
                    </button>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() =>
                        downloadText(
                          'analysis-reach.csv',
                          toCsv([
                            ['# policy', result.policyId],
                            ['# direction', result.direction],
                            ['# seeds', result.seeds.join(' ')],
                            ['element_id', 'name', 'type', 'depth', 'seed', 'path'],
                            ...result.reached.map((r) => [r.elementId, nm(r.elementId), project.elements[r.elementId]?.type, r.depth, r.seed, r.path.map((s) => `${nm(s.from)} -${s.relationshipType}-> ${nm(s.to)}`).join(' | ')]),
                          ]),
                          'text/csv',
                        )
                      }
                    >
                      CSV
                    </button>
                  </div>
                </div>
                <DataTable<Reached>
                  caption="Reached elements"
                  rows={result.reached}
                  rowKey={(r) => r.elementId}
                  activeKey={focus}
                  onRowActivate={(r) => (setFocus(r.elementId), select([r.elementId, ...r.path.map((p) => p.relationshipId)], 'analysis'))}
                  maxHeight={360}
                  columns={[
                    { id: 'name', header: 'Element', value: (r) => nm(r.elementId) },
                    { id: 'type', header: 'Type', value: (r) => typeLabel(project.edition, project.elements[r.elementId]?.type ?? '') },
                    { id: 'depth', header: 'Depth', value: (r) => r.depth, numeric: true },
                    { id: 'path', header: 'Supporting path', value: (r) => r.path.map((st, i) => `${i === 0 ? nm(st.from) : ''} —${typeLabel(project.edition, st.relationshipType).toLowerCase()}→ ${nm(st.to)}`).join(' ') },
                    {
                      id: 'go',
                      header: '',
                      value: () => '',
                      render: (r) => (
                        <button type="button" className="btn btn--sm btn--ghost" aria-label={`Show ${nm(r.elementId)} and its path in the Modeler`} onClick={() => reveal([r.elementId, ...r.path.map((p) => p.relationshipId)])}>
                          Show in Modeler
                        </button>
                      ),
                    },
                  ]}
                />
              </section>
              {view && (
                <section className="card">
                  <div className="card__title">
                    <h3>Overlay on “{view.name}”</h3>
                    <button type="button" className="btn btn--sm" onClick={() => navigate('/modeler')}>
                      Open in Modeler
                    </button>
                  </div>
                  <div className="legend" style={{ marginBottom: 8 }}>
                    <span>
                      <span className="legend__swatch" style={{ background: 'var(--accent)' }} />
                      Seed
                    </span>
                    <span>
                      <span className="legend__swatch" style={{ background: 'var(--chart-1)' }} />
                      Reached (d = depth)
                    </span>
                    <span>Faded: not reached. Overlay is analysis output, not notation.</span>
                  </div>
                  <div className="diagram-frame">
                    <ViewDiagram naturalSize project={project} view={view} theme={theme} overlay={overlay} dimUnhighlighted selectedConceptIds={new Set(selection)} onSelectConcept={(id) => select([id], 'analysis')} />
                  </div>
                </section>
              )}
              {result.cycles.length > 0 && (
                <section className="card">
                  <h3>Cycles</h3>
                  <ul className="compact-list">
                    {result.cycles.slice(0, 20).map((c, i) => (
                      <li key={i}>{[...c, c[0]].map(nm).join(' → ')}</li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
          <div className="grid-2">
            <section className="card">
              <h3>Candidate bottlenecks</h3>
              <p className="hint">Elements whose failure reaches the most others under {POLICIES[0].name}. A heuristic for review, not a finding.</p>
              <ol className="compact-list">
                {bottlenecks.map((b) => (
                  <li key={b.elementId}>
                    <button type="button" className="link-btn" onClick={() => select([b.elementId], 'analysis')}>
                      {nm(b.elementId)}
                    </button>{' '}
                    <span className="hint">{b.reason}</span>
                  </li>
                ))}
                {bottlenecks.length === 0 && <li className="hint">No element reaches others yet.</li>}
              </ol>
            </section>
            <section className="card">
              <h3>Orphans ({orphanIds.length})</h3>
              <p className="hint">Elements with no relationships (groupings excluded).</p>
              <ul className="compact-list">
                {orphanIds.slice(0, 20).map((id) => (
                  <li key={id}>
                    <button type="button" className="link-btn" onClick={() => select([id], 'analysis')}>
                      {nm(id)}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
