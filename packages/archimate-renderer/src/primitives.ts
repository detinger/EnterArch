import type { DomainId, RelationshipTypeId } from '@hexarch/archimate-core';
import {
  ELEMENT_NOTATION_4,
  fillRoleFor,
  glyph,
  h,
  n,
  relationshipEnds,
  type EndKind,
  type NotationTheme,
  type SvgNode,
} from '@hexarch/archimate-notation';
import { along, polylineMidpoint, type Pt } from './geometry.ts';
import { LABEL_FONT_FAMILY, LABEL_FONT_SIZE, LABEL_LINE_HEIGHT, textWidth, WRAP_SAFETY, wrapText } from './text.ts';

/**
 * Pure primitive builders. Inputs are local coordinates; outputs are SvgNode trees.
 * Interaction adornments (selection, focus, analysis overlays) are NOT drawn here: they
 * belong to the surface and stay outside the normative outline (STYLE.md 8).
 */

export interface ElementPrimitiveInput {
  typeId: string;
  label: string;
  w: number;
  h: number;
  theme: NotationTheme;
  variant?: 'box' | 'icon';
  domainContext?: DomainId;
  junctionType?: 'and' | 'or';
  /** Draw at (x, y) instead of the origin. */
  x?: number;
  y?: number;
  /** Container holding nested nodes: keep the label in a top header so children stay visible. */
  nested?: boolean;
}

const GLYPH_SIZE = 14;
const PAD = 6;

function outlinePath(kind: string, x: number, y: number, w: number, hh: number): string {
  switch (kind) {
    case 'rounded': {
      const r = Math.min(8, hh / 4, w / 4);
      return `M${n(x + r)} ${n(y)} H${n(x + w - r)} A${n(r)} ${n(r)} 0 0 1 ${n(x + w)} ${n(y + r)} V${n(y + hh - r)} A${n(r)} ${n(r)} 0 0 1 ${n(x + w - r)} ${n(y + hh)} H${n(x + r)} A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y + hh - r)} V${n(y + r)} A${n(r)} ${n(r)} 0 0 1 ${n(x + r)} ${n(y)} Z`;
    }
    case 'chamfered': {
      const c = Math.min(8, hh / 4, w / 4);
      return `M${n(x + c)} ${n(y)} H${n(x + w - c)} L${n(x + w)} ${n(y + c)} V${n(y + hh - c)} L${n(x + w - c)} ${n(y + hh)} H${n(x + c)} L${n(x)} ${n(y + hh - c)} V${n(y + c)} Z`;
    }
    case 'deliverable': {
      const a = Math.min(8, hh / 5);
      return `M${n(x)} ${n(y)} H${n(x + w)} V${n(y + hh - a)} C${n(x + w * 0.75)} ${n(y + hh - a * 2.6)} ${n(x + w * 0.5)} ${n(y + hh + a * 0.8)} ${n(x)} ${n(y + hh - a * 0.4)} Z`;
    }
    default:
      return `M${n(x)} ${n(y)} H${n(x + w)} V${n(y + hh)} H${n(x)} Z`;
  }
}

/**
 * Silhouette of an element's outline, expanded outward by `pad` px. Pure geometry for the
 * surface to draw selection/focus adornments that hug the real shape (STYLE.md 8) — it carries
 * no stroke or fill. Junctions return a circle; icon-variant and other types return a path.
 */
export function elementSilhouette(
  typeId: string,
  w: number,
  hh: number,
  opts?: { variant?: 'box' | 'icon'; pad?: number },
): { circle: { cx: number; cy: number; r: number } } | { path: string } {
  const pad = opts?.pad ?? 3;
  const rec = ELEMENT_NOTATION_4[typeId];
  if (rec?.outline === 'junction') {
    return { circle: { cx: w / 2, cy: hh / 2, r: Math.min(w, hh) / 2 + pad } };
  }
  // object/product/grouping/unknown share the plain rectangle; icon variant hugs its bounding box.
  const kind = opts?.variant === 'icon' ? 'rect' : rec?.outline ?? 'rect';
  return { path: outlinePath(kind, -pad, -pad, w + pad * 2, hh + pad * 2) };
}

