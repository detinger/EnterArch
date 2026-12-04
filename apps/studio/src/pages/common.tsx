import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FolderOpen } from 'lucide-react';
import { deleteFromModel, type Project } from '@enterarch/archimate-core';
import type { ImpactScenarioParams } from '@enterarch/simulation';
import { useStudio } from '../state/store.ts';

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="page-header">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </div>
  );
}

export function NeedsProject({ children }: { children: (project: Project) => ReactNode }) {
  const project = useStudio((s) => s.history?.present ?? null);
  if (!project) {
    return (
      <div className="page">
        <div className="empty">
          <FolderOpen aria-hidden="true" />
          <h3>No project open</h3>
          <p>This workspace page works on the open project.</p>
          <div className="cluster" style={{ justifyContent: 'center' }}>
            <Link className="btn btn--primary" to="/projects">
              Open a project
            </Link>
            <Link className="btn" to="/examples">
              Start from an example
            </Link>
          </div>
        </div>
      </div>
    );
  }
  return <>{children(project)}</>;
}

/** Open an independent copy of an example, including its scenario overlay. The examples load on demand (the case studies are large). */
export async function openExample(id: string, variant: 'completed' | 'starter' = 'completed'): Promise<string | null> {
  const { EXAMPLES } = await import('../examples/examples.ts');
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex?.build) return null;
  let p = ex.build();
  if (variant === 'starter') {
    const tech = Object.values(p.elements)
      .filter((e) => ['technology'].includes(e.domainContext ?? '') || ['node', 'device', 'system-software', 'communication-network', 'artifact', 'facility', 'equipment'].includes(e.type))
      .map((e) => e.id);
    p = { ...deleteFromModel(p, tech), name: `${ex.title} — starter`, id: `${p.id}-starter` };
  }
  if (ex.scenarios.length) {
    p = {
      ...p,
      scenarios: ex.scenarios.map((s) => ({
        id: s.id,
        name: s.name,
        type: s.spec.mode,
        parameters: s.spec.params as unknown as Record<string, unknown>,
        createdAt: p.createdAt,
      })),
    };
  }
  return useStudio.getState().adoptProject(p);
}

export function scenarioParams(p: Project, scenarioId?: string): { name: string; params: ImpactScenarioParams } | null {
  const s = scenarioId ? p.scenarios.find((x) => x.id === scenarioId) : p.scenarios[0];
  if (!s) return null;
  return { name: s.name, params: s.parameters as unknown as ImpactScenarioParams };
}

/** Views of `project` that show any of `conceptIds` (as an occurrence or a connection). */
export function viewsShowing(project: Project, conceptIds: string[]): Project['views'] {
  const ids = new Set(conceptIds);
  return project.views.filter((v) => v.nodes.some((n) => ids.has(n.conceptId)) || v.connections.some((c) => ids.has(c.relationshipId)));
}

/**
 * Drill-through to the Modeler (PLAN.md 2.7, 2.8): select the concepts, switch to a view that
 * shows them (the active one if it does) and frame them on arrival.
 */
export function useRevealInModeler(): (conceptIds: string[]) => void {
  const navigate = useNavigate();
  return (conceptIds) => {
    const st = useStudio.getState();
    const p = st.history?.present;
    if (!p || conceptIds.length === 0) return;
    const showing = viewsShowing(p, conceptIds);
    const view = showing.find((v) => v.id === st.activeViewId) ?? showing[0];
    st.select(conceptIds, 'reveal');
    if (view) st.setActiveView(view.id);
    else st.toast('Not shown in any view yet. It is selected; add it to a view from the palette’s Model tab.', 'info');
    navigate('/modeler');
  };
}
