import { useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Project } from '@enterarch/archimate-core';
import { NeedsProject, PageHeader } from '../common.tsx';
import { GeneratedViews } from './GeneratedViews.tsx';
import { DomainView } from './DomainView.tsx';
import { Coverage, DomainAspect, MetricHeatmap } from './Dimension.tsx';
import { RelationshipMatrixTab } from './Matrix.tsx';
import { States } from './States.tsx';

const TABS = [
  { id: 'views', label: 'Generated views' },
  { id: 'domains', label: 'Domains' },
  { id: 'aspects', label: 'Domain × aspect' },
  { id: 'heatmap', label: 'Heatmap' },
  { id: 'matrix', label: 'Relationship matrix' },
  { id: 'states', label: 'Architecture states' },
  { id: 'coverage', label: 'Coverage' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function ExplorerPage() {
  return <NeedsProject>{(p) => <Explorer project={p} />}</NeedsProject>;
}

function Explorer({ project }: { project: Project }) {
  const [params, setParams] = useSearchParams();
  const tab: TabId = TABS.some((t) => t.id === params.get('tab')) ? (params.get('tab') as TabId) : 'views';
  const [viewsInit, setViewsInit] = useState<{ key: number; entryId?: string; stateId?: string }>({ key: 0 });
  const go = (id: TabId) => setParams((p) => (p.set('tab', id), p), { replace: true });

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const t = TABS[(next + TABS.length) % TABS.length];
    go(t.id);
    document.getElementById(`explorer-tab-${t.id}`)?.focus();
  };

  return (
    <div className="page page--wide">
      <PageHeader
        title="Architecture Explorer"
        description="Generated views, domain and aspect projections, heatmaps, relationship matrices and state comparison. Selecting an element here selects it in the Modeler, Inspector and Analysis."
      />
      <div className="tabs" role="tablist" aria-label="Explorer views" style={{ marginBottom: 16 }} onKeyDown={onKeyDown}>
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`explorer-tab-${t.id}`}
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === t.id}
            aria-controls="explorer-panel"
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => go(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="explorer-panel" role="tabpanel" aria-labelledby={`explorer-tab-${tab}`}>
        {tab === 'views' && <GeneratedViews key={viewsInit.key} project={project} initial={viewsInit} />}
        {tab === 'domains' && <DomainView project={project} />}
        {tab === 'aspects' && <DomainAspect project={project} />}
        {tab === 'heatmap' && <MetricHeatmap project={project} />}
        {tab === 'matrix' && <RelationshipMatrixTab project={project} />}
        {tab === 'states' && (
          <States
            project={project}
            onShowState={(stateId) => {
              setViewsInit((v) => ({ key: v.key + 1, entryId: 'architecture-state', stateId }));
              go('views');
            }}
          />
        )}
        {tab === 'coverage' && <Coverage project={project} />}
      </div>
    </div>
  );
}