function labelLines(label: string, x: number, y: number, w: number, hh: number, theme: NotationTheme, opts: { align: 'middle' | 'start'; top: number; margin: number }): SvgNode | null {
  const maxLines = Math.max(1, Math.floor((hh - opts.top - 4) / LABEL_LINE_HEIGHT) + 1);
  const lines = wrapText(label, w - opts.margin * 2, maxLines);
  if (lines.length === 0) return null;
  const tx = opts.align === 'middle' ? x + w / 2 : x + opts.margin;
  return h(
    'text',
    {
      x: n(tx),
      y: n(y + opts.top),
      fontFamily: LABEL_FONT_FAMILY,
      fontSize: LABEL_FONT_SIZE,
      fill: theme.elementText,
      textAnchor: opts.align,
      className: 'am-label',
    },
    ...lines.map((line, i) => h('tspan', { x: n(tx), dy: i === 0 ? 0 : LABEL_LINE_HEIGHT }, line)),
  );
}

/**
 * True when `label` shows in full in an element of type `typeId` drawn as a plain (not container)
 * box of w × h: no ellipsis and no word broken with a hyphen. Same geometry as elementPrimitive.
 */
export function labelFits(typeId: string, label: string, w: number, hh: number): boolean {
  const rec = ELEMENT_NOTATION_4[typeId];
  if (!rec || rec.outline === 'junction') return true;
  const top = rec.outline === 'object' || rec.outline === 'product' ? Math.min(14, hh / 3) + 15 : 17;
  const margin = rec.glyph === 'none' ? PAD : GLYPH_SIZE + 6;
  const width = w - margin * 2;
  const maxLines = Math.max(1, Math.floor((hh - top - 4) / LABEL_LINE_HEIGHT) + 1);
  const words = label.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.some((word) => textWidth(word) > width)) return false;
  return wrapText(label, width, maxLines + 1).length <= maxLines;
}

