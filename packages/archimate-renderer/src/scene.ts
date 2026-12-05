import { JUNCTION_TYPE, type Project, type RelationshipTypeId, type View } from '@enterarch/archimate-core';
import { boundsOf, routeConnection, type Box, type Pt } from './geometry.ts';

/**
 * Canonical view projection → scene. The editor, viewer, SVG export, print and
 * thumbnails all draw from this scene, so routing and ordering are identical.
 */

export interface SceneNode {
  occurrenceId: string;
  conceptId: string;
  typeId: string;
  label: string;
  box: Box;
  variant: 'box' | 'icon';
  domainContext?: Project['elements'][string]['domainContext'];
  junctionType?: 'and' | 'or';
  missing: boolean;
}

export interface SceneConnection {
  occurrenceId: string;
  relationshipId: string;
  typeId: RelationshipTypeId;
  sourceOccurrenceId: string;
  targetOccurrenceId: string;
  points: Pt[];
  label: string;
  accessMode?: 'access' | 'read' | 'write' | 'readwrite';
  directed?: boolean;
  influenceStrength?: string;
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
}

export interface Scene {
  viewId: string;
  nodes: SceneNode[];
  connections: SceneConnection[];
  bounds: Box;
}

/** Draw order: groupings first (largest first), then other nodes in view order. */
function drawOrder(nodes: SceneNode[]): SceneNode[] {
  const groups = nodes.filter((n) => n.typeId === 'grouping').sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h);
  return [...groups, ...nodes.filter((n) => n.typeId !== 'grouping')];
}

export function buildScene(project: Project, view: View): Scene {
  const nodes: SceneNode[] = view.nodes.map((occ) => {
    const el = project.elements[occ.conceptId];
    return {
      occurrenceId: occ.id,
      conceptId: occ.conceptId,
      typeId: el?.type ?? 'missing',
      label: el?.name ?? '',
      box: { x: occ.x, y: occ.y, w: occ.w, h: occ.h },
      variant: occ.variant,
      domainContext: el?.domainContext,
      junctionType: el?.junctionType,
      missing: !el,
    };
  });
  const byId = new Map(nodes.map((n) => [n.occurrenceId, n]));
  const connections: SceneConnection[] = [];
  for (const c of view.connections) {
    const rel = project.relationships[c.relationshipId];
    const s = byId.get(c.sourceNodeId);
    const t = byId.get(c.targetNodeId);
    if (!rel || !s || !t) continue;
    const points = routeConnection(s.box, t.box, c.bendpoints, {
      source: s.typeId === JUNCTION_TYPE ? 'circle' : 'rect',
      target: t.typeId === JUNCTION_TYPE ? 'circle' : 'rect',
    });
    connections.push({
      occurrenceId: c.id,
      relationshipId: rel.id,
      typeId: rel.type,
      sourceOccurrenceId: s.occurrenceId,
      targetOccurrenceId: t.occurrenceId,
      points,
      label: rel.name,
      accessMode: rel.accessMode,
      directed: rel.directed,
      influenceStrength: rel.influenceStrength,
      sourceMultiplicity: rel.sourceMultiplicity,
      targetMultiplicity: rel.targetMultiplicity,
    });
  }
  // The domain-band backdrop can reach past the elements (header row, padding), so the view box includes it.
  const boxes = [...nodes.map((n) => n.box), ...(view.bands?.map((band) => band.box) ?? [])];
  return { viewId: view.id, nodes: drawOrder(nodes), connections, bounds: boundsOf(boxes) };
}
