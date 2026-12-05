import type { GeneratedViewQueryInput, LayoutOptionsInput, Project, View, ViewConnection, ViewNode } from '@enterarch/archimate-core';
import { layoutElements, type LayoutResult } from './layout.ts';
import { routeViewConnections } from './route.ts';
import { runQuery, type QueryResult } from './query.ts';

/**
 * Resolve a generated definition into a concrete manual View (not added to the project).
 * Occurrence ids are `${viewId}~${elementId}`, connection ids `${viewId}~${relationshipId}`.
 * Relationships with a hidden end (e.g. collapsed band) are omitted. Nodes follow query
 * order, connections relationship-id order; a connection that would run through another
 * element gets right-angled bendpoints around it (routeViewConnections). When `def`
 * carries `catalogueId` it becomes the view's `viewpoint`; `documentation` is copied.
 */
export function materializeView(
  project: Project,
  def: { name: string; query: GeneratedViewQueryInput; layout: LayoutOptionsInput; catalogueId?: string; documentation?: string },
  viewId: string,
): { view: View; query: QueryResult; layout: LayoutResult } {
  const query = runQuery(project, def.query);
  const layout = layoutElements(project, query.elementIds, query.relationshipIds, def.layout, {
    useDomainContext: def.query.useDomainContext ?? true,
  });
  const nodeId = (elementId: string) => `${viewId}~${elementId}`;
  const nodes: ViewNode[] = query.elementIds.flatMap((id) => {
    const b = layout.boxes[id];
    return b ? [{ id: nodeId(id), conceptId: id, x: b.x, y: b.y, w: b.w, h: b.h, variant: 'box' as const, locked: false }] : [];
  });
  const connections: ViewConnection[] = query.relationshipIds.flatMap((rid) => {
    const r = project.relationships[rid];
    if (!r || !layout.boxes[r.source] || !layout.boxes[r.target]) return [];
    return [{ id: `${viewId}~${rid}`, relationshipId: rid, sourceNodeId: nodeId(r.source), targetNodeId: nodeId(r.target), bendpoints: [] }];
  });
  const draft: View = {
    id: viewId,
    name: def.name,
    kind: 'manual',
    documentation: def.documentation ?? '',
    nodes,
    connections,
    ...(def.catalogueId ? { viewpoint: def.catalogueId } : {}),
    // Freeze the domain-band backdrop onto the view so it survives "Create editable view".
    ...(layout.bands.length ? { bands: layout.bands } : {}),
  };
  const routes = routeViewConnections(project, draft, 'reset');
  const view: View = { ...draft, connections: connections.map((c) => (routes[c.id] ? { ...c, bendpoints: routes[c.id] } : c)) };
  return { view, query, layout };
}
