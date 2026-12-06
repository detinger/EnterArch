import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FileOutput, LayoutGrid, Network, Shapes, Trash2, Upload } from 'lucide-react';
import { AboutNotice, PrereleaseNotice } from '../shell/Shell.tsx';
import { useStudio } from '../state/store.ts';
import { Dialog } from '../components/Overlay.tsx';
import { openExample } from './common.tsx';

const STEPS = [
  { to: '/projects', icon: Upload, title: 'Create or import', text: 'Start a project or stage a HEXarch file. Imports are validated before they are committed.' },
  { to: '/modeler', icon: Shapes, title: 'Model with guidance', text: 'Add elements and connect them. Only permitted relationships are offered, each with its rule.' },
  { to: '/views', icon: LayoutGrid, title: 'Explore across views', text: 'Domain × aspect, relationship matrix and coverage, with selection synchronized everywhere.' },
  { to: '/analyze', icon: Network, title: 'Analyse and simulate', text: 'Directional reachability and impact with explicit traversal conventions, plus deterministic simulation runs with a full event trace.' },
  { to: '/publish', icon: FileOutput, title: 'Publish', text: 'One offline HTML file with the full model, views and an interactive viewer.' },
];

export function OverviewPage() {
  const projects = useStudio((s) => s.projects);
  const open = useStudio((s) => s.openProject);
  const resetAll = useStudio((s) => s.resetAll);
  const navigate = useNavigate();
  const [confirmReset, setConfirmReset] = useState(false);
  return (
    <div className="page">
      <section className="hero">
        <div>
          <div className="eyebrow">Enterprise Architecture Studio · pre-release</div>
          <h1 className="hero__title">Model complexity. Design clarity.</h1>
          <p className="hero__text">
            An interactive modeling and learning environment for ArchiMate® 4: one architecture repository, explored through synchronized views, tested
            with explicit scenarios, and published as a single offline HTML file.
          </p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn--primary"
              onClick={async () => {
                if (await openExample('campus-outage')) navigate('/modeler');
              }}
            >
              Open the campus outage example
            </button>
            <Link className="btn" to="/projects">
              New project
            </Link>
          </div>
        </div>
        <PrereleaseNotice />
      </section>

      <h2>Workflow</h2>
      <div className="card-grid" style={{ marginBottom: 28 }}>
        {STEPS.map((s, i) => (
          <Link key={s.to} to={s.to} className="card card--link">
            <div className="card__title">
              <h3>
                <span className="step-num">{i + 1}</span> {s.title}
              </h3>
              <s.icon size={18} aria-hidden="true" className="subtle" />
            </div>
            <p className="muted" style={{ margin: 0 }}>
              {s.text}
            </p>
          </Link>
        ))}
      </div>

      <h2>Recent projects</h2>
      {projects.length === 0 ? (
        <p className="muted">No projects yet. Start from the example above or create one.</p>
      ) : (
        <ul className="row-list card" style={{ padding: 6 }}>
          {projects.slice(0, 6).map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="row row--interactive"
                onClick={async () => {
                  if (await open(p.id)) navigate('/modeler');
                }}
              >
                <span className="row__label">{p.name}</span>
                <span className="row__meta num">
                  {p.elementCount} elements · {p.viewCount} views · rev {p.revision} · {new Date(p.updatedAt).toLocaleString()}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <h2>Start clean</h2>
      <div className="card">
        <div className="card__title">
          <div>
            <h3 style={{ margin: 0 }}>Reset this browser</h3>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Remove every project, revision history, simulation run and saved lesson progress stored here. Appearance settings are kept.
            </p>
          </div>
          <button type="button" className="btn btn--danger" onClick={() => setConfirmReset(true)}>
            <Trash2 size={16} /> Delete everything
          </button>
        </div>
      </div>

      <AboutNotice />

      {confirmReset && (
        <Dialog
          title="Delete everything?"
          size="sm"
          onClose={() => setConfirmReset(false)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setConfirmReset(false)} data-autofocus>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--danger"
                onClick={async () => {
                  await resetAll();
                  setConfirmReset(false);
                  location.reload();
                }}
              >
                Delete everything
              </button>
            </>
          }
        >
          <p>
            This permanently deletes {projects.length === 0 ? 'all' : `all ${projects.length}`} project{projects.length === 1 ? '' : 's'} (with revision history and simulation runs) and your saved lesson progress from this browser. This cannot be undone — export a backup first if you may need anything.
          </p>
        </Dialog>
      )}
    </div>
  );
}
