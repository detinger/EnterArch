import { lazy, Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { Shell } from './shell/Shell.tsx';
import { OverviewPage } from './pages/Overview.tsx';
import { ProjectsPage } from './pages/Projects.tsx';
import { ModelerPage } from './modeler/Modeler.tsx';
import { AnalyzePage } from './pages/Analyze.tsx';
import { LearnPage } from './pages/Learn.tsx';
import { ChallengesPage } from './pages/Challenges.tsx';

/** Old /results/:runId deep links open the run under the Simulation tab. */
function ResultsRunRedirect() {
  const { runId } = useParams();
  return <Navigate to={`/analyze?tab=simulation${runId ? `&run=${runId}` : ''}`} replace />;
}

// Publish carries the offline viewer template (~430 KB), Reference the full rule matrix and Examples the
// industry case studies: load on demand.
const ExamplesPage = lazy(() => import('./pages/Examples.tsx').then((m) => ({ default: m.ExamplesPage })));
const PublishPage = lazy(() => import('./pages/Publish.tsx').then((m) => ({ default: m.PublishPage })));
const ExplorerPage = lazy(() => import('./pages/Explorer.tsx').then((m) => ({ default: m.ExplorerPage })));
const ReferencePage = lazy(() => import('./pages/Reference.tsx').then((m) => ({ default: m.ReferencePage })));

function Loading() {
  return (
    <div className="page" role="status">
      <p className="muted">Loading…</p>
    </div>
  );
}

export function App() {
  return (
    <HashRouter>
      <Shell>
        <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/modeler" element={<ModelerPage />} />
          <Route path="/views" element={<ExplorerPage />} />
          <Route path="/analyze" element={<AnalyzePage />} />
          <Route path="/analysis" element={<Navigate to="/analyze?tab=analysis" replace />} />
          <Route path="/simulation" element={<Navigate to="/analyze?tab=simulation" replace />} />
          <Route path="/results" element={<Navigate to="/analyze?tab=simulation" replace />} />
          <Route path="/results/:runId" element={<ResultsRunRedirect />} />
          <Route path="/publish" element={<PublishPage />} />
          <Route path="/learn" element={<LearnPage />} />
          <Route path="/learn/:lessonId" element={<LearnPage />} />
          <Route path="/examples" element={<ExamplesPage />} />
          <Route path="/challenges" element={<ChallengesPage />} />
          <Route path="/reference" element={<ReferencePage />} />
          <Route path="*" element={<OverviewPage />} />
        </Routes>
        </Suspense>
      </Shell>
    </HashRouter>
  );
}