export function elementPrimitive(input: ElementPrimitiveInput): SvgNode {
  const { typeId, label, w, h: hh, theme } = input;
  const x = input.x ?? 0;
  const y = input.y ?? 0;
  const rec = ELEMENT_NOTATION_4[typeId];
  const stroke = theme.elementStroke;
  if (!rec) {
    // Unknown/unsupported type: keep it visible as a diagnostic record (STYLE.md 8).
    return h(
      'g',
      { className: 'am-element am-unknown', 'data-type': typeId },
      h('title', {}, `${label || '(unnamed)'} [unsupported: ${typeId}]`),
      h('path', { d: outlinePath('rect', x, y, w, hh), fill: theme.surface, stroke: '#c0392b', strokeWidth: 1.5, strokeDasharray: '4 3' }),
      labelLines(`${label || '(unnamed)'} [unsupported: ${typeId}]`, x, y, w, hh, { ...theme, elementText: '#c0392b' }, { align: 'middle', top: 18, margin: PAD }),
    );
  }
  const fill = theme.fills[fillRoleFor(typeId, input.domainContext)];

  if (rec.outline === 'junction') {
    const r = Math.min(w, hh) / 2;
    const isOr = input.junctionType === 'or';
    return h('g', { className: 'am-element am-junction', 'data-type': typeId },
      h('circle', { cx: n(x + w / 2), cy: n(y + hh / 2), r: n(r), fill: isOr ? theme.surface : theme.fills.junction, stroke: theme.line, strokeWidth: 1 }),
    );
  }

  if (rec.outline === 'grouping') {
    // The label has a 5px margin each side and wraps with a safety margin: size the tab for both.
    const tabW = Math.min(w, Math.max(60, Math.ceil(textWidth(label) * WRAP_SAFETY) + 12));
    const tabH = 18;
    return h('g', { className: 'am-element am-grouping', 'data-type': typeId },
      h('path', { d: `M${n(x)} ${n(y + tabH)} V${n(y)} H${n(x + tabW)} V${n(y + tabH)}`, fill: 'none', stroke, strokeWidth: 1, strokeDasharray: '5 3' }),
      h('path', { d: `M${n(x)} ${n(y + tabH)} H${n(x + w)} V${n(y + hh)} H${n(x)} Z`, fill: 'none', stroke, strokeWidth: 1, strokeDasharray: '5 3' }),
      labelLines(label, x, y, tabW, tabH + 4, theme, { align: 'start', top: 13, margin: 5 }),
    );
  }

  const variant = input.variant === 'icon' && rec.variants.includes('icon') ? 'icon' : 'box';
  if (variant === 'icon') {
    const s = Math.max(16, Math.min(w, hh - 18) - 8);
    return h('g', { className: 'am-element am-icon-variant', 'data-type': typeId },
      h('rect', { x: n(x), y: n(y), width: n(w), height: n(hh), fill: 'transparent', stroke: 'none' }),
      glyph(rec.glyph, x + (w - s) / 2, y + 2, s, stroke, fill === 'none' ? theme.surface : fill),
      labelLines(label, x, y + s + 4, w, 18, theme, { align: 'middle', top: 12, margin: 0 }),
    );
  }

  const parts: (SvgNode | null)[] = [
    h('path', { d: outlinePath(rec.outline, x, y, w, hh), fill, stroke, strokeWidth: 1, className: 'am-outline' }),
  ];
  let top = 17;
  if (rec.outline === 'object') {
    const band = Math.min(14, hh / 3);
    parts.push(h('path', { d: `M${n(x)} ${n(y + band)} H${n(x + w)}`, stroke, strokeWidth: 1, fill: 'none' }));
    top = band + 15;
  } else if (rec.outline === 'product') {
    const band = Math.min(14, hh / 3);
    parts.push(h('path', { d: `M${n(x)} ${n(y + band)} H${n(x + w / 2)} V${n(y)}`, stroke, strokeWidth: 1, fill: 'none' }));
    top = band + 15;
  }
  parts.push(glyph(rec.glyph, x + w - GLYPH_SIZE - 4, y + 4, GLYPH_SIZE, stroke, fill));
  if (input.nested) {
    // Container: label lives in a top header band so nested children show in the body below it.
    const headerH = Math.min(hh, 24);
    parts.push(labelLines(label, x, y, w - GLYPH_SIZE - 6, headerH, theme, { align: 'middle', top: 16, margin: PAD }));
  } else {
    parts.push(labelLines(label, x, y, w, hh, theme, { align: 'middle', top, margin: rec.glyph === 'none' ? PAD : GLYPH_SIZE + 6 }));
  }
  return h('g', { className: `am-element${input.nested ? ' am-element--container' : ''}`, 'data-type': typeId }, ...parts);
}

// ── Relationship lines and markers ─────────────────────────────────────────

export function markerId(prefix: string, end: EndKind): string {
  return `${prefix}-${end}`;
}

const MARKER_DEFS: Record<Exclude<EndKind, 'none'>, { w: number; hgt: number; refX: number; body: (t: NotationTheme) => SvgNode }> = {
  'arrow-filled': { w: 10, hgt: 10, refX: 10, body: (t) => h('path', { d: 'M0 0 L10 5 L0 10 Z', fill: t.line, stroke: t.line, strokeWidth: 1 }) },
  'arrow-open': { w: 10, hgt: 10, refX: 10, body: (t) => h('path', { d: 'M0.5 0.5 L10 5 L0.5 9.5', fill: 'none', stroke: t.line, strokeWidth: 1.1 }) },
  'arrow-small-open': { w: 8, hgt: 8, refX: 8, body: (t) => h('path', { d: 'M0.5 0.5 L8 4 L0.5 7.5', fill: 'none', stroke: t.line, strokeWidth: 1 }) },
  'triangle-open': { w: 12, hgt: 12, refX: 12, body: (t) => h('path', { d: 'M0.5 0.5 L12 6 L0.5 11.5 Z', fill: t.surface, stroke: t.line, strokeWidth: 1 }) },
  'diamond-filled': { w: 14, hgt: 8, refX: 14, body: (t) => h('path', { d: 'M0 4 L7 0 L14 4 L7 8 Z', fill: t.line, stroke: t.line, strokeWidth: 1 }) },
  'diamond-open': { w: 14, hgt: 8, refX: 14, body: (t) => h('path', { d: 'M0.5 4 L7 0.5 L13.5 4 L7 7.5 Z', fill: t.surface, stroke: t.line, strokeWidth: 1 }) },
  dot: { w: 6, hgt: 6, refX: 6, body: (t) => h('circle', { cx: 3, cy: 3, r: 2.6, fill: t.line, stroke: 'none' }) },
  'half-arrow': { w: 10, hgt: 10, refX: 10, body: (t) => h('path', { d: 'M0.5 0.5 L10 5', fill: 'none', stroke: t.line, strokeWidth: 1.1 }) },
};

