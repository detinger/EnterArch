import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  useNodesInitialized,
  useReactFlow,
  useStore,
  useUpdateNodeInternals,
  type EdgeChange,
  type NodeChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Download,
  Grid3x3,
  Grip,
  LayoutTemplate,
  ChevronDown,
  Funnel,
  Maximize,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Redo2,
  Rows3,
  Trash2,
  TriangleAlert,
  Undo2,
  X,
} from 'lucide-react';
import { Link as RouterLink } from 'react-router-dom';
import {
  DEFAULT_NODE_SIZE,
  JUNCTION_NODE_SIZE,
  JUNCTION_TYPE,
  addConnectionToView,
  addElement,
  addNodeToView,
  addRelationship,
  addView,
  deleteFromModel,
  deleteView,
  descendantNodeIds,
  fitContainersToChildren,
  getView,
  moveNodes,
  removeFromView,
  reverseRelationship,
  setBendpoints,
  setConnectionRoutes,
  setNodeParent,
  typeLabel,
  updateElement,
  updateNode,
  updateRelationship,
  type Project,
  type RelationshipType,
  type View,
} from '@enterarch/archimate-core';
import { BandUnderlay, MarkerDefs, useMarkerPrefix, type Pt } from '@enterarch/archimate-renderer';
import { allowedRelationships, countBySeverity, validateProject, type Repair } from '@enterarch/archimate-rules';
import { LAYOUT_CONVENTIONS, ROUTE_MAX_NODES, applyViewFilter, blockedViewConnections, layoutView, routeViewConnections, snap as snapValue, type ViewFilter } from '@enterarch/archimate-views';
import { FilterBar } from './FilterBar.tsx';
import { PaneResizer, useInspectorWidth } from './PaneResizer.tsx';
import type { LayoutOptions } from '@enterarch/archimate-core';
import { useActiveView, useProject, useStudio } from '../state/store.ts';
import { exportViewPng, exportViewSvg, isTextInput, useNotationTheme } from '../lib/util.ts';
import { edgeTypes, nodeTypes, type ArchimateEdge, type ArchimateNode } from './flowElements.tsx';
import { AddRelatedMenu, ConnectDialog, ConnectMenu, DeleteFromModelDialog } from './menus.tsx';
import { DND_CONCEPT, DND_TYPE, Palette } from './Palette.tsx';
import { Inspector, type InspectorTab } from './Inspector.tsx';
import { PopoverMenu } from '../components/Overlay.tsx';
import { ProjectIdentity, SaveStatus } from '../shell/ProjectStatus.tsx';
import { ExportForArchi } from '../pages/projects/ExportForArchi.tsx';
import './modeler.css';

const ARRANGE_LABELS: Record<LayoutOptions['kind'], string> = { 'domain-bands': 'Domain bands', layered: 'Layered', tree: 'Tree', grid: 'Grid' };

/**
 * Relationships a nested (box-in-box) layout can represent in ArchiMate, in the order nesting
 * prefers them: the four structural relationships then access (ArchiMate 3.x §5, nested notation).
 * Dropping one construct in another creates the first of these the pair allows.
 */
const NESTING_RELATIONSHIPS: RelationshipType[] = ['composition', 'aggregation', 'assignment', 'realization', 'access'];

type MenuState =
  | { kind: 'connect'; x: number; y: number; sourceOcc: string; targetOcc: string }
  | { kind: 'add'; x: number; y: number; anchorOcc: string; at: Pt; direction: 'from' | 'to' }
  | { kind: 'export'; x: number; y: number }
  | { kind: 'gestures'; x: number; y: number }
  | { kind: 'arrange'; x: number; y: number };

export function ModelerPage() {
  const project = useProject();
  const view = useActiveView();
  if (!project || !view) {
    return (
      <div className="page">
        <div className="empty">
          <h3>No project open</h3>
          <p>Open a project or start from an example to use the Modeler.</p>
          <div className="cluster" style={{ justifyContent: 'center' }}>
            <RouterLink className="btn btn--primary" to="/projects">
              Open projects
            </RouterLink>
            <RouterLink className="btn" to="/examples">
              Browse examples
            </RouterLink>
          </div>
        </div>
      </div>
    );
  }
  return (
    <ReactFlowProvider>
      <Modeler project={project} view={view} />
    </ReactFlowProvider>
  );
}

const nameOf = (p: Project, id: string) => p.elements[id]?.name || typeLabel(p.edition, p.elements[id]?.type ?? '');

