import { JUNCTION_TYPE, type Project, type RelationshipTypeId, type View } from '@hexarch/archimate-core';
import { boundsOf, polylineMidpoint, routeConnection, type Box, type Pt } from './geometry.ts';
import { textWidth } from './text.ts';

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
  /** Other nodes are nested inside this one: draw it as a container (label in a top header). */
  nested: boolean;
  /** Nesting depth: 0 for top-level nodes. */
  depth: number;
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

/**
 * Draw order: top-level groupings first (largest first), then every other node by nesting depth
 * (a container before what it contains), in view order within a depth.
 */
function drawOrder(nodes: SceneNode[]): SceneNode[] {
  const groups = nodes.filter((n) => n.typeId === 'grouping' && n.depth === 0).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h);
  const rest = nodes.filter((n) => n.typeId !== 'grouping' || n.depth > 0);
  return [...groups, ...rest.map((n, i) => ({ n, i })).sort((a, b) => a.n.depth - b.n.depth || a.i - b.i).map((x) => x.n)];
}

/** Nesting depth of each occurrence (cycles and dangling parents count as top level). */
function depths(view: View): Map<string, number> {
  const parent = new Map(view.nodes.map((n) => [n.id, n.parentId]));
  const out = new Map<string, number>();
  for (const n of view.nodes) {
    let d = 0;
    const seen = new Set([n.id]);
    for (let p = n.parentId; p && parent.has(p) && !seen.has(p); p = parent.get(p)) {
      seen.add(p);
      d++;
    }
    out.set(n.id, d);
  }
  return out;
}

export function buildScene(project: Project, view: View): Scene {
  const ids = new Set(view.nodes.map((n) => n.id));
  const containers = new Set(view.nodes.flatMap((n) => (n.parentId && ids.has(n.parentId) ? [n.parentId] : [])));
  const depth = depths(view);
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
      nested: containers.has(occ.id),
      depth: depth.get(occ.id) ?? 0,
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
  // The domain-band backdrop can reach past the elements (header row, padding), and so can a
  // connection routed around them and its label: the view box includes them all.
  const lines = connections.flatMap((c) => {
    const span = boundsOf(c.points.map((q) => ({ x: q.x, y: q.y, w: 0, h: 0 })), 0);
    const text = [c.label, c.typeId === 'influence' ? c.influenceStrength : undefined].filter(Boolean).join(' ');
    if (!text || c.points.length < 2) return [span];
    // As relationshipPrimitive draws it: centred on the midpoint, 11 px text, baseline 5 px above.
    const { p } = polylineMidpoint(c.points);
    const w = textWidth(text, 11);
    return [span, { x: p.x - w / 2, y: p.y - 18, w, h: 16 }];
  });
  const boxes = [...nodes.map((n) => n.box), ...(view.bands?.map((band) => band.box) ?? []), ...lines];
  return { viewId: view.id, nodes: drawOrder(nodes), connections, bounds: boundsOf(boxes) };
}
