import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Handle, NodeResizer, NodeToolbar, Position, useInternalNode, useReactFlow, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react';
import { CircleHelp, Link, Plus, Unlink } from 'lucide-react';
import { JUNCTION_TYPE, typeLabel, type DomainId, type RelationshipType } from '@enterarch/archimate-core';
import { allowedRelationships } from '@enterarch/archimate-rules';
import { ElementSymbol, elementSilhouette, relationshipPrimitive, routeConnection, toReact, type Pt } from '@enterarch/archimate-renderer';
import { useStudio } from '../state/store.ts';
import { useNotationTheme } from '../lib/util.ts';

export type ArchimateNodeData = {
  conceptId: string;
  typeId: string;
  label: string;
  variant: 'box' | 'icon';
  domainContext?: DomainId;
  junctionType?: 'and' | 'or';
  occurrences: number;
  single: boolean;
  locked: boolean;
  /** This node contains nested children in the current view; draw it as a container. */
  isContainer: boolean;
  onPad?: (action: 'add' | 'connect-from' | 'connect-to' | 'explain', occurrenceId: string) => void;
  onResized?: (occurrenceId: string, box: { x: number; y: number; w: number; h: number }) => void;
  onRename?: (conceptId: string, name: string) => void;
};
export type ArchimateNode = Node<ArchimateNodeData, 'archimate'>;

export type ArchimateEdgeData = {
  relationshipId: string;
  typeId: RelationshipType;
  label: string;
  accessMode?: 'access' | 'read' | 'write' | 'readwrite';
  directed?: boolean;
  influenceStrength?: string;
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
  bendpoints: Pt[];
  markerPrefix: string;
  onBendpoints?: (connectionId: string, points: Pt[]) => void;
};
export type ArchimateEdge = Edge<ArchimateEdgeData, 'archimate'>;

/**
 * React Flow node backed by the shared primitive registry. Selection, compatibility cues
 * and the context pad sit outside the normative symbol (STYLE.md 8).
 */
export const ArchimateNodeView = memo(function ArchimateNodeView({ id, data, selected, width, height }: NodeProps<ArchimateNode>) {
  const theme = useNotationTheme();
  const edition = useStudio((s) => s.history?.present.edition ?? 'archimate-4');
  const connectingFrom = useStudio((s) => s.connectingFromType);
  const w = width ?? 120;
  const h = height ?? 55;
  let cue: 'compatible' | 'incompatible' | null = null;
  if (connectingFrom) {
    const rels = allowedRelationships(edition, connectingFrom, data.typeId).filter((r) => r !== 'association');
    cue = rels.length > 0 ? 'compatible' : 'incompatible';
  }
  const isJunction = data.typeId === JUNCTION_TYPE;
  const label = `${data.label || 'Unnamed'}, ${isJunction ? `${data.junctionType ?? 'and'} junction` : typeLabel(edition, data.typeId)}`;

  // Double-click the element to rename it inline (STYLE.md 8); junctions and missing elements have no name.
  const canRename = !!data.onRename && !data.locked && !isJunction && data.typeId !== 'missing';
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);
  const startEdit = () => {
    if (!canRename) return;
    setDraft(data.label);
    setEditing(true);
  };
  const commitEdit = () => {
    setEditing(false);
    const name = draft.trim();
    if (name && name !== data.label) data.onRename?.(data.conceptId, name);
  };

  return (
    <div
      className={`am-rf-node${selected ? ' is-selected' : ''}${cue ? ` am-cue-${cue}` : ''}${data.isContainer ? ' am-rf-node--container' : ''}`}
      style={{ width: w, height: h }}
      aria-label={label}
      title={label}
      onDoubleClick={(e) => {
        if (!canRename) return;
        e.stopPropagation();
        startEdit();
      }}
    >
      {editing && (
        <input
          ref={inputRef}
          autoFocus
          className="am-rename-input nodrag nopan"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitEdit}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              commitEdit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditing(false);
            }
          }}
        />
      )}
      {/* Containers size themselves to their nested children, so manual resize is turned off for them. */}
      <NodeResizer isVisible={selected && data.single && !data.locked && !data.isContainer} minWidth={isJunction ? 10 : 40} minHeight={isJunction ? 10 : 28} keepAspectRatio={isJunction}
        onResizeEnd={(_, p) => data.onResized?.(id, { x: p.x, y: p.y, w: p.width, h: p.height })} lineClassName="am-resize-line" handleClassName="am-resize-handle" />
      <ElementSymbol typeId={data.typeId} label={data.label} w={w} h={h} theme={theme} variant={data.variant} domainContext={data.domainContext} junctionType={data.junctionType} nested={data.isContainer} />
      {selected && !editing && (() => {
        const sil = elementSilhouette(data.typeId, w, h, { variant: data.variant, pad: 0 });
        // Same viewBox as ElementSymbol so the outline maps 1:1 onto the drawn shape.
        return (
          <svg className="am-selection-outline" width={w} height={h} viewBox={`-1 -1 ${w + 2} ${h + 2}`} overflow="visible" aria-hidden="true" focusable="false">
            {'circle' in sil ? <circle cx={sil.circle.cx} cy={sil.circle.cy} r={sil.circle.r} /> : <path d={sil.path} />}
          </svg>
        );
      })()}
      {data.occurrences > 1 && (
        <span className="am-occ-badge" title={`This element appears ${data.occurrences} times in this view`}>
          ×{data.occurrences}
        </span>
      )}
      {cue && (
        <span className={`am-cue am-cue--${cue}`} aria-hidden="true">
          {cue === 'compatible' ? 'Compatible' : 'Incompatible'}
        </span>
      )}
      {/* Source handles on all four sides — connections are floating, so the side chosen only sets the drag start. */}
      <Handle id="src-right" type="source" position={Position.Right} className="am-handle am-handle--right" title="Drag to connect" />
      <Handle id="src-left" type="source" position={Position.Left} className="am-handle am-handle--left" title="Drag to connect" />
      <Handle id="src-top" type="source" position={Position.Top} className="am-handle am-handle--top" title="Drag to connect" />
      <Handle id="src-bottom" type="source" position={Position.Bottom} className="am-handle am-handle--bottom" title="Drag to connect" />
      {/* Edges are floating (clipped at the node box); React Flow still needs a target handle to mount them. */}
      <Handle type="target" position={Position.Left} className="am-handle-target" isConnectable={false} aria-hidden="true" />
      {data.onPad && (
        <NodeToolbar isVisible={selected && data.single} position={Position.Top} className="am-context-pad" align="center">
          <button type="button" className="btn btn--sm" onClick={() => data.onPad?.('add', id)} title="Add a related element">
            <Plus size={14} aria-hidden="true" /> Add
          </button>
          {!isJunction && (
            <>
              <button type="button" className="btn btn--sm" onClick={() => data.onPad?.('connect-from', id)} title="Connect from this element">
                <Link size={14} aria-hidden="true" /> Connect from
              </button>
              <button type="button" className="btn btn--sm" onClick={() => data.onPad?.('connect-to', id)} title="Connect to this element">
                <Unlink size={14} aria-hidden="true" /> Connect to
              </button>
              <button type="button" className="btn btn--sm" onClick={() => data.onPad?.('explain', id)} title="Explain construct">
                <CircleHelp size={14} aria-hidden="true" /> Explain
              </button>
            </>
          )}
        </NodeToolbar>
      )}
    </div>
  );
});

