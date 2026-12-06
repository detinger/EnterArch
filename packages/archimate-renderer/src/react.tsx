import { createElement, useId, useMemo, type ReactNode } from 'react';
import { typeLabel, type Project, type View } from '@hexarch/archimate-core';
import type { NotationTheme, SvgNode } from '@hexarch/archimate-notation';
import { elementPrimitive, markerDefs, relationshipPrimitive, type ElementPrimitiveInput } from './primitives.ts';
import { buildScene, type Scene } from './scene.ts';

/** React adapter for SvgNode trees. */
export function toReact(node: SvgNode | string, key?: string | number): ReactNode {
  if (typeof node === 'string') return node;
  const props: Record<string, unknown> = { key };
  for (const [k, v] of Object.entries(node.attrs)) if (v !== undefined) props[k] = v;
  return createElement(node.tag, props, ...(node.children ?? []).map((c, i) => toReact(c, i)));
}

export function SvgNodeView({ node }: { node: SvgNode }) {
  return <>{toReact(node)}</>;
}

/** A single element symbol in its own <svg>, e.g. inside a React Flow node or palette. */
export function ElementSymbol(props: Omit<ElementPrimitiveInput, 'x' | 'y'> & { title?: string; className?: string }) {
  const { title, className, ...input } = props;
  const node = useMemo(() => elementPrimitive(input), [input.typeId, input.label, input.w, input.h, input.theme, input.variant, input.domainContext, input.junctionType, input.nested]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <svg
      className={className}
      width={input.w}
      height={input.h}
      viewBox={`-1 -1 ${input.w + 2} ${input.h + 2}`}
      overflow="visible"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {toReact(node)}
    </svg>
  );
}

/** Small preview for palettes and lists. */
export function TypePreview({ typeId, theme, size = 34 }: { typeId: string; theme: NotationTheme; size?: number }) {
  const w = size;
  const h = Math.round(size * 0.64);
  return <ElementSymbol typeId={typeId} label="" w={w} h={h} theme={theme} />;
}

/** Hidden <svg> carrying end markers for every relationship drawn by this surface. */
export function MarkerDefs({ prefix, theme }: { prefix: string; theme: NotationTheme }) {
  return (
    <svg width="0" height="0" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }} aria-hidden="true" focusable="false">
      {toReact(markerDefs(prefix, theme))}
    </svg>
  );
}