function Modeler({ project, view }: { project: Project; view: View }) {
  const selection = useStudio((s) => s.selection.conceptIds);
  const commit = useStudio((s) => s.commit);
  const select = useStudio((s) => s.select);
  const undo = useStudio((s) => s.undo);
  const redo = useStudio((s) => s.redo);
  const toast = useStudio((s) => s.toast);
  const setActiveView = useStudio((s) => s.setActiveView);
  const setConnectingFrom = useStudio((s) => s.setConnectingFrom);
  const history = useStudio((s) => s.history);
  const theme = useNotationTheme();
  const rf = useReactFlow();
  const markerPrefix = useMarkerPrefix();
  const wrapper = useRef<HTMLDivElement>(null);
  const connectFrom = useRef<string | null>(null);
  const clipboard = useRef<string[]>([]);
  const [paletteOpen, setPaletteOpen] = usePersistentToggle('enterarch.modeler.palette', true);
  const [inspectorOpen, setInspectorOpen] = usePersistentToggle('enterarch.modeler.inspector', true);
  const [tab, setTabState] = useState<InspectorTab>('properties');
  const [inspectorWidth, setInspectorWidth] = useInspectorWidth();
  const bodyRef = useRef<HTMLDivElement>(null);
  /** Explicitly asking for an inspector tab (Explain, validation) reopens a collapsed inspector. */
  const setTab = useCallback((t: InspectorTab) => {
    setTabState(t);
    setInspectorOpen(true);
  }, [setInspectorOpen]);
  const [snapOn, setSnapOn] = useState(true);
  const [bandsOn, setBandsOn] = useState(true);
  const [grid, setGrid] = useState<'full' | 'light' | 'off'>('full');
  const [overrides, setOverrides] = useState<Record<string, { x?: number; y?: number; w?: number; h?: number }>>({});
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [edgeLabelEdit, setEdgeLabelEdit] = useState<{ relId: string; x: number; y: number; value: string } | null>(null);
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const [connectDialog, setConnectDialog] = useState<{ anchorId: string; direction: 'from' | 'to' } | null>(null);
  const guidance = project.workspace.guidanceMode;
  const guided = guidance === 'guided';
  const edition = project.edition;

  const diagnostics = useMemo(() => validateProject(project), [project]);
  const counts = countBySeverity(diagnostics);
  const selectedSet = useMemo(() => new Set(selection), [selection]);
  const occurrenceCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of view.nodes) m.set(n.conceptId, (m.get(n.conceptId) ?? 0) + 1);
    return m;
  }, [view.nodes]);

  // Reset transient overrides and menus when switching views.
  useEffect(() => {
    setOverrides({});
    setMenu(null);
  }, [view.id]);

  const boxOf = useCallback(
    (occId: string) => {
      const n = view.nodes.find((x) => x.id === occId);
      if (!n) return null;
      const o = overrides[occId] ?? {};
      return { x: o.x ?? n.x, y: o.y ?? n.y, w: o.w ?? n.w, h: o.h ?? n.h };
    },
    [view.nodes, overrides],
  );

  // ── Commands ──────────────────────────────────────────────────────────────
  const focusName = () => {
    if (!inspectorOpen) return;
    setTabState('properties');
    setTimeout(() => document.getElementById('el-name')?.focus(), 50);
  };

  const addTypeAt = useCallback(
    (typeId: string, at: Pt, junctionType?: 'and' | 'or') => {
      const name = typeId === JUNCTION_TYPE ? '' : typeLabel(edition, typeId);
      let newId = '';
      const ok = commit(`Add ${typeId === JUNCTION_TYPE ? 'junction' : name}`, (p) => {
        const e = addElement(p, { type: typeId, name, junctionType });
        newId = e.element.id;
        const size = typeId === JUNCTION_TYPE ? 15 : 0;
        return addNodeToView(e.project, view.id, { conceptId: newId, x: snapOn ? snapValue(at.x - (size ? 7 : 60)) : at.x - (size ? 7 : 60), y: snapOn ? snapValue(at.y - (size ? 7 : 27)) : at.y - (size ? 7 : 27) }).project;
      });
      if (ok) {
        select([newId], 'modeler');
        if (typeId !== JUNCTION_TYPE) focusName();
      }
    },
    [commit, edition, select, snapOn, view.id],
  );

  const viewportCenter = (): Pt => {
    const r = wrapper.current?.getBoundingClientRect();
    return rf.screenToFlowPosition({ x: (r?.left ?? 0) + (r?.width ?? 800) / 2, y: (r?.top ?? 0) + (r?.height ?? 600) / 2 });
  };

  const addExisting = useCallback(
    (conceptId: string, at?: Pt) => {
      const pos = at ?? viewportCenter();
      commit('Add to view', (p) => {
        const r = addNodeToView(p, view.id, { conceptId, x: snapValue(pos.x - 60), y: snapValue(pos.y - 27) });
        let q = r.project;
        // Also show relationships to elements already in this view.
        const v = getView(q, view.id);
        for (const rel of Object.values(q.relationships)) {
          const other = rel.source === conceptId ? rel.target : rel.target === conceptId ? rel.source : null;
          if (!other) continue;
          const otherOcc = other === conceptId ? r.node : v.nodes.find((n) => n.conceptId === other && n.id !== r.node.id);
          if (!otherOcc) continue;
          q = addConnectionToView(q, view.id, {
            relationshipId: rel.id,
            sourceNodeId: rel.source === conceptId ? r.node.id : otherOcc.id,
            targetNodeId: rel.target === conceptId ? r.node.id : otherOcc.id,
          }).project;
        }
        return q;
      });
      select([conceptId], 'modeler');
    },
    [commit, select, view.id], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Stable callbacks so the memoized Palette does not re-render on every Modeler render.
  const onPaletteAddType = useCallback((typeId: string, junctionType?: 'and' | 'or') => addTypeAt(typeId, viewportCenter(), junctionType), [addTypeAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const onPaletteSelect = useCallback((id: string) => select([id], 'palette'), [select]);

  const connect = (sourceOcc: string, rel: RelationshipType, targetOcc: string) => {
    const s = view.nodes.find((n) => n.id === sourceOcc)!;
    const t = view.nodes.find((n) => n.id === targetOcc)!;
    let relId = '';
    const ok = commit(`Connect ${typeLabel(edition, rel)}`, (p) => {
      const r = addRelationship(p, { type: rel, source: s.conceptId, target: t.conceptId });
      relId = r.relationship.id;
      return addConnectionToView(r.project, view.id, { relationshipId: relId, sourceNodeId: sourceOcc, targetNodeId: targetOcc }).project;
    });
    if (ok) select([relId], 'modeler');
  };

  const addRelated = (anchorOcc: string, at: Pt, rel: RelationshipType, typeId: string, direction: 'from' | 'to') => {
    const anchor = view.nodes.find((n) => n.id === anchorOcc)!;
    let newId = '';
    const ok = commit(`Add ${typeLabel(edition, typeId)}`, (p) => {
      const e = addElement(p, { type: typeId, name: typeLabel(edition, typeId) });
      newId = e.element.id;
      const n = addNodeToView(e.project, view.id, { conceptId: newId, x: snapValue(at.x - 60), y: snapValue(at.y - 27) });
      const r = addRelationship(n.project, direction === 'from' ? { type: rel, source: anchor.conceptId, target: newId } : { type: rel, source: newId, target: anchor.conceptId });
      return addConnectionToView(r.project, view.id, {
        relationshipId: r.relationship.id,
        sourceNodeId: direction === 'from' ? anchorOcc : n.node.id,
        targetNodeId: direction === 'from' ? n.node.id : anchorOcc,
      }).project;
    });
    if (ok) {
      select([newId], 'modeler');
      focusName();
    }
  };

  const selectedOccurrences = () => {
    const nodes = view.nodes.filter((n) => selectedSet.has(n.conceptId)).map((n) => n.id);
    const cons = view.connections.filter((c) => selectedSet.has(c.relationshipId)).map((c) => c.id);
    return [...nodes, ...cons];
  };

  const removeSelectedFromView = () => {
    const ids = selectedOccurrences();
    if (ids.length === 0) return;
    if (commit('Remove from view', (p) => removeFromView(p, view.id, ids))) {
      select([], 'modeler');
      toast(`Removed ${ids.length} occurrence(s) from this view. The model is unchanged.`, 'info', { label: 'Undo', run: undo });
    }
  };

  const onPad = useCallback(
    (action: 'add' | 'connect-from' | 'connect-to' | 'explain', occId: string) => {
      const n = view.nodes.find((x) => x.id === occId);
      if (!n) return;
      if (action === 'explain') return setTab('reference');
      if (action === 'connect-from' || action === 'connect-to') return setConnectDialog({ anchorId: n.conceptId, direction: action === 'connect-from' ? 'from' : 'to' });
      const r = wrapper.current?.getBoundingClientRect();
      const screen = rf.flowToScreenPosition({ x: n.x + n.w + 40, y: n.y });
      setMenu({ kind: 'add', x: Math.min(screen.x, (r?.right ?? 800) - 360), y: screen.y, anchorOcc: occId, at: { x: n.x + n.w + 120, y: n.y + n.h / 2 }, direction: 'from' });
    },
    [rf, view.nodes],
  );

  const updateNodeInternals = useUpdateNodeInternals();
  const onResized = useCallback(
    (occId: string, b: { x: number; y: number; w: number; h: number }) => {
      const node = view.nodes.find((n) => n.id === occId);
      if (view.nodes.some((n) => n.parentId === occId)) {
        // A container keeps the dragged size (no magnet to the default element size) so you can
        // enlarge it for more room, then grows back to enclose its children so nothing clips.
        const x = snapOn ? snapValue(b.x) : Math.round(b.x);
        const y = snapOn ? snapValue(b.y) : Math.round(b.y);
        const w = snapOn ? snapValue(b.w) : Math.round(b.w);
        const h = snapOn ? snapValue(b.h) : Math.round(b.h);
        commit('Resize container', (p) => fitContainersToChildren(updateNode(p, view.id, occId, { x, y, w, h }), view.id, [occId]));
        setOverrides((o) => {
          const { [occId]: _drop, ...rest } = o; // eslint-disable-line @typescript-eslint/no-unused-vars
          return rest;
        });
        updateNodeInternals(occId);
        return;
      }
      const isJunction = node && project.elements[node.conceptId]?.type === JUNCTION_TYPE;
      const def = isJunction ? JUNCTION_NODE_SIZE : DEFAULT_NODE_SIZE;
      const min = isJunction ? { w: 10, h: 10 } : { w: 40, h: 28 };
      // Magnetise back to the standard size when released near it OR when crushed down to the minimum
      // ("shrink it tiny to reset"); otherwise grid-align the size (snap on) so element centres land on
      // the grid and connections can run perfectly straight.
      const MAGNET = 12;
      const fit = (v: number, target: number, lo: number) =>
        v <= lo + MAGNET || Math.abs(v - target) <= MAGNET ? target : snapOn ? snapValue(v) : Math.round(v);
      const w = fit(b.w, def.w, min.w);
      const h = fit(b.h, def.h, min.h);
      const x = snapOn ? snapValue(b.x) : Math.round(b.x);
      const y = snapOn ? snapValue(b.y) : Math.round(b.y);
      commit('Resize', (p) => updateNode(p, view.id, occId, { x, y, w, h }));
      setOverrides((o) => {
        const { [occId]: _drop, ...rest } = o; // eslint-disable-line @typescript-eslint/no-unused-vars
        return rest;
      });
      // `measured` already holds the new size, so React Flow would keep the old handle positions.
      updateNodeInternals(occId);
    },
    [commit, view.id, view.nodes, project.elements, snapOn, updateNodeInternals],
  );

  const onBendpoints = useCallback((conId: string, pts: Pt[]) => commit('Edit bendpoints', (p) => setBendpoints(p, view.id, conId, pts)), [commit, view.id]);

  const onRename = useCallback((conceptId: string, name: string) => commit('Rename element', (p) => updateElement(p, conceptId, { name })), [commit]);

  // ── View filter (canvas only; the view and model are unchanged) ──────────
  const [filter, setFilter] = useState<ViewFilter | null>(null);
  const [archiExport, setArchiExport] = useState(false);
  useEffect(() => setFilter(null), [view.id]);
  const filterResult = useMemo(() => (filter && Object.keys(filter).length ? applyViewFilter(project, view, filter) : null), [project, view, filter]);

  // ── Nesting (visual containment) ─────────────────────────────────────────
  // A node's x/y stay absolute in the model; React Flow wants a child's position relative to its
  // parent, so we convert at the projection boundary. Parents must also precede their children in
  // the node array, and a node that holds children is drawn as a container.
  const nodeById = useMemo(() => new Map(view.nodes.map((n) => [n.id, n])), [view.nodes]);
  const containerIds = useMemo(() => {
    const s = new Set<string>();
    for (const n of view.nodes) if (n.parentId) s.add(n.parentId);
    return s;
  }, [view.nodes]);
  const orderedNodes = useMemo(() => {
    const depthOf = (n: View['nodes'][number]) => {
      let d = 0;
      let cur: View['nodes'][number] | undefined = n;
      const seen = new Set<string>();
      while (cur?.parentId && !seen.has(cur.id)) {
        seen.add(cur.id);
        cur = nodeById.get(cur.parentId);
        d += 1;
      }
      return d;
    };
    return view.nodes.map((n, i) => ({ n, i, d: depthOf(n) })).sort((a, b) => a.d - b.d || a.i - b.i).map((x) => x.n);
  }, [view.nodes, nodeById]);

  // ── React Flow projection ────────────────────────────────────────────────
  // Node and edge objects keep their identity while their inputs are unchanged, so React Flow
  // re-renders only what a drag frame, selection or filter change affects (large views).
  const nodeCache = useRef(new Map<string, Cached<ArchimateNode>>());
  const nodes: ArchimateNode[] = useMemo(() => {
    const prev = nodeCache.current;
    const next = new Map<string, Cached<ArchimateNode>>();
    const absPos = (nd: View['nodes'][number]) => {
      const ov = overrides[nd.id] ?? {};
      return { x: ov.x ?? nd.x, y: ov.y ?? nd.y };
    };
    const out = orderedNodes.map((n) => {
      const e = project.elements[n.conceptId];
      const override = overrides[n.id];
      const selected = selectedSet.has(n.conceptId);
      // `single` only matters for the selected node (context pad and resizer).
      const single = selected && selection.length === 1;
      const hidden = filterResult ? !filterResult.visibleNodeIds.has(n.id) : false;
      const occurrences = occurrenceCounts.get(n.conceptId) ?? 1;
      const isContainer = containerIds.has(n.id);
      const parent = n.parentId ? nodeById.get(n.parentId) : undefined;
      const parentAbs = parent ? absPos(parent) : undefined;
      return reuse(prev, next, n.id, [n, e, override, selected, single, hidden, occurrences, isContainer, parentAbs?.x, parentAbs?.y, onPad, onResized, onRename], () => {
        const o = override ?? {};
        const width = o.w ?? n.w;
        const height = o.h ?? n.h;
        const abs = { x: o.x ?? n.x, y: o.y ?? n.y };
        // Child position is relative to the parent; roots stay absolute.
        const position = parentAbs ? { x: abs.x - parentAbs.x, y: abs.y - parentAbs.y } : abs;
        const grouping = e?.type === 'grouping';
        return {
          id: n.id,
          type: 'archimate' as const,
          position,
          ...(parent ? { parentId: n.parentId } : {}),
          width,
          height,
          // The size is known, so React Flow is told it. Without `measured`, every new node object
          // (each drag frame, each commit) drops the node's measured size and handle bounds, and
          // React Flow draws none of its connections until it re-measures the node. Safari skips
          // that re-measure when the size has not changed, so the connections stayed hidden.
          measured: { width, height },
          selected,
          hidden,
          draggable: !n.locked,
          // Groupings sit below connections; containers stay below their own children, which are
          // drawn after them (orderedNodes) so they layer on top. Both handled in modeler.css.
          zIndex: grouping ? -1 : 0,
          className: [grouping ? 'am-grouping' : '', isContainer ? 'am-container' : ''].filter(Boolean).join(' ') || undefined,
          data: {
            conceptId: n.conceptId,
            typeId: e?.type ?? 'missing',
            label: e?.name ?? '(missing element)',
            variant: n.variant,
            domainContext: e?.domainContext,
            junctionType: e?.junctionType,
            occurrences,
            single,
            locked: n.locked,
            isContainer,
            onPad,
            onResized,
            onRename,
          },
        };
      });
    });
    nodeCache.current = next;
    return out;
  }, [orderedNodes, nodeById, containerIds, project.elements, overrides, selectedSet, occurrenceCounts, selection.length, onPad, onResized, onRename, filterResult]);

  const edgeCache = useRef(new Map<string, Cached<ArchimateEdge>>());
  const edges: ArchimateEdge[] = useMemo(() => {
    const prev = edgeCache.current;
    const next = new Map<string, Cached<ArchimateEdge>>();
    const out = view.connections.flatMap((c) => {
      const r = project.relationships[c.relationshipId];
      if (!r) return [];
      const selected = selectedSet.has(r.id);
      const hidden = filterResult ? !filterResult.visibleConnectionIds.has(c.id) : false;
      return [
        reuse(prev, next, c.id, [c, r, selected, hidden, markerPrefix, onBendpoints], () => ({
          id: c.id,
          type: 'archimate' as const,
          source: c.sourceNodeId,
          target: c.targetNodeId,
          selected,
          hidden,
          // Connections are drawn above elements, as in Archi, so a line never hides behind a box.
          zIndex: 1,
          data: {
            relationshipId: r.id,
            typeId: r.type,
            label: r.name,
            accessMode: r.accessMode,
            directed: r.directed,
            influenceStrength: r.influenceStrength,
            sourceMultiplicity: r.sourceMultiplicity,
            targetMultiplicity: r.targetMultiplicity,
            bendpoints: c.bendpoints,
            markerPrefix,
            onBendpoints,
          },
        })),
      ];
    });
    edgeCache.current = next;
    return out;
  }, [view.connections, project.relationships, selectedSet, markerPrefix, onBendpoints, filterResult]);

  /**
   * Nodes and edges are controlled: `selected` comes from the store. React Flow reports
   * clicks, marquee and pane clicks as 'select' changes, which update the shared selection.
   */
  const applySelectChanges = useCallback(
    (changes: { type: string; id?: string; selected?: boolean }[], kind: 'node' | 'edge') => {
      const sel = changes.filter((c) => c.type === 'select' && c.id);
      if (!sel.length) return;
      const inView = new Set([...view.nodes.map((n) => n.conceptId), ...view.connections.map((c) => c.relationshipId)]);
      const current = useStudio.getState().selection.conceptIds.filter((id) => inView.has(id));
      const next = new Set(current);
      for (const c of sel) {
        const conceptId = kind === 'node' ? view.nodes.find((n) => n.id === c.id)?.conceptId : view.connections.find((x) => x.id === c.id)?.relationshipId;
        if (!conceptId) continue;
        if (c.selected) next.add(conceptId);
        else next.delete(conceptId);
      }
      const ids = [...next].sort();
      const cur = [...current].sort();
      if (ids.length === cur.length && ids.every((id, i) => id === cur[i])) return;
      select(ids, 'modeler');
    },
    [select, view.nodes, view.connections],
  );
  const onEdgesChange = useCallback((changes: EdgeChange<ArchimateEdge>[]) => applySelectChanges(changes as { type: string; id?: string; selected?: boolean }[], 'edge'), [applySelectChanges]);

  const onNodesChange = useCallback((changes: NodeChange<ArchimateNode>[]) => {
    applySelectChanges(changes as { type: string; id?: string; selected?: boolean }[], 'node');
    const posChanges = changes.filter((c): c is NodeChange<ArchimateNode> & { type: 'position'; id: string; position: Pt } => c.type === 'position' && !!c.position);
    const dimChanges = changes.filter((c): c is NodeChange<ArchimateNode> & { type: 'dimensions'; id: string; dimensions: { width: number; height: number } } => c.type === 'dimensions' && !!c.resizing && !!c.dimensions);
    if (!posChanges.length && !dimChanges.length) return;
    setOverrides((o) => {
      const merged = { ...o };
      // Overrides are stored absolute, like the model. React Flow reports a child's new position
      // relative to its parent, so convert; a moved node drags its whole nested subtree with it.
      const absOf = (id: string) => {
        const n = nodeById.get(id);
        const ov = merged[id] ?? {};
        return { x: ov.x ?? n?.x ?? 0, y: ov.y ?? n?.y ?? 0 };
      };
      for (const c of posChanges) {
        const n = nodeById.get(c.id);
        if (!n) continue;
        const parentAbs = n.parentId ? absOf(n.parentId) : { x: 0, y: 0 };
        const newAbs = { x: c.position.x + parentAbs.x, y: c.position.y + parentAbs.y };
        const prev = absOf(c.id);
        const dx = newAbs.x - prev.x;
        const dy = newAbs.y - prev.y;
        merged[c.id] = { ...merged[c.id], x: newAbs.x, y: newAbs.y };
        if (dx || dy) for (const d of descendantNodeIds(view, c.id)) {
          const p = absOf(d);
          merged[d] = { ...merged[d], x: p.x + dx, y: p.y + dy };
        }
      }
      for (const c of dimChanges) merged[c.id] = { ...merged[c.id], w: c.dimensions.width, h: c.dimensions.height };
      return merged;
    });
  }, [applySelectChanges, nodeById, view]);

  const onNodeDragStop = useCallback(
    (_: unknown, grabbed: ArchimateNode | undefined, dragged: ArchimateNode[]) => {
      // Absolute positions for every dragged node and the nested subtree it carries along.
      const ids = new Set<string>();
      for (const n of dragged) {
        ids.add(n.id);
        for (const d of descendantNodeIds(view, n.id)) ids.add(d);
      }
      const positions: Record<string, Pt> = {};
      for (const id of ids) {
        const b = boxOf(id);
        if (b) positions[id] = { x: Math.round(b.x), y: Math.round(b.y) };
      }

      const inBox = (p: Pt, b: { x: number; y: number; w: number; h: number }) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
      const centreOf = (id: string) => { const b = boxOf(id)!; return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; };
      // The whole dragged group drops onto one container: the smallest node under the grabbed node,
      // never one of the dragged nodes themselves. Nested children ride along with their "root"
      // (a dragged node whose parent is not also dragged), so they never re-parent on their own.
      const draggedIds = new Set(dragged.map((n) => n.id));
      const roots = dragged
        .map((n) => nodeById.get(n.id))
        .filter((n): n is View['nodes'][number] => !!n)
        .filter((n) => !n.parentId || !draggedIds.has(n.parentId));
      const grab = (grabbed && nodeById.get(grabbed.id)) || (roots.length === 1 ? roots[0] : undefined);
      const target = grab
        ? view.nodes
            .filter((n) => !ids.has(n.id))
            .filter((n) => inBox(centreOf(grab.id), boxOf(n.id)!))
            .sort((a, b) => boxOf(a.id)!.w * boxOf(a.id)!.h - boxOf(b.id)!.w * boxOf(b.id)!.h)[0]
        : undefined;
      // ArchiMate allows a nested (box-in-box) layout to stand for a structural relationship —
      // composition, aggregation, assignment or realization — or access, picked by what the pair
      // permits. So nesting a component in a component is a composition, a function in a component
      // is an assignment, and so on. Same-type always composes; groupings aggregate.
      const nestingRelation = (parent: View['nodes'][number], child: View['nodes'][number]): RelationshipType | undefined => {
        const parentType = project.elements[parent.conceptId]?.type;
        const childType = project.elements[child.conceptId]?.type;
        if (!parentType || !childType || parent.conceptId === child.conceptId) return undefined;
        const allowed = allowedRelationships(edition, parentType, childType);
        if (parentType === 'grouping' && allowed.includes('aggregation')) return 'aggregation';
        return (NESTING_RELATIONSHIPS.find((r) => allowed.includes(r)) ?? undefined) as RelationshipType | undefined;
      };
      type Plan = { child: View['nodes'][number]; parent?: View['nodes'][number]; relType?: RelationshipType };
      const plans: Plan[] = [];
      for (const root of roots) {
        const subtree = new Set<string>([root.id, ...descendantNodeIds(view, root.id)]);
        if (target && !subtree.has(target.id) && target.id !== root.parentId) {
          const relType = nestingRelation(target, root);
          if (relType) {
            plans.push({ child: root, parent: target, relType });
            continue;
          }
        }
        if (root.parentId && (!target || target.id !== root.parentId)) {
          // Dragged clear of its container, onto empty canvas or another element → un-nest.
          const oldParent = nodeById.get(root.parentId);
          if (oldParent && !inBox(centreOf(root.id), boxOf(oldParent.id)!)) plans.push({ child: root });
        }
      }

      const nests = plans.filter((p) => p.parent).length;
      const unnests = plans.filter((p) => !p.parent).length;
      const verb = nests ? (nests > 1 ? `Nest ${nests} elements` : 'Nest element') : unnests ? (unnests > 1 ? `Un-nest ${unnests} elements` : 'Un-nest element') : ids.size > 1 ? `Move ${ids.size} elements` : 'Move element';
      let drewLine = false;
      const ok = commit(verb, (p) => {
        let q = moveNodes(p, view.id, positions);
        const seeds = new Set<string>(ids);
        for (const plan of plans) {
          const child = plan.child;
          if (plan.parent && plan.relType) {
            const parent = plan.parent;
            const relType = plan.relType;
            let rel = Object.values(q.relationships).find((r) => r.type === relType && r.source === parent.conceptId && r.target === child.conceptId);
            if (!rel) {
              const added = addRelationship(q, { type: relType, source: parent.conceptId, target: child.conceptId });
              q = added.project;
              rel = added.relationship;
            }
            // Nesting now stands in for the relationship: drop any line drawn for it in this view.
            const drawn = getView(q, view.id).connections.filter((con) => con.relationshipId === rel.id);
            if (drawn.length) q = removeFromView(q, view.id, drawn.map((con) => con.id));
            q = setNodeParent(q, view.id, child.id, parent.id);
            seeds.add(parent.id);
          } else {
            const oldParentId = child.parentId;
            q = setNodeParent(q, view.id, child.id, null);
            const oldParent = oldParentId ? nodeById.get(oldParentId) : undefined;
            if (oldParentId) seeds.add(oldParentId);
            // Keep the relationship, but draw it as a connection now that nesting no longer shows it.
            const rel = oldParent ? Object.values(q.relationships).find((r) => NESTING_RELATIONSHIPS.includes(r.type) && r.source === oldParent.conceptId && r.target === child.conceptId) : undefined;
            if (rel && oldParent && !getView(q, view.id).connections.some((con) => con.relationshipId === rel.id)) {
              q = addConnectionToView(q, view.id, { relationshipId: rel.id, sourceNodeId: oldParent.id, targetNodeId: child.id }).project;
              drewLine = true;
            }
          }
        }
        return fitContainersToChildren(q, view.id, [...seeds]);
      });
      if (ok) {
        setOverrides((o) => {
          const rest = { ...o };
          for (const id of ids) delete rest[id];
          for (const plan of plans) {
            if (plan.parent) delete rest[plan.parent.id];
            if (plan.child.parentId) delete rest[plan.child.parentId];
          }
          return rest;
        });
        if (drewLine) toast('Un-nested; the relationship is now drawn as a connection.', 'info', { label: 'Undo', run: undo });
      }
    },
    [boxOf, commit, edition, nodeById, project.elements, toast, undo, view],
  );

  const nodeAt = (pt: Pt, exclude?: string) => {
    const hits = view.nodes.filter((n) => {
      if (n.id === exclude) return false;
      const b = boxOf(n.id)!;
      return pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h;
    });
    return hits.sort((a, b) => a.w * a.h - b.w * b.h)[0];
  };

  const onConnectStart = useCallback(
    (_: unknown, params: { nodeId: string | null }) => {
      connectFrom.current = params.nodeId;
      const n = view.nodes.find((x) => x.id === params.nodeId);
      setConnectingFrom(n ? project.elements[n.conceptId]?.type ?? null : null);
    },
    [project.elements, setConnectingFrom, view.nodes],
  );

  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent) => {
      setConnectingFrom(null);
      const from = connectFrom.current;
      connectFrom.current = null;
      if (!from) return;
      const pt = 'changedTouches' in event ? event.changedTouches[0] : event;
      const client = { x: pt.clientX, y: pt.clientY };
      const flow = rf.screenToFlowPosition(client);
      const target = nodeAt(flow, from);
      if (target) setMenu({ kind: 'connect', x: client.x, y: client.y, sourceOcc: from, targetOcc: target.id });
      else setMenu({ kind: 'add', x: client.x, y: client.y, anchorOcc: from, at: flow, direction: 'from' });
    },
    [rf, setConnectingFrom, view.nodes, overrides], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const onEdgeDoubleClick = useCallback(
    (event: ReactMouseEvent, edge: ArchimateEdge) => {
      const c = view.connections.find((x) => x.id === edge.id);
      const s = boxOf(edge.source);
      const t = boxOf(edge.target);
      if (!c || !s || !t) return;
      // Plain double-click edits the connection's label; Alt/Option+double-click adds a bendpoint.
      if (!event.altKey) {
        const rel = project.relationships[c.relationshipId];
        if (rel) setEdgeLabelEdit({ relId: rel.id, x: event.clientX, y: event.clientY, value: rel.name });
        return;
      }
      const p = rf.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const pt = { x: Math.round(p.x), y: Math.round(p.y) };
      const center = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
      const len = (pts: Pt[]) => pts.slice(1).reduce((acc, q, i) => acc + Math.hypot(q.x - pts[i].x, q.y - pts[i].y), 0);
      let best = 0;
      let bestLen = Infinity;
      for (let i = 0; i <= c.bendpoints.length; i += 1) {
        const cand = [...c.bendpoints.slice(0, i), pt, ...c.bendpoints.slice(i)];
        const l = len([center(s), ...cand, center(t)]);
        if (l < bestLen) [best, bestLen] = [i, l];
      }
      commit('Add bendpoint', (q) => setBendpoints(q, view.id, c.id, [...c.bendpoints.slice(0, best), pt, ...c.bendpoints.slice(best)]));
    },
    [boxOf, commit, project.relationships, rf, view.connections, view.id],
  );

  // Blur is the single commit point for the inline label editor. Enter blurs to commit; Escape
  // sets this flag then blurs, so the same blur handler discards the edit instead of saving it.
  const edgeLabelCancel = useRef(false);
  const commitEdgeLabel = () => {
    if (edgeLabelCancel.current) {
      edgeLabelCancel.current = false;
      setEdgeLabelEdit(null);
      return;
    }
    if (!edgeLabelEdit) return;
    const current = project.relationships[edgeLabelEdit.relId]?.name ?? '';
    const name = edgeLabelEdit.value.trim();
    if (name !== current) commit('Rename relationship', (p) => updateRelationship(p, edgeLabelEdit.relId, { name }));
    setEdgeLabelEdit(null);
  };

  // ── Drag and drop from palette ────────────────────────────────────────────
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const at = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const type = e.dataTransfer.getData(DND_TYPE);
    const concept = e.dataTransfer.getData(DND_CONCEPT);
    if (type) addTypeAt(type, at);
    else if (concept && project.elements[concept]) addExisting(concept, at);
  };

  // ── Selection moves and arrange ──────────────────────────────────────────
  const selectedNodes = view.nodes.filter((n) => selectedSet.has(n.conceptId) && !n.locked);
  const arrange = (kind: LayoutOptions['kind'] = 'domain-bands', orientation: 'vertical' | 'horizontal' = 'vertical') => {
    const positions = layoutView(project, view, { kind, orientation });
    if (Object.keys(positions).length === 0) return;
    const label = ARRANGE_LABELS[kind].toLowerCase();
    // Old bendpoints do not fit the new positions: every connection is routed afresh.
    const moved = moveNodes(project, view.id, positions);
    const routes = routeViewConnections(moved, moved.views.find((v) => v.id === view.id)!, 'reset');
    const routed = Object.values(routes).filter((r) => r.length).length;
    const after = setConnectionRoutes(moved, view.id, routes);
    if (commit(`Arrange view (${label})`, (p) => setConnectionRoutes(moveNodes(p, view.id, positions), view.id, routes))) {
      const around = routed ? ` ${routed} connection${routed === 1 ? '' : 's'} routed around elements.` : '';
      toast(`Arranged ${Object.keys(positions).length} elements: ${label}.${around}${routingNote(after, view.id)} Locked elements and groupings kept their place.`, 'success', { label: 'Undo', run: undo });
      setTimeout(() => rf.fitView({ padding: 0.15, maxZoom: 1, duration: 0 }), 30);
    }
  };
  /** Reroute only the connections that run through another element; nothing moves. */
  const routeAround = () => {
    const routes = routeViewConnections(project, view, 'blocked');
    const n = Object.keys(routes).length;
    if (!n) {
      const note = routingNote(project, view.id).trim();
      return toast(note || 'No connection in this view runs through another element.', note ? 'warning' : 'info');
    }
    if (commit(`Route ${n} connection${n === 1 ? '' : 's'} around elements`, (p) => setConnectionRoutes(p, view.id, routes))) {
      const note = routingNote(setConnectionRoutes(project, view.id, routes), view.id);
      toast(`Routed ${n} connection${n === 1 ? '' : 's'} around elements. Elements and the other connections kept their place.${note}`, 'success', { label: 'Undo', run: undo });
    }
  };

  // Arriving from another page via "Show in Modeler": frame the revealed concepts once.
  const nodesInitialized = useNodesInitialized();
  const revealDone = useRef(false);
  useEffect(() => {
    if (!nodesInitialized || revealDone.current) return;
    revealDone.current = true;
    const sel = useStudio.getState().selection;
    if (sel.source !== 'reveal') return;
    const ids = new Set(sel.conceptIds);
    const ends = new Set(view.connections.filter((c) => ids.has(c.relationshipId)).flatMap((c) => [c.sourceNodeId, c.targetNodeId]));
    const nodes = view.nodes.filter((n) => ids.has(n.conceptId) || ends.has(n.id)).map((n) => ({ id: n.id }));
    if (nodes.length) void rf.fitView({ nodes, padding: 0.5, maxZoom: 1.2, duration: 200 });
  }, [nodesInitialized, rf, view]);

  // ── Keyboard ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTextInput(e.target) || document.querySelector('.dialog-backdrop')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  const readingOrder = () => [...view.nodes].sort((a, b) => a.y - b.y || a.x - b.x);
  const onCanvasKey = (e: ReactKeyboardEvent) => {
    if (isTextInput(e.target)) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key;
    if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault();
      if (e.shiftKey) {
        const ids = selection.filter((id) => project.elements[id] || project.relationships[id]);
        if (ids.length) setDeleteIds(ids);
      } else removeSelectedFromView();
    } else if (mod && k.toLowerCase() === 'c') {
      clipboard.current = view.nodes.filter((n) => selectedSet.has(n.conceptId)).map((n) => n.conceptId);
      if (clipboard.current.length) toast(`Copied ${clipboard.current.length} element reference(s). Paste adds occurrences of the same concepts.`);
    } else if (mod && k.toLowerCase() === 'v') {
      const ids = clipboard.current.filter((id) => project.elements[id]);
      if (!ids.length) return;
      e.preventDefault();
      commit('Paste', (p) => {
        let q = p;
        const map = new Map<string, string>();
        for (const id of ids) {
          const src = getView(q, view.id).nodes.find((n) => n.conceptId === id) ?? q.views.flatMap((v) => v.nodes).find((n) => n.conceptId === id);
          const r = addNodeToView(q, view.id, { conceptId: id, x: (src?.x ?? 40) + 32, y: (src?.y ?? 40) + 32, w: src?.w, h: src?.h });
          map.set(id, r.node.id);
          q = r.project;
        }
        for (const rel of Object.values(q.relationships)) {
          const s = map.get(rel.source);
          const t = map.get(rel.target);
          if (s && t) q = addConnectionToView(q, view.id, { relationshipId: rel.id, sourceNodeId: s, targetNodeId: t }).project;
        }
        return q;
      });
    } else if (mod && k.toLowerCase() === 'a') {
      e.preventDefault();
      select([...new Set(view.nodes.map((n) => n.conceptId))], 'modeler');
    } else if (!mod && k.toLowerCase() === 'f') {
      rf.fitView({ padding: 0.15, maxZoom: 1 });
    } else if (!mod && k.toLowerCase() === 'g') {
      setSnapOn((s) => !s);
    } else if (!mod && k.toLowerCase() === 'b' && view.bands?.length) {
      setBandsOn((b) => !b);
    } else if (!mod && k.toLowerCase() === 'd') {
      setGrid((g) => (g === 'full' ? 'light' : g === 'light' ? 'off' : 'full'));
    } else if (!mod && k.toLowerCase() === 'l') {
      arrange();
    } else if (!mod && k.toLowerCase() === 'p') {
      setPaletteOpen((o) => !o);
    } else if (!mod && k.toLowerCase() === 'i') {
      setInspectorOpen((o) => !o);
    } else if (!mod && (k === 'j' || k === 'k')) {
      const order = readingOrder();
      if (!order.length) return;
      const cur = order.findIndex((n) => selectedSet.has(n.conceptId));
      const next = order[(cur + (k === 'j' ? 1 : -1) + order.length) % order.length];
      select([next.conceptId], 'keyboard');
    } else if (k === 'Escape') {
      select([], 'modeler');
      setMenu(null);
    } else if (k.startsWith('Arrow') && selectedNodes.length) {
      e.preventDefault();
      const d = e.shiftKey ? 16 : 1;
      const dx = k === 'ArrowLeft' ? -d : k === 'ArrowRight' ? d : 0;
      const dy = k === 'ArrowUp' ? -d : k === 'ArrowDown' ? d : 0;
      commit('Nudge', (p) => moveNodes(p, view.id, Object.fromEntries(selectedNodes.map((n) => [n.id, { x: n.x + dx, y: n.y + dy }]))));
    } else if (k === 'Enter' && selection.length === 1 && project.elements[selection[0]]) {
      e.preventDefault();
      setConnectDialog({ anchorId: selection[0], direction: 'from' });
    }
  };

  // ── Repairs from validation ──────────────────────────────────────────────
  const onRepair = (r: Repair) => {
    if (r.kind === 'change-relationship-type') commit(r.label, (p) => updateRelationship(p, r.relationshipId, { type: r.to, accessMode: r.to === 'access' ? 'write' : undefined }));
    else if (r.kind === 'reverse-relationship') commit('Reverse relationship', (p) => reverseRelationship(p, r.relationshipId));
    else if (r.kind === 'delete-concepts') setDeleteIds(r.conceptIds);
    else if (r.kind === 'remove-occurrences') commit('Remove from view', (p) => removeFromView(p, r.viewId, r.occurrenceIds));
  };

  const setWorkspace = useStudio((s) => s.setWorkspace);
  const setGuidance = (mode: 'guided' | 'standard' | 'expert') => setWorkspace({ guidanceMode: mode });

  // ── View tabs ────────────────────────────────────────────────────────────
  const newView = () => {
    let id = '';
    if (commit('Create view', (p) => {
      const r = addView(p, { name: `View ${p.views.length + 1}` });
      id = r.view.id;
      return r.project;
    })) setActiveView(id);
  };
  const removeView = (v: View) => {
    if (project.views.length <= 1) return toast('A project keeps at least one view.', 'warning');
    if (commit(`Delete view “${v.name}”`, (p) => deleteView(p, v.id))) {
      setActiveView(project.views.find((x) => x.id !== v.id)?.id);
      toast(`Deleted view “${v.name}”. Model concepts are unchanged.`, 'info', { label: 'Undo', run: undo });
    }
  };

  const sourceNode = menu?.kind === 'connect' ? view.nodes.find((n) => n.id === menu.sourceOcc) : undefined;
  const targetNode = menu?.kind === 'connect' ? view.nodes.find((n) => n.id === menu.targetOcc) : undefined;
  const anchorNode = menu?.kind === 'add' ? view.nodes.find((n) => n.id === menu.anchorOcc) : undefined;

  return (
    <div
      className="modeler"
      data-palette={paletteOpen ? 'open' : 'closed'}
      data-inspector={inspectorOpen ? 'open' : 'closed'}
      style={inspectorWidth ? ({ '--inspector-width': `${inspectorWidth}px` } as CSSProperties) : undefined}
    >
      <div className="modeler__toolbar" role="toolbar" aria-label="Modeler tools">
        <button type="button" className="btn btn--icon btn--sm btn--ghost" onClick={() => setPaletteOpen((o) => !o)} aria-label={paletteOpen ? 'Hide palette' : 'Show palette'} aria-expanded={paletteOpen} title={`${paletteOpen ? 'Hide' : 'Show'} palette (P)`}>
          {paletteOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
        </button>
        <div className="modeler__identity">
          <ProjectIdentity project={project} />
        </div>
        <span className="toolbar-sep" />
        <button type="button" className="btn btn--icon btn--sm" onClick={undo} disabled={!history?.past.length} aria-label="Undo" title={`Undo${history?.past.length ? `: ${history.past.at(-1)!.label}` : ''} (⌘Z)`}>
          <Undo2 size={16} />
        </button>
        <button type="button" className="btn btn--icon btn--sm" onClick={redo} disabled={!history?.future.length} aria-label="Redo" title="Redo (⇧⌘Z)">
          <Redo2 size={16} />
        </button>
        <span className="toolbar-sep" />
        <button type="button" className="btn btn--icon btn--sm" aria-pressed={snapOn} onClick={() => setSnapOn((s) => !s)} aria-label="Snap to grid" title="Snap to 16px grid (G)">
          <Grid3x3 size={16} />
        </button>
        <button
          type="button"
          className="btn btn--icon btn--sm"
          aria-pressed={grid !== 'off'}
          onClick={() => setGrid((g) => (g === 'full' ? 'light' : g === 'light' ? 'off' : 'full'))}
          aria-label={`Canvas dots: ${grid}`}
          title={`Canvas dots: ${grid} — click for ${grid === 'full' ? 'light' : grid === 'light' ? 'no' : 'full'} dots (D)`}
          style={grid === 'off' ? { opacity: 0.5 } : undefined}
        >
          <Grip size={16} />
        </button>
        {view.bands && view.bands.length > 0 && (
          <button type="button" className="btn btn--icon btn--sm" aria-pressed={bandsOn} onClick={() => setBandsOn((b) => !b)} aria-label={bandsOn ? 'Hide domain bands' : 'Show domain bands'} title={`${bandsOn ? 'Hide' : 'Show'} domain bands (B)`}>
            <Rows3 size={16} />
          </button>
        )}
        <div className="btn-split">
          <button type="button" className="btn btn--sm btn--icon" onClick={() => arrange()} aria-label="Arrange view" title="Arrange view in domain bands (L)">
            <LayoutTemplate size={16} />
          </button>
          <button
            type="button"
            className="btn btn--sm btn--icon"
            aria-label="More arrange options"
            aria-haspopup="menu"
            aria-expanded={menu?.kind === 'arrange'}
            onClick={(e) => setMenu({ kind: 'arrange', x: e.clientX, y: e.clientY + 12 })}
          >
            <ChevronDown size={14} />
          </button>
        </div>
        <button
          type="button"
          className={`btn btn--sm${filterResult && filterResult.hiddenNodeCount > 0 ? '' : ' btn--icon'}`}
          aria-pressed={filter !== null}
          aria-controls="modeler-filter"
          aria-label="Filter"
          onClick={() => setFilter((f) => (f ? null : {}))}
          title="Filter the canvas by domain, text, property, state or dependency depth"
        >
          <Funnel size={16} />
          {filterResult && filterResult.hiddenNodeCount > 0 && <span className="badge num">{filterResult.hiddenNodeCount} hidden</span>}
        </button>
        <span className="toolbar-sep" />
        <button type="button" className="btn btn--icon btn--sm" onClick={() => rf.fitView({ padding: 0.15, maxZoom: 1 })} aria-label="Fit view" title="Fit view (F)">
          <Maximize size={16} />
        </button>
        <ZoomReadout />
        <button type="button" className="btn btn--sm btn--icon" aria-label="Export" aria-haspopup="menu" aria-expanded={menu?.kind === 'export'} title="Export the view (SVG, PNG) or the model for Archi" onClick={(e) => setMenu({ kind: 'export', x: e.clientX, y: e.clientY + 12 })}>
          <Download size={16} />
        </button>
        <button type="button" className="btn btn--sm btn--icon" aria-label="Canvas gestures" aria-haspopup="menu" aria-expanded={menu?.kind === 'gestures'} title="Canvas gestures: connect, nest, label, resize" onClick={(e) => setMenu({ kind: 'gestures', x: e.clientX, y: e.clientY + 12 })}>
          <CircleHelp size={16} />
        </button>
        <span className="toolbar-spacer" />
        <label className="visually-hidden" htmlFor="guidance">
          Guidance mode
        </label>
        <select id="guidance" className="select select--sm" value={guidance} onChange={(e) => setGuidance(e.target.value as 'guided' | 'standard' | 'expert')} title="Guidance mode: every mode enforces the same rules">
          <option value="guided">Guided</option>
          <option value="standard">Standard</option>
          <option value="expert">Expert</option>
        </select>
        <button
          type="button"
          className={`btn btn--sm validation-count${counts.error ? ' btn--danger' : ''}`}
          onClick={() => setTab('validation')}
          aria-label={`${counts.error} errors, ${counts.warning} warnings. Open validation`}
          title={`${counts.error} errors, ${counts.warning} warnings. Open validation`}
        >
          {counts.error ? <CircleAlert size={14} aria-hidden="true" /> : <CircleCheck size={14} aria-hidden="true" />}
          <span className="num">{counts.error}</span>
          <TriangleAlert size={14} aria-hidden="true" />
          <span className="num">{counts.warning}</span>
        </button>
        <SaveStatus compact />
        {selection.length > 0 && (
          <button type="button" className="btn btn--sm btn--icon btn--danger" onClick={() => setDeleteIds(selection.filter((id) => project.elements[id] || project.relationships[id]))} aria-label="Delete from model" title="Delete from model (⇧Delete); asks for confirmation">
            <Trash2 size={16} />
          </button>
        )}
        <button
          type="button"
          className="btn btn--icon btn--sm btn--ghost"
          onClick={() => setInspectorOpen((o) => !o)}
          aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
          aria-expanded={inspectorOpen}
          aria-controls="modeler-inspector"
          title={`${inspectorOpen ? 'Hide' : 'Show'} inspector (I)`}
        >
          {inspectorOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
        </button>
      </div>

      <div className="modeler__body" ref={bodyRef}>
        {paletteOpen && (
          <Palette
            project={project}
            view={view}
            guided={guided}
            selectedIds={selection}
            onAddType={onPaletteAddType}
            onAddExisting={addExisting}
            onSelectConcept={onPaletteSelect}
          />
        )}
        <section className="modeler__canvas" aria-label={`Canvas: ${view.name}`}>
          <div className="view-tabs" role="tablist" aria-label="Views">
            {project.views.map((v) => (
              <div key={v.id} className={`view-tab${v.id === view.id ? ' is-active' : ''}`}>
                <button type="button" role="tab" aria-selected={v.id === view.id} className="view-tab__btn" onClick={() => setActiveView(v.id)}>
                  {v.name}
                </button>
                {v.id === view.id && project.views.length > 1 && (
                  <button type="button" className="view-tab__close" onClick={() => removeView(v)} aria-label={`Delete view ${v.name}`} title="Delete view (model unchanged)">
                    <X size={12} />
                  </button>
                )}
              </div>
            ))}
            <button type="button" className="btn btn--ghost btn--sm" onClick={newView} aria-label="Create view">
              <Plus size={14} /> View
            </button>
          </div>
          {filter && (
            <div id="modeler-filter">
              <FilterBar
                project={project}
                filter={filter}
                result={filterResult}
                totalNodes={view.nodes.length}
                totalConnections={view.connections.length}
                selectedElementIds={selection.filter((id) => project.elements[id])}
                onChange={setFilter}
                onClose={() => setFilter(null)}
              />
            </div>
          )}
          <div
            ref={wrapper}
            className="modeler__flow"
            tabIndex={0}
            onKeyDown={onCanvasKey}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }}
            onDrop={onDrop}
            aria-label="Diagram canvas. Keys: Delete removes from view, Shift+Delete deletes from model, J/K select next/previous, arrows move, Enter connects, F fits, G toggles snap, L arranges, P toggles the palette, I toggles the inspector."
          >
            <MarkerDefs prefix={markerPrefix} theme={theme} />
            <ReactFlow<ArchimateNode, ArchimateEdge>
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeDragStop={onNodeDragStop}
              onConnectStart={onConnectStart}
              onConnectEnd={onConnectEnd}
              onEdgeDoubleClick={onEdgeDoubleClick}
              connectionMode={ConnectionMode.Strict}
              connectionLineType={ConnectionLineType.Straight}
              elevateNodesOnSelect={false}
              snapToGrid={snapOn}
              snapGrid={[16, 16]}
              deleteKeyCode={null}
              selectionKeyCode="Shift"
              multiSelectionKeyCode={['Meta', 'Control']}
              zoomOnDoubleClick={false}
              minZoom={0.2}
              maxZoom={3}
              fitView
              fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
              proOptions={{ hideAttribution: true }}
              colorMode={theme.id === 'dark' ? 'dark' : 'light'}
            >
              {grid !== 'off' && <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="var(--canvas-grid-dot)" style={grid === 'light' ? { opacity: 0.4 } : undefined} />}
              {bandsOn && view.bands && view.bands.length > 0 && (
                <ViewportPortal>
                  <svg className="am-bands-underlay" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none', zIndex: -2 }}>
                    <BandUnderlay bands={view.bands} />
                  </svg>
                </ViewportPortal>
              )}
              <Controls showInteractive={false} />
            </ReactFlow>
            {edgeLabelEdit && (
              <input
                autoFocus
                className="am-edge-label-input nodrag nopan"
                style={{ left: edgeLabelEdit.x, top: edgeLabelEdit.y }}
                value={edgeLabelEdit.value}
                placeholder="Label…"
                aria-label="Connection label"
                onChange={(e) => setEdgeLabelEdit((s) => (s ? { ...s, value: e.target.value } : s))}
                onBlur={commitEdgeLabel}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    edgeLabelCancel.current = true;
                    e.currentTarget.blur();
                  }
                }}
              />
            )}
            {view.nodes.length === 0 && (
              <div className="canvas-empty">
                <h3>This view is empty</h3>
                <p>Drag a construct from the palette, or reuse an element from the Model tab.</p>
                {guided && (
                  <p className="hint">
                    Tip: after adding an element, use its Add or Connect from buttons for valid next steps. Drag one construct
                    onto another to nest it, and double-click a connection to label it. The <strong>?</strong> button lists every gesture.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
        {inspectorOpen && <PaneResizer width={inspectorWidth} onChange={setInspectorWidth} container={() => bodyRef.current} />}
        {inspectorOpen && <Inspector project={project} view={view} selectedIds={selection} tab={tab} onTab={setTabState} diagnostics={diagnostics} onRepair={onRepair} />}
      </div>

      {menu?.kind === 'connect' && sourceNode && targetNode && (
        <ConnectMenu
          x={menu.x}
          y={menu.y}
          edition={edition}
          sourceType={project.elements[sourceNode.conceptId].type}
          targetType={project.elements[targetNode.conceptId].type}
          sourceName={nameOf(project, sourceNode.conceptId)}
          targetName={nameOf(project, targetNode.conceptId)}
          guided={guidance !== 'expert'}
          onPick={(rel) => {
            setMenu(null);
            connect(sourceNode.id, rel, targetNode.id);
          }}
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'add' && anchorNode && project.elements[anchorNode.conceptId]?.type !== JUNCTION_TYPE && (
        <AddRelatedMenu
          x={menu.x}
          y={menu.y}
          edition={edition}
          anchorType={project.elements[anchorNode.conceptId].type}
          anchorName={nameOf(project, anchorNode.conceptId)}
          direction={menu.direction}
          guided={guided}
          onPick={(rel, typeId, direction) => {
            setMenu(null);
            addRelated(anchorNode.id, menu.at, rel, typeId, direction);
          }}
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'gestures' && (
        <PopoverMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} label="Canvas gestures" width={360}>
          <dl className="gesture-list">
            {(
              [
                ['Connect', 'Drag from a blue handle on an element to another element, or to empty canvas to add a related one.'],
                ['Nest', 'Drag a construct onto another to place it inside. This records the structural relationship the pair allows — composition, aggregation, assignment or realization.'],
                ['Un-nest', 'Drag a nested construct out. The relationship stays and is drawn as a connection line.'],
                ['Label a connection', 'Double-click the connection and type; Enter saves, Esc cancels.'],
                ['Bendpoint', '⌥/Alt+double-click a connection to add one; drag it to move, double-click it to remove.'],
                ['Rename element', 'Double-click the element and type.'],
                ['Resize', 'Drag an element’s edge. A container grows to fit its children and can be enlarged for more room.'],
              ] as const
            ).map(([term, desc]) => (
              <div key={term} className="gesture-list__row">
                <dt>{term}</dt>
                <dd>{desc}</dd>
              </div>
            ))}
          </dl>
        </PopoverMenu>
      )}
      {menu?.kind === 'arrange' && (
        <PopoverMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} label="Arrange view" width={320}>
          {(
            [
              ['domain-bands', 'vertical'],
              ['domain-bands', 'horizontal'],
              ['layered', 'vertical'],
              ['layered', 'horizontal'],
              ['tree', 'vertical'],
              ['grid', 'vertical'],
            ] as const
          ).map(([kind, orientation]) => (
            <button key={`${kind}-${orientation}`} type="button" className="menu__item menu__item--stack" title={LAYOUT_CONVENTIONS[kind]} onClick={() => (arrange(kind, orientation), setMenu(null))}>
              <span>
                {ARRANGE_LABELS[kind]}
                {kind === 'domain-bands' || kind === 'layered' ? (orientation === 'vertical' ? ' · top to bottom' : ' · left to right') : ''}
              </span>
              <span className="menu__hint">{LAYOUT_CONVENTIONS[kind]}</span>
            </button>
          ))}
          <div className="menu__sep" role="separator" />
          <button type="button" className="menu__item menu__item--stack" onClick={() => (routeAround(), setMenu(null))}>
            <span>Route connections around elements</span>
            <span className="menu__hint">Adds right-angled bends to connections that run through another element. Elements stay where they are; other connections keep their bends.</span>
          </button>
        </PopoverMenu>
      )}
      {menu?.kind === 'export' && (
        <PopoverMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} label="Export" width={300}>
          <button type="button" className="menu__item" onClick={() => (exportViewSvg(project, view, 'light'), setMenu(null))}>
            SVG (colour)
          </button>
          <button type="button" className="menu__item" onClick={() => (exportViewSvg(project, view, 'print'), setMenu(null))}>
            SVG (monochrome print)
          </button>
          <button type="button" className="menu__item" onClick={() => (void exportViewPng(project, view), setMenu(null))}>
            PNG (2×)
          </button>
          <div className="menu__sep" role="separator" />
          <button type="button" className="menu__item" onClick={() => (setArchiExport(true), setMenu(null))}>
            Whole model for Archi (ArchiMate 3.2)…
          </button>
        </PopoverMenu>
      )}
      {archiExport && <ExportForArchi project={project} onClose={() => setArchiExport(false)} />}
      {connectDialog && project.elements[connectDialog.anchorId] && (
        <ConnectDialog
          project={project}
          anchorId={connectDialog.anchorId}
          direction={connectDialog.direction}
          candidateIds={[...new Set(view.nodes.map((n) => n.conceptId))].filter((id) => project.elements[id]?.type !== JUNCTION_TYPE)}
          onClose={() => setConnectDialog(null)}
          onCommit={(s, rel, t) => {
            setConnectDialog(null);
            const so = view.nodes.find((n) => n.conceptId === s);
            const to = view.nodes.find((n) => n.conceptId === t);
            if (so && to) connect(so.id, rel, to.id);
          }}
        />
      )}
      {deleteIds && deleteIds.length > 0 && (
        <DeleteFromModelDialog
          project={project}
          conceptIds={deleteIds}
          onClose={() => setDeleteIds(null)}
          onConfirm={() => {
            const ids = deleteIds;
            setDeleteIds(null);
            if (commit('Delete from model', (p) => deleteFromModel(p, ids))) {
              select([], 'modeler');
              toast(`Deleted ${ids.length} concept(s) from the model.`, 'info', { label: 'Undo', run: undo });
            }
          }}
        />
      )}
    </div>
  );
}

/** Sentence about connections routing could not fix (very large views, or the routing work limit), with a leading space; empty otherwise. */
function routingNote(project: Project, viewId: string): string {
  const v = project.views.find((x) => x.id === viewId);
  if (!v) return '';
  if (v.nodes.length > ROUTE_MAX_NODES) return ` Connections are not routed in views with more than ${ROUTE_MAX_NODES.toLocaleString('en')} elements.`;
  const left = blockedViewConnections(project, v).length;
  return left ? ` ${left} connection${left === 1 ? ' still runs' : 's still run'} through elements: move elements apart, or add bendpoints by hand.` : '';
}

type Cached<T> = { inputs: unknown[]; value: T };

/** The cached value for `id` when every input is identical (Object.is), else a fresh one; records it in `next`. */
function reuse<T>(prev: Map<string, Cached<T>>, next: Map<string, Cached<T>>, id: string, inputs: unknown[], make: () => T): T {
  const hit = prev.get(id);
  const entry = hit && hit.inputs.length === inputs.length && hit.inputs.every((x, i) => Object.is(x, inputs[i])) ? hit : { inputs, value: make() };
  next.set(id, entry);
  return entry.value;
}

/** Zoom level in its own component, so panning and zooming do not re-render the whole Modeler. */
function ZoomReadout() {
  const zoom = useStore((s) => s.transform[2]);
  return (
    <span className="num subtle zoom-readout" aria-label="Zoom level">
      {Math.round(zoom * 100)}%
    </span>
  );
}

/** A boolean UI preference remembered in this browser (panel visibility). */
function usePersistentToggle(key: string, initial: boolean): [boolean, (v: boolean | ((o: boolean) => boolean)) => void] {
  const [value, setValue] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem(key);
      return v === null ? initial : v === '1';
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (v: boolean | ((o: boolean) => boolean)) =>
      setValue((o) => {
        const next = typeof v === 'function' ? v(o) : v;
        try {
          localStorage.setItem(key, next ? '1' : '0');
        } catch {
          /* storage unavailable: keep it for this session only */
        }
        return next;
      }),
    [key],
  );
  return [value, set];
}
