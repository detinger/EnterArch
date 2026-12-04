import { Link, useNavigate } from 'react-router-dom';
import { Activity, FileOutput, LayoutGrid, Network, Shapes, Upload } from 'lucide-react';
import { AboutNotice, PrereleaseNotice } from '../shell/Shell.tsx';
import { useStudio } from '../state/store.ts';
import { openExample } from './common.tsx';

const STEPS = [
  { to: '/projects', icon: Upload, title: 'Create or import', text: 'Start a project or stage an EnterArch file. Imports are validated before they are committed.' },
  { to: '/modeler', icon: Shapes, title: 'Model with guidance', text: 'Add elements and connect them. Only permitted relationships are offered, each with its rule.' },
  { to: '/views', icon: LayoutGrid, title: 'Explore across views', text: 'Domain × aspect, relationship matrix and coverage, with selection synchronized everywhere.' },
  { to: '/analysis', icon: Network, title: 'Analyse', text: 'Directional reachability and impact with explicit traversal conventions and supporting paths.' },
  { to: '/simulation', icon: Activity, title: 'Simulate', text: 'Deterministic impact propagation with seeds, delays, limits and a full event trace.' },
  { to: '/publish', icon: FileOutput, title: 'Publish', text: 'One offline HTML file with the full model, views and an interactive viewer.' },
];

export function OverviewPage() {
  const projects = useStudio((s) => s.projects);
  const open = useStudio((s) => s.openProject);
  const navigate = useNavigate();
  return (
    <div className="page">
      <section className="hero">
        <div>
          <div className="eyebrow">ArchiMate 4 workspace · pre-release</div>
          <h1 className="hero__title">Model, explore, analyse and publish enterprise architecture</h1>
          <p className="hero__text">
            One architecture repository, explored through synchronized views, tested with explicit scenarios, and published as a single offline HTML file.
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
      <AboutNotice />
    </div>
  );
}
