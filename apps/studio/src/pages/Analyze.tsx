import { useSearchParams } from 'react-router-dom';
import type { KeyboardEvent } from 'react';
import type { Project } from '@enterarch/archimate-core';
import { NeedsProject, PageHeader } from './common.tsx';
import { AnalysisView } from './Analysis.tsx';
import { SimulationView } from './Simulation.tsx';

const TABS = [
  { id: 'analysis', label: 'Analysis' },
  { id: 'simulation', label: 'Simulation' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function AnalyzePage() {
  return <NeedsProject>{(p) => <Analyze project={p} />}</NeedsProject>;
}

function Analyze({ project }: { project: Project }) {
  const [params, setParams] = useSearchParams();
  const tab: TabId = params.get('tab') === 'simulation' ? 'simulation' : 'analysis';
  const openRunId = params.get('run') ?? undefined;
  const go = (id: TabId) =>
    setParams(
      (p) => {
        p.set('tab', id);
        if (id !== 'simulation') p.delete('run');
        return p;
      },
      { replace: true },
    );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const t = TABS[(next + TABS.length) % TABS.length];
    go(t.id);
    document.getElementById(`analyze-tab-${t.id}`)?.focus();
  };

  return (
    <div className="page page--wide">
      <PageHeader
        title="Analyze"
        description="Static impact and dependency analysis, and dynamic simulation runs. Analysis never changes the model; every simulation run uses an immutable snapshot."
      />
      <div className="tabs" role="tablist" aria-label="Analyze" style={{ marginBottom: 16 }} onKeyDown={onKeyDown}>
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`analyze-tab-${t.id}`}
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === t.id}
            aria-controls="analyze-panel"
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => go(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="analyze-panel" role="tabpanel" aria-labelledby={`analyze-tab-${tab}`}>
        {tab === 'analysis' ? <AnalysisView project={project} /> : <SimulationView project={project} openRunId={openRunId} />}
      </div>
    </div>
  );
}