function nodeBox(n: ReturnType<typeof useInternalNode>) {
  if (!n) return null;
  return { x: n.internals.positionAbsolute.x, y: n.internals.positionAbsolute.y, w: n.measured.width ?? n.width ?? 120, h: n.measured.height ?? n.height ?? 55 };
}

export const ArchimateEdgeView = memo(function ArchimateEdgeView({ id, source, target, data, selected }: EdgeProps<ArchimateEdge>) {
  const theme = useNotationTheme();
  const s = useInternalNode(source);
  const t = useInternalNode(target);
  const { screenToFlowPosition } = useReactFlow();
  const [live, setLive] = useState<Pt[] | null>(null);
  const dragIndex = useRef<number | null>(null);
  const sb = nodeBox(s);
  const tb = nodeBox(t);
  if (!sb || !tb || !data) return null;
  const bends = live ?? data.bendpoints;
  const points = routeConnection(sb, tb, bends, {
    source: s?.type === 'archimate' && (s.data as ArchimateNodeData).typeId === JUNCTION_TYPE ? 'circle' : 'rect',
    target: t?.type === 'archimate' && (t.data as ArchimateNodeData).typeId === JUNCTION_TYPE ? 'circle' : 'rect',
  });
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
  const prim = relationshipPrimitive({
    typeId: data.typeId,
    points,
    theme,
    markerPrefix: data.markerPrefix,
    label: data.label,
    accessMode: data.accessMode,
    directed: data.directed,
    influenceStrength: data.influenceStrength,
    sourceMultiplicity: data.sourceMultiplicity,
    targetMultiplicity: data.targetMultiplicity,
  });

  const onDown = (i: number) => (e: ReactPointerEvent<SVGCircleElement>) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    dragIndex.current = i;
    setLive([...data.bendpoints]);
  };
  const onMove = (e: ReactPointerEvent<SVGCircleElement>) => {
    if (dragIndex.current === null || !live) return;
    const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const next = [...live];
    next[dragIndex.current] = { x: Math.round(p.x), y: Math.round(p.y) };
    setLive(next);
  };
  const onUp = () => {
    if (dragIndex.current !== null && live) data.onBendpoints?.(id, live);
    dragIndex.current = null;
    setLive(null);
  };

  return (
    <g className={`am-rf-edge${selected ? ' is-selected' : ''}`} data-relationship={data.relationshipId}>
      <path d={d} fill="none" stroke="transparent" strokeWidth={14} className="react-flow__edge-interaction" />
      {selected && <path d={d} fill="none" stroke="var(--canvas-selection)" strokeOpacity={0.3} strokeWidth={6} />}
      {toReact(prim)}
      {selected &&
        bends.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={5}
            className="am-bendpoint nodrag nopan"
            onPointerDown={onDown(i)}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onDoubleClick={(e) => {
              e.stopPropagation();
              data.onBendpoints?.(id, data.bendpoints.filter((_, j) => j !== i));
            }}
          >
            <title>Drag to move; double-click to remove the bendpoint</title>
          </circle>
        ))}
    </g>
  );
});

export const nodeTypes = { archimate: ArchimateNodeView };
export const edgeTypes = { archimate: ArchimateEdgeView };
