import { h, type NotationTheme, type SvgNode } from '@enterarch/archimate-notation';
import type { Project, View } from '@enterarch/archimate-core';
import { buildScene } from './scene.ts';
import { elementPrimitive, markerDefs, relationshipPrimitive } from './primitives.ts';

/** SVG attributes that are genuinely camelCase in SVG and must not be kebab-cased. */
const CAMEL_SVG = new Set(['viewBox', 'refX', 'refY', 'markerWidth', 'markerHeight', 'markerUnits', 'preserveAspectRatio', 'patternUnits', 'gradientUnits']);

function attrName(key: string): string {
  if (key === 'className') return 'class';
  if (CAMEL_SVG.has(key)) return key;
  return key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function toSvgString(node: SvgNode | string): string {
  if (typeof node === 'string') return escapeXml(node);
  const attrs = Object.entries(node.attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${attrName(k)}="${escapeXml(String(v))}"`)
    .join('');
  const children = (node.children ?? []).map(toSvgString).join('');
  return children ? `<${node.tag}${attrs}>${children}</${node.tag}>` : `<${node.tag}${attrs}/>`;
}

/**
 * Standalone SVG document for a view (export, print, thumbnails). Marker ids are
 * namespaced by `idPrefix` so several exported files can be inlined in one page.
 */
export function renderViewSvg(project: Project, view: View, theme: NotationTheme, idPrefix = `am-${view.id}`): string {
  const scene = buildScene(project, view);
  const b = scene.bounds;
  const root = h(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: `${b.x} ${b.y} ${b.w} ${b.h}`,
      width: Math.ceil(b.w),
      height: Math.ceil(b.h),
      role: 'img',
      'aria-label': `${view.name} — ArchiMate view`,
    },
    h('title', {}, view.name),
    markerDefs(idPrefix, theme),
    h('rect', { x: b.x, y: b.y, width: b.w, height: b.h, fill: theme.surface }),
    ...scene.nodes
      .filter((nd) => nd.typeId === 'grouping')
      .map((nd) => elementPrimitive({ typeId: nd.typeId, label: nd.label, x: nd.box.x, y: nd.box.y, w: nd.box.w, h: nd.box.h, theme, variant: nd.variant, domainContext: nd.domainContext, junctionType: nd.junctionType })),
    ...scene.nodes
      .filter((nd) => nd.typeId !== 'grouping')
      .map((nd) => elementPrimitive({ typeId: nd.typeId, label: nd.label, x: nd.box.x, y: nd.box.y, w: nd.box.w, h: nd.box.h, theme, variant: nd.variant, domainContext: nd.domainContext, junctionType: nd.junctionType })),
    // Connections above elements, as in Archi: a line that crosses a box stays visible.
    ...scene.connections.map((c) =>
      relationshipPrimitive({
        typeId: c.typeId,
        points: c.points,
        theme,
        markerPrefix: idPrefix,
        label: c.label,
        accessMode: c.accessMode,
        directed: c.directed,
        influenceStrength: c.influenceStrength,
        sourceMultiplicity: c.sourceMultiplicity,
        targetMultiplicity: c.targetMultiplicity,
      }),
    ),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n${toSvgString(root)}`;
}