export function useMarkerPrefix(): string {
  return `am${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
}

/** Analysis/simulation overlay mark: drawn outside the notation, never part of it. */
export interface OverlayMark {
  color: string;
  /** Short text (value, time, depth); rendered in the text colour, not the mark colour. */
  label?: string;
  /** Dashed ring, e.g. for missing values. */
  dashed?: boolean;
}

export interface ViewDiagramProps {
  project: Project;
  view: View;
  theme: NotationTheme;
  selectedConceptIds?: ReadonlySet<string>;
  /** Overlay styling per concept id (analysis/simulation); drawn outside the notation. */
  overlay?: ReadonlyMap<string, OverlayMark>;
  dimUnhighlighted?: boolean;
  onSelectConcept?: (conceptId: string, additive: boolean) => void;
  className?: string;
  /** Optional transform for pan/zoom surfaces. */
  transform?: string;
  /** Set width/height to the scene bounds (1 unit = 1 CSS px); hosts can cap with max-width. */
  naturalSize?: boolean;
  /** Drawn beneath the diagram in diagram coordinates (e.g. generated-view domain bands). */
  underlay?: ReactNode;
  /** Extra boxes the viewBox must include (e.g. underlay band boxes). */
  extendBounds?: { x: number; y: number; w: number; h: number }[];
  scene?: Scene;
}

/**
 * Read-only diagram (viewer, previews, lessons). Uses the same scene and primitives
 * as SVG export; selection and overlays are separate layers outside the notation.
 */
export function ViewDiagram(props: ViewDiagramProps) {
  const { project, view, theme, selectedConceptIds, overlay, onSelectConcept } = props;
  const prefix = useMarkerPrefix();
  const scene = useMemo(() => props.scene ?? buildScene(project, view), [props.scene, project, view]);
  const b = useMemo(() => {
    const extra = props.extendBounds ?? [];
    if (!extra.length) return scene.bounds;
    const all = [scene.bounds, ...extra.map((e) => ({ x: e.x - 20, y: e.y - 20, w: e.w + 40, h: e.h + 40 }))];
    const x = Math.min(...all.map((r) => r.x));
    const y = Math.min(...all.map((r) => r.y));
    return { x, y, w: Math.max(...all.map((r) => r.x + r.w)) - x, h: Math.max(...all.map((r) => r.y + r.h)) - y };
  }, [scene.bounds, props.extendBounds]);
  const dim = (id: string) => (props.dimUnhighlighted && overlay && !overlay.has(id) ? 0.35 : 1);
  const select = (id: string) => (e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; stopPropagation: () => void }) => {
    e.stopPropagation();
    onSelectConcept?.(id, e.shiftKey || e.metaKey || e.ctrlKey);
  };
  const key = (id: string) => (e: { key: string; preventDefault: () => void; shiftKey: boolean }) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelectConcept?.(id, e.shiftKey);
    }
  };
  const nodeEl = (nd: Scene['nodes'][number]) => {
    const sel = selectedConceptIds?.has(nd.conceptId);
    const ov = overlay?.get(nd.conceptId);
    return (
      <g
        key={nd.occurrenceId}
        className="am-node"
        opacity={dim(nd.conceptId)}
        onClick={onSelectConcept ? select(nd.conceptId) : undefined}
        onKeyDown={onSelectConcept ? key(nd.conceptId) : undefined}
        tabIndex={onSelectConcept ? 0 : undefined}
        role={onSelectConcept ? 'button' : undefined}
        aria-label={`${nd.label || 'Unnamed'} (${nd.missing ? 'missing element' : typeLabel(project.edition, nd.typeId)})`}
        aria-pressed={onSelectConcept ? Boolean(sel) : undefined}
        style={{ cursor: onSelectConcept ? 'pointer' : undefined }}
      >
        {ov && (
          <rect x={nd.box.x - 5} y={nd.box.y - 5} width={nd.box.w + 10} height={nd.box.h + 10} rx={6} fill="none" style={{ stroke: ov.color }} strokeWidth={3} strokeDasharray={ov.dashed ? '5 3' : undefined} className="am-overlay" />
        )}
        {toReact(elementPrimitive({ typeId: nd.typeId, label: nd.label, x: nd.box.x, y: nd.box.y, w: nd.box.w, h: nd.box.h, theme, variant: nd.variant, domainContext: nd.domainContext, junctionType: nd.junctionType, nested: nd.nested }))}
        {sel && (
          <rect x={nd.box.x - 3} y={nd.box.y - 3} width={nd.box.w + 6} height={nd.box.h + 6} rx={4} fill="none" style={{ stroke: "var(--canvas-selection, #1f5f8b)" }} strokeWidth={2} strokeDasharray="4 2" className="am-selection" />
        )}
        {ov?.label && (
          <text x={nd.box.x + nd.box.w} y={nd.box.y - 8} textAnchor="end" fontSize={10} fontFamily="ui-monospace, monospace" style={{ fill: 'var(--text-muted, #4a5563)' }} className="am-overlay-label">
            {ov.label}
          </text>
        )}
      </g>
    );
  };
  return (
    <svg className={props.className} viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`} width={props.naturalSize ? b.w : undefined} height={props.naturalSize ? b.h : undefined} role="group" aria-label={`Diagram: ${view.name}`}>
      <defs>{toReact(markerDefs(prefix, theme))}</defs>
      <g transform={props.transform}>
        {props.underlay}
        {scene.nodes.filter((nd) => nd.typeId === 'grouping').map(nodeEl)}
        {scene.nodes.filter((nd) => nd.typeId !== 'grouping').map(nodeEl)}
        {/* Connections above elements, as in Archi: a line that crosses a box stays visible. */}
        {scene.connections.map((c) => {
          const sel = selectedConceptIds?.has(c.relationshipId);
          return (
            <g
              key={c.occurrenceId}
              opacity={dim(c.relationshipId)}
              onClick={onSelectConcept ? select(c.relationshipId) : undefined}
              style={{ cursor: onSelectConcept ? 'pointer' : undefined }}
              className={sel ? 'am-rel-selected' : undefined}
            >
              <path d={c.points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')} stroke="transparent" strokeWidth={12} fill="none" />
              {sel && <path d={c.points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')} style={{ stroke: "var(--canvas-selection, #1f5f8b)" }} strokeOpacity={0.35} strokeWidth={6} fill="none" />}
              {overlay?.get(c.relationshipId) && <path className="am-overlay" d={c.points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ")} style={{ stroke: overlay.get(c.relationshipId)!.color }} strokeOpacity={0.45} strokeWidth={7} fill="none" />}
              {toReact(
                relationshipPrimitive({
                  typeId: c.typeId,
                  points: c.points,
                  theme,
                  markerPrefix: prefix,
                  label: c.label,
                  accessMode: c.accessMode,
                  directed: c.directed,
                  influenceStrength: c.influenceStrength,
                  sourceMultiplicity: c.sourceMultiplicity,
                  targetMultiplicity: c.targetMultiplicity,
                }),
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
