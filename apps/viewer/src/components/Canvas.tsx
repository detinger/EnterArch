import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Funnel, Maximize, Minus, Plus } from 'lucide-react';
import { getEdition, isEditionSupported, type DomainId, type Project, type RelationshipTypeId, type View } from '@enterarch/archimate-core';
import type { NotationTheme } from '@enterarch/archimate-notation';
import { ViewDiagram, buildScene, type OverlayMark, type Scene } from '@enterarch/archimate-renderer';
import { applyViewFilter } from '@enterarch/archimate-views';
import { domainName, elementDomain, safeTypeLabel } from '../model-index.ts';

export interface Filters {
  domains: DomainId[];
  relationshipTypes: RelationshipTypeId[];
}

export interface FocusRequest {
  conceptId: string;
  nonce: number;
}

interface Viewport {
  zoom: number;
  x: number;
  y: number;
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;
const FIT_PADDING = 32;
const PAN_STEP = 48;
const DRAG_THRESHOLD = 4;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export function Canvas(props: {
  project: Project;
  view: View;
  theme: NotationTheme;
  selectedId: string | null;
  onSelect: (conceptId: string | null) => void;
  filters: Filters;
  onFiltersChange: (filters: Filters) => void;
  focusRequest: FocusRequest | null;
  /** Replay marks (simulation output, drawn outside the notation); unmarked concepts are dimmed. */
  overlay?: ReadonlyMap<string, OverlayMark>;
}) {
  const { project, view, theme, filters } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Viewport>({ zoom: 1, x: 0, y: 0 });
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const [panning, setPanning] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const scene = useMemo(() => buildScene(project, view), [project, view]);
  const filterResult = useMemo(
    () => applyViewFilter(project, view, { domains: filters.domains, relationshipTypes: filters.relationshipTypes }),
    [project, view, filters],
  );
  // Keep the full-view bounds so the layout does not jump while filtering.
  const visibleScene = useMemo<Scene>(
    () => ({
      ...scene,
      nodes: scene.nodes.filter((n) => filterResult.visibleNodeIds.has(n.occurrenceId)),
      connections: scene.connections.filter((c) => filterResult.visibleConnectionIds.has(c.occurrenceId)),
    }),
    [scene, filterResult],
  );
  const selected = useMemo(() => new Set(props.selectedId ? [props.selectedId] : []), [props.selectedId]);
  const b = scene.bounds;

  // ── Viewport maths ────────────────────────────────────────────────────
  const size = () => {
    const el = containerRef.current;
    return el ? { w: el.clientWidth, h: el.clientHeight } : { w: 0, h: 0 };
  };
  const fitViewport = useCallback((): Viewport => {
    const { w, h } = size();
    if (!w || !h) return viewportRef.current;
    const zoom = clampZoom(Math.min((w - FIT_PADDING * 2) / b.w, (h - FIT_PADDING * 2) / b.h, 1.5));
    return { zoom, x: (w - b.w * zoom) / 2, y: (h - b.h * zoom) / 2 };
  }, [b.w, b.h]);
  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    setViewport((vp) => {
      const { w, h } = size();
      const px = cx ?? w / 2;
      const py = cy ?? h / 2;
      const zoom = clampZoom(vp.zoom * factor);
      const k = zoom / vp.zoom;
      return { zoom, x: px - (px - vp.x) * k, y: py - (py - vp.y) * k };
    });
  }, []);
  const fit = useCallback(() => setViewport(fitViewport()), [fitViewport]);
  const panBy = (dx: number, dy: number) => setViewport((vp) => ({ ...vp, x: vp.x + dx, y: vp.y + dy }));

  // Fit on view change; centre on a requested concept (search, inspector links).
  const lastViewId = useRef<string | null>(null);
  const lastNonce = useRef<number | null>(null);
  useLayoutEffect(() => {
    let vp = viewportRef.current;
    if (lastViewId.current !== view.id) {
      vp = fitViewport();
      lastViewId.current = view.id;
    }
    const req = props.focusRequest;
    if (req && req.nonce !== lastNonce.current) {
      lastNonce.current = req.nonce;
      const node = scene.nodes.find((n) => n.conceptId === req.conceptId);
      const conn = scene.connections.find((c) => c.relationshipId === req.conceptId);
      const { w, h } = size();
      let target: { x: number; y: number } | undefined;
      if (node) target = { x: node.box.x + node.box.w / 2, y: node.box.y + node.box.h / 2 };
      else if (conn?.points.length) {
        const pts = conn.points;
        target = { x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2 };
      }
      if (target && w && h) {
        const zoom = vp.zoom < 0.6 ? 1 : vp.zoom;
        vp = { zoom, x: w / 2 - (target.x - b.x) * zoom, y: h / 2 - (target.y - b.y) * zoom };
      }
    }
    if (vp !== viewportRef.current) setViewport(vp);
  }, [view.id, props.focusRequest, fitViewport, scene, b.x, b.y]);

  // Wheel zoom needs a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * rect.height : e.deltaY;
      zoomAt(Math.exp(-delta * 0.0015), e.clientX - rect.left, e.clientY - rect.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // ── Pointer panning (capture only once a drag starts, so clicks still select) ──
  const drag = useRef<{ id: number; sx: number; sy: number; vx: number; vy: number; moving: boolean } | null>(null);
  const suppressClick = useRef(false);
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, vx: viewport.x, vy: viewport.y, moving: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moving) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      d.moving = true;
      setPanning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setViewport((vp) => ({ ...vp, x: d.vx + dx, y: d.vy + dy }));
  };
  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (d.moving) {
      suppressClick.current = true;
      setPanning(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    }
    drag.current = null;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.shiftKey ? PAN_STEP * 4 : PAN_STEP;
    switch (e.key) {
      case '+':
      case '=':
        zoomAt(1.2);
        break;
      case '-':
      case '_':
        zoomAt(1 / 1.2);
        break;
      case '0':
        fit();
        break;
      case 'ArrowLeft':
        panBy(step, 0);
        break;
      case 'ArrowRight':
        panBy(-step, 0);
        break;
      case 'ArrowUp':
        panBy(0, step);
        break;
      case 'ArrowDown':
        panBy(0, -step);
        break;
      case 'Escape':
        if (!props.selectedId) return;
        props.onSelect(null);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  // ── Filters ───────────────────────────────────────────────────────────
  const domainOptions = useMemo(() => {
    const present = new Set<DomainId>(filters.domains);
    for (const n of view.nodes) {
      const e = project.elements[n.conceptId];
      const d = e ? elementDomain(project, e) : undefined;
      if (d) present.add(d);
    }
    const order = isEditionSupported(project.edition) ? getEdition(project.edition).domains.map((d) => d.id) : [];
    return [...present].sort((a, b2) => order.indexOf(a) - order.indexOf(b2));
  }, [project, view, filters.domains]);
  const relationshipOptions = useMemo(() => {
    const present = new Set<RelationshipTypeId>(filters.relationshipTypes);
    for (const c of view.connections) {
      const r = project.relationships[c.relationshipId];
      if (r) present.add(r.type);
    }
    return [...present].sort((a, b2) => safeTypeLabel(project, a).localeCompare(safeTypeLabel(project, b2)));
  }, [project, view, filters.relationshipTypes]);
  const activeFilters = filters.domains.length + filters.relationshipTypes.length;
  const hiddenByType = filterResult.hiddenConnections.filter((h) => h.reason === 'relationship-type').length;
  const hiddenByEndpoint = filterResult.hiddenConnections.length - hiddenByType;

  const zoomPercent = Math.round(viewport.zoom * 100);
  const gridSize = 16 * viewport.zoom;

  return (
    <div className="vw-canvas-wrap">
      <div className="vw-toolbar" role="toolbar" aria-label="Diagram controls">
        <h2 className="vw-toolbar__title" title={view.name}>
          {view.name || 'Untitled view'}
        </h2>
        <div className="vw-toolbar__group">
          <button type="button" className="btn btn--sm" aria-pressed={filtersOpen} aria-controls="vw-filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)}>
            <Funnel size={14} aria-hidden="true" />
            Filters{activeFilters ? <span className="badge badge--primary num">{activeFilters}</span> : null}
          </button>
          <span className="vw-toolbar__sep" aria-hidden="true" />
          <button type="button" className="btn btn--sm btn--icon" aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoomAt(1 / 1.2)}>
            <Minus size={14} aria-hidden="true" />
          </button>
          <output className="vw-zoom num" aria-label={`Zoom ${zoomPercent}%`}>
            {zoomPercent}%
          </output>
          <button type="button" className="btn btn--sm btn--icon" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomAt(1.2)}>
            <Plus size={14} aria-hidden="true" />
          </button>
          <button type="button" className="btn btn--sm" title="Fit to view (0)" onClick={fit}>
            <Maximize size={14} aria-hidden="true" />
            Fit
          </button>
        </div>
      </div>

      {filtersOpen && (
        <div id="vw-filters" className="vw-filters" role="group" aria-label="Filters">
          <div className="vw-filters__row">
            <span className="vw-label">Domains</span>
            <div className="cluster vw-chips">
              {domainOptions.length === 0 && <span className="hint">No classified elements in this view.</span>}
              {domainOptions.map((d) => (
                <button key={d} type="button" className="chip" aria-pressed={filters.domains.includes(d)} onClick={() => props.onFiltersChange({ ...filters, domains: toggle(filters.domains, d) })}>
                  {domainName(project, d)}
                </button>
              ))}
            </div>
          </div>
          <div className="vw-filters__row">
            <span className="vw-label">Relationships</span>
            <div className="cluster vw-chips">
              {relationshipOptions.length === 0 && <span className="hint">No relationships in this view.</span>}
              {relationshipOptions.map((t) => (
                <button key={t} type="button" className="chip" aria-pressed={filters.relationshipTypes.includes(t)} onClick={() => props.onFiltersChange({ ...filters, relationshipTypes: toggle(filters.relationshipTypes, t) })}>
                  {safeTypeLabel(project, t)}
                </button>
              ))}
            </div>
          </div>
          <div className="vw-filters__summary">
            <p className="hint" aria-live="polite">
              {activeFilters === 0
                ? 'No filters: selecting chips shows only the chosen domains or relationship types.'
                : `Showing ${filterResult.visibleNodeIds.size} of ${plural(view.nodes.length, 'element')} and ${filterResult.visibleConnectionIds.size} of ${plural(view.connections.length, 'relationship')}. ` +
                  (filterResult.hiddenConnections.length
                    ? `Hidden relationships: ${hiddenByType} by relationship type, ${hiddenByEndpoint} because an endpoint is hidden.`
                    : 'No relationships hidden.')}
            </p>
            {activeFilters > 0 && (
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => props.onFiltersChange({ domains: [], relationshipTypes: [] })}>
                Clear filters
              </button>
            )}
          </div>
        </div>
      )}

      <div
        id="vw-canvas"
        ref={containerRef}
        className={`vw-canvas${panning ? ' is-panning' : ''}`}
        tabIndex={0}
        role="region"
        aria-label={`Diagram canvas: ${view.name}. Drag or use arrow keys to pan, plus and minus to zoom, 0 to fit, Tab to move between elements.`}
        aria-describedby="vw-canvas-help"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(e) => {
          if (suppressClick.current) {
            suppressClick.current = false;
            e.stopPropagation();
            e.preventDefault();
          }
        }}
        onClick={() => props.onSelect(null)}
        onKeyDown={onKeyDown}
        style={{ backgroundSize: `${gridSize}px ${gridSize}px`, backgroundPosition: `${viewport.x - b.x * viewport.zoom}px ${viewport.y - b.y * viewport.zoom}px` }}
      >
        <div className="vw-stage" style={{ width: b.w * viewport.zoom, height: b.h * viewport.zoom, transform: `translate(${viewport.x}px, ${viewport.y}px)` }}>
          <ViewDiagram
            project={project}
            view={view}
            scene={visibleScene}
            theme={theme}
            selectedConceptIds={selected}
            overlay={props.overlay}
            dimUnhighlighted={props.overlay !== undefined}
            onSelectConcept={(id) => props.onSelect(id)}
            className="vw-diagram"
          />
        </div>
        {view.nodes.length === 0 && <p className="vw-canvas__empty">This view is empty.</p>}
        {view.nodes.length > 0 && visibleScene.nodes.length === 0 && <p className="vw-canvas__empty">All elements are hidden by the filters.</p>}
      </div>
      <p id="vw-canvas-help" className="visually-hidden">
        Keyboard: arrow keys pan, plus and minus zoom, 0 fits the view, Escape clears the selection. Press Enter on an element to inspect it.
      </p>
    </div>
  );
}
