import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, FileDown, Pencil, Play } from 'lucide-react';
import type { Project } from '@enterarch/archimate-core';
import { ViewDiagram } from '@enterarch/archimate-renderer';
import { MODE_LABELS } from '@enterarch/simulation';
import { EXAMPLES, type ExampleDef } from '../examples/examples.ts';
import { useNotationTheme } from '../lib/util.ts';
import { useStudio } from '../state/store.ts';
import { openExample, PageHeader } from './common.tsx';

/** Example projects are immutable and deterministic, so each is built once per session for its preview. */
const previews = new Map<string, Project>();
function preview(ex: ExampleDef): Project | null {
  if (!ex.build) return null;
  let p = previews.get(ex.id);
  if (!p) previews.set(ex.id, (p = ex.build()));
  return p;
}

export function ExamplesPage() {
  const guided = EXAMPLES.filter((e) => e.kind === 'guided');
  const caseStudies = EXAMPLES.filter((e) => e.kind === 'case-study');
  return (
    <div className="page page--wide">
      <PageHeader
        title="Examples"
        description="Original projects. Each one opens as your own copy, so the example itself never changes."
      />
      <section aria-labelledby="examples-guided" className="examples-section">
        <h2 id="examples-guided">Guided examples</h2>
        <p className="muted">Small models with one view and one scenario each, one per simulation mode.</p>
        <div className="card-grid">
          {guided.map((ex) => (
            <ExampleCard key={ex.id} ex={ex} />
          ))}
        </div>
      </section>
      <section aria-labelledby="examples-case-studies" className="examples-section">
        <h2 id="examples-case-studies">Industry case studies</h2>
        <p className="muted">
          IT-industry models of a realistic size: every domain from motivation to implementation, several views, saved generated views and several
          scenarios with expected outcomes. Figures are synthetic.
        </p>
        <div className="card-grid card-grid--wide">
          {caseStudies.map((ex) => (
            <ExampleCard key={ex.id} ex={ex} />
          ))}
        </div>
      </section>
    </div>
  );
}

function ExampleCard({ ex }: { ex: ExampleDef }) {
  const navigate = useNavigate();
  const theme = useNotationTheme();
  const toast = useStudio((s) => s.toast);
  const project = useMemo(() => preview(ex), [ex]);
  const available = ex.status === 'available' && project;
  const modes = [...new Set(ex.scenarios.map((s) => s.spec.mode))];

  const open = async (variant: 'completed' | 'starter', to: string) => {
    const id = await openExample(ex.id, variant);
    if (!id) {
      toast('This example could not be opened.', 'error');
      return;
    }
    navigate(to);
  };

  return (
    <article className="preview-card" aria-labelledby={`ex-${ex.id}`}>
      <div className="preview-card__media example-preview">
        {available ? <ViewDiagram project={project} view={project.views[0]} theme={theme} /> : <span className="subtle">Planned</span>}
      </div>
      <div className="preview-card__body">
        <div className="cluster" style={{ justifyContent: 'space-between' }}>
          <span className="cluster" style={{ gap: 4 }}>
            {modes.map((m) => (
              <span key={m} className="badge">
                {MODE_LABELS[m]}
              </span>
            ))}
          </span>
          <span className={`badge${available ? ' badge--success' : ''}`}>{available ? 'Available' : 'Planned'}</span>
        </div>
        <h3 id={`ex-${ex.id}`}>{ex.title}</h3>
        {available && ex.kind === 'case-study' && (
          <p className="hint">
            {Object.keys(project.elements).length} elements · {Object.keys(project.relationships).length} relationships · {project.views.length} views ·{' '}
            {project.generatedViews.length} generated views · {ex.scenarios.length} scenarios
          </p>
        )}
        <p className="muted">{ex.brief}</p>
        {ex.objectives.length > 0 && (
          <ul className="compact-list">
            {ex.objectives.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        )}
        {available && ex.scenarios.length === 1 && <p className="hint">Expected outcome: {ex.scenarios[0].expected}</p>}
        {available && ex.scenarios.length > 1 && (
          <details className="example-scenarios">
            <summary>Scenarios and expected outcomes</summary>
            <dl>
              {ex.scenarios.map((s) => (
                <div key={s.id}>
                  <dt>
                    {s.name} <span className="subtle">({MODE_LABELS[s.spec.mode]})</span>
                  </dt>
                  <dd className="hint">{s.expected}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}
        {available ? (
          <div className="cluster" style={{ marginTop: 8 }}>
            <button type="button" className="btn btn--sm btn--primary" onClick={() => void open('starter', '/modeler')}>
              <Pencil size={14} /> Open starter
            </button>
            <button type="button" className="btn btn--sm" onClick={() => void open('completed', '/modeler')}>
              <BookOpen size={14} /> View completed
            </button>
            {ex.scenarios.length > 0 && (
              <button type="button" className="btn btn--sm" onClick={() => void open('completed', '/analyze?tab=simulation')}>
                <Play size={14} /> {ex.scenarios.length > 1 ? 'Run scenarios' : 'Run scenario'}
              </button>
            )}
            <button type="button" className="btn btn--sm" onClick={() => void open('completed', '/publish')}>
              <FileDown size={14} /> Publish HTML
            </button>
          </div>
        ) : (
          <p className="hint">This example is not built yet. It is listed so the planned scope is visible.</p>
        )}
      </div>
    </article>
  );
}