/** <defs> with every end marker. `prefix` must be unique per mounted SVG or output file. */
export function markerDefs(prefix: string, theme: NotationTheme): SvgNode {
  return h(
    'defs',
    {},
    ...(Object.entries(MARKER_DEFS) as [Exclude<EndKind, 'none'>, (typeof MARKER_DEFS)[keyof typeof MARKER_DEFS]][]).map(([end, m]) =>
      h(
        'marker',
        {
          id: markerId(prefix, end),
          viewBox: `0 0 ${m.w} ${m.hgt}`,
          refX: m.refX,
          refY: m.hgt / 2,
          markerWidth: m.w,
          markerHeight: m.hgt,
          markerUnits: 'userSpaceOnUse',
          orient: 'auto-start-reverse',
        },
        m.body(theme),
      ),
    ),
  );
}

export interface RelationshipPrimitiveInput {
  typeId: RelationshipTypeId;
  points: Pt[];
  theme: NotationTheme;
  markerPrefix: string;
  label?: string;
  accessMode?: 'access' | 'read' | 'write' | 'readwrite';
  directed?: boolean;
  influenceStrength?: string;
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
}

export function relationshipPath(points: Pt[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${n(p.x)} ${n(p.y)}`).join(' ');
}

export function relationshipPrimitive(input: RelationshipPrimitiveInput): SvgNode {
  const { points, theme } = input;
  const ends = relationshipEnds(input.typeId, { accessMode: input.accessMode, directed: input.directed });
  const d = relationshipPath(points);
  const children: (SvgNode | null)[] = [
    h('path', {
      d,
      fill: 'none',
      stroke: theme.line,
      strokeWidth: 1,
      strokeDasharray: ends.dash,
      markerStart: ends.sourceEnd !== 'none' ? `url(#${markerId(input.markerPrefix, ends.sourceEnd)})` : undefined,
      markerEnd: ends.targetEnd !== 'none' ? `url(#${markerId(input.markerPrefix, ends.targetEnd)})` : undefined,
      className: 'am-line',
    }),
  ];
  const text = [input.label, input.typeId === 'influence' ? input.influenceStrength : undefined].filter(Boolean).join(' ');
  if (text && points.length >= 2) {
    const { p } = polylineMidpoint(points);
    children.push(
      h('text', { x: n(p.x), y: n(p.y - 5), fontFamily: LABEL_FONT_FAMILY, fontSize: 11, fill: theme.lineText, textAnchor: 'middle', className: 'am-rel-label', paintOrder: 'stroke', stroke: theme.surface, strokeWidth: 3, strokeLinejoin: 'round' }, text),
    );
  }
  const mult = (m: string | undefined, a: Pt, b: Pt) => {
    if (!m) return null;
    const p = along(a, b, 18);
    return h('text', { x: n(p.x + 6), y: n(p.y - 4), fontFamily: LABEL_FONT_FAMILY, fontSize: 10, fill: theme.lineText, className: 'am-multiplicity' }, m);
  };
  if (points.length >= 2) {
    children.push(mult(input.sourceMultiplicity, points[0], points[1]));
    children.push(mult(input.targetMultiplicity, points.at(-1)!, points.at(-2)!));
  }
  return h('g', { className: 'am-relationship', 'data-type': input.typeId }, ...children);
}
