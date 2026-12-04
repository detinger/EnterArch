import { h, n, type SvgNode } from './svg.ts';

/**
 * Glyph geometry. Each glyph is authored in a unit box (0..1) and scaled into an s×s
 * box at (x, y). UNRESOLVED: drawn by the implementer from C226 conventions; not
 * traced from authorized C260 figures. Proportions here are placeholders and must not
 * be described as official (STYLE.md 8).
 */

export type GlyphId =
  | 'actor' | 'role' | 'collaboration' | 'interface' | 'process' | 'function' | 'event' | 'service'
  | 'object' | 'product' | 'component' | 'node' | 'device' | 'system-software' | 'network' | 'path'
  | 'artifact' | 'equipment' | 'facility' | 'distribution-network' | 'material' | 'stakeholder'
  | 'driver' | 'assessment' | 'goal' | 'outcome' | 'principle' | 'requirement' | 'meaning' | 'value'
  | 'resource' | 'capability' | 'value-stream' | 'course-of-action' | 'work-package' | 'deliverable'
  | 'plateau' | 'location' | 'grouping' | 'none';

type Ctx = { x: number; y: number; s: number; stroke: string; fill: string };

/** Scale unit-box path data: every number pair is treated as (x, y) unless inside A/a commands. */
function P(c: Ctx, d: string): string {
  // Tokenize commands and numbers; arcs need rx, ry scaled, flags preserved.
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+/g) ?? [];
  const out: string[] = [];
  let cmd = '';
  let idx = 0;
  for (const tk of tokens) {
    if (/[a-zA-Z]/.test(tk)) {
      cmd = tk;
      idx = 0;
      out.push(tk);
      continue;
    }
    const v = Number(tk);
    const upper = cmd.toUpperCase();
    let mapped: number;
    if (upper === 'A') {
      const k = idx % 7;
      if (k === 0 || k === 1) mapped = v * c.s; // radii
      else if (k === 2 || k === 3 || k === 4) mapped = v; // rotation and flags
      else mapped = k === 5 ? c.x + v * c.s : c.y + v * c.s;
    } else if (upper === 'H') mapped = c.x + v * c.s;
    else if (upper === 'V') mapped = c.y + v * c.s;
    else mapped = idx % 2 === 0 ? c.x + v * c.s : c.y + v * c.s;
    out.push(n(mapped));
    idx += 1;
  }
  return out.join(' ');
}

const path = (c: Ctx, d: string, fill = 'none'): SvgNode =>
  h('path', { d: P(c, d), fill: fill === 'fill' ? c.stroke : fill === 'bg' ? c.fill : fill, stroke: c.stroke, strokeWidth: 1, strokeLinejoin: 'round' });
const circle = (c: Ctx, cx: number, cy: number, r: number, fill = 'none'): SvgNode =>
  h('circle', { cx: n(c.x + cx * c.s), cy: n(c.y + cy * c.s), r: n(r * c.s), fill: fill === 'fill' ? c.stroke : fill, stroke: c.stroke, strokeWidth: 1 });
const ellipse = (c: Ctx, cx: number, cy: number, rx: number, ry: number, fill = 'none'): SvgNode =>
  h('ellipse', { cx: n(c.x + cx * c.s), cy: n(c.y + cy * c.s), rx: n(rx * c.s), ry: n(ry * c.s), fill, stroke: c.stroke, strokeWidth: 1 });

const GLYPHS: Record<Exclude<GlyphId, 'none'>, (c: Ctx) => SvgNode[]> = {
  actor: (c) => [circle(c, 0.5, 0.15, 0.14), path(c, 'M0.5 0.29 V0.66 M0.18 0.42 H0.82 M0.5 0.66 L0.22 1 M0.5 0.66 L0.78 1')],
  role: (c) => [path(c, 'M0.22 0.22 H0.78 M0.22 0.78 H0.78 M0.22 0.22 A0.14 0.28 0 0 0 0.22 0.78'), ellipse(c, 0.78, 0.5, 0.14, 0.28)],
  stakeholder: (c) => [path(c, 'M0.22 0.22 H0.78 M0.22 0.78 H0.78 M0.22 0.22 A0.14 0.28 0 0 0 0.22 0.78'), ellipse(c, 0.78, 0.5, 0.14, 0.28)],
  collaboration: (c) => [circle(c, 0.36, 0.5, 0.3), circle(c, 0.64, 0.5, 0.3)],
  interface: (c) => [circle(c, 0.68, 0.5, 0.24), path(c, 'M0 0.5 H0.44')],
  process: (c) => [path(c, 'M0 0.35 H0.6 V0.15 L1 0.5 L0.6 0.85 V0.65 H0 Z')],
  function: (c) => [path(c, 'M0.5 0.02 L0.92 0.3 V0.98 L0.5 0.72 L0.08 0.98 V0.3 Z')],
  event: (c) => [path(c, 'M0.05 0.22 H0.72 A0.24 0.28 0 0 1 0.72 0.78 H0.05 L0.3 0.5 Z')],
  service: (c) => [path(c, 'M0.25 0.22 H0.75 A0.25 0.28 0 0 1 0.75 0.78 H0.25 A0.25 0.28 0 0 1 0.25 0.22 Z')],
  object: (c) => [path(c, 'M0 0.12 H1 V0.88 H0 Z M0 0.34 H1')],
  product: (c) => [path(c, 'M0 0.12 H1 V0.88 H0 Z M0 0.34 H0.5 V0.12')],
  component: (c) => [path(c, 'M0.22 0.05 H1 V0.95 H0.22 Z'), path(c, 'M0.05 0.22 H0.38 V0.4 H0.05 Z', 'bg'), path(c, 'M0.05 0.6 H0.38 V0.78 H0.05 Z', 'bg')],
  node: (c) => [path(c, 'M0 0.3 H0.7 V1 H0 Z M0 0.3 L0.3 0 H1 L0.7 0.3 M1 0 V0.7 L0.7 1')],
  device: (c) => [path(c, 'M0.05 0.05 H0.95 V0.62 H0.05 Z M0.32 0.62 L0.22 0.95 H0.78 L0.68 0.62')],
  'system-software': (c) => [circle(c, 0.42, 0.58, 0.4), path(c, 'M0.3 0.12 A0.4 0.4 0 0 1 0.92 0.66')],
  network: (c) => [path(c, 'M0.25 0.3 H0.95 L0.75 0.7 H0.05 Z'), circle(c, 0.25, 0.3, 0.07, 'fill'), circle(c, 0.95, 0.3, 0.07, 'fill'), circle(c, 0.75, 0.7, 0.07, 'fill'), circle(c, 0.05, 0.7, 0.07, 'fill')],
  path: (c) => [h('path', { d: P(c, 'M0.12 0.5 H0.88'), stroke: c.stroke, strokeWidth: 1, strokeDasharray: '2 2', fill: 'none' }), path(c, 'M0.28 0.3 L0.06 0.5 L0.28 0.7 M0.72 0.3 L0.94 0.5 L0.72 0.7')],
  artifact: (c) => [path(c, 'M0.15 0 H0.65 L0.88 0.23 V1 H0.15 Z M0.65 0 V0.23 H0.88')],
  equipment: (c) => [circle(c, 0.36, 0.62, 0.26), circle(c, 0.36, 0.62, 0.09), circle(c, 0.74, 0.28, 0.18), circle(c, 0.74, 0.28, 0.06)],
  facility: (c) => [path(c, 'M0 1 V0.08 H0.18 V0.55 L0.45 0.36 V0.55 L0.72 0.36 V0.55 L1 0.36 V1 Z')],
  'distribution-network': (c) => [path(c, 'M0.1 0.38 H0.9 M0.1 0.62 H0.9 M0.26 0.2 L0.06 0.5 L0.26 0.8 M0.74 0.2 L0.94 0.5 L0.74 0.8')],
  material: (c) => [path(c, 'M0.27 0.08 H0.73 L0.98 0.5 L0.73 0.92 H0.27 L0.02 0.5 Z M0.33 0.22 H0.67 M0.33 0.78 H0.67')],
  driver: (c) => [circle(c, 0.5, 0.5, 0.34), circle(c, 0.5, 0.5, 0.08, 'fill'), path(c, 'M0.5 0 V1 M0 0.5 H1 M0.15 0.15 L0.85 0.85 M0.85 0.15 L0.15 0.85')],
  assessment: (c) => [circle(c, 0.4, 0.4, 0.3), path(c, 'M0.62 0.62 L0.98 0.98')],
  goal: (c) => [circle(c, 0.5, 0.5, 0.46), circle(c, 0.5, 0.5, 0.29), circle(c, 0.5, 0.5, 0.1, 'fill')],
  outcome: (c) => [circle(c, 0.44, 0.56, 0.4), circle(c, 0.44, 0.56, 0.24), circle(c, 0.44, 0.56, 0.08, 'fill'), path(c, 'M0.44 0.56 L0.96 0.04 M0.7 0.04 H0.96 V0.3')],
  principle: (c) => [path(c, 'M0.15 0.02 H0.85 V0.98 H0.15 Z'), path(c, 'M0.5 0.18 V0.62'), circle(c, 0.5, 0.8, 0.05, 'fill')],
  requirement: (c) => [path(c, 'M0.25 0.18 H1 L0.75 0.82 H0 Z')],
  meaning: (c) => [path(c, 'M0.25 0.78 A0.18 0.18 0 0 1 0.2 0.42 A0.2 0.2 0 0 1 0.5 0.22 A0.2 0.2 0 0 1 0.82 0.38 A0.18 0.18 0 0 1 0.78 0.78 Z')],
  value: (c) => [ellipse(c, 0.5, 0.5, 0.48, 0.3)],
  resource: (c) => [path(c, 'M0.02 0.25 H0.84 V0.75 H0.02 Z M0.84 0.4 H0.96 V0.6 H0.84 M0.24 0.36 V0.64 M0.42 0.36 V0.64 M0.6 0.36 V0.64')],
  capability: (c) => [path(c, 'M0 1 V0.67 H0.33 V0.33 H0.67 V0 H1 V1 Z M0.33 0.67 H1 M0.67 0.33 H1 M0.33 0.67 V1 M0.67 0.33 V1')],
  'value-stream': (c) => [path(c, 'M0 0.2 H0.7 L1 0.5 L0.7 0.8 H0 L0.3 0.5 Z')],
  'course-of-action': (c) => [circle(c, 0.64, 0.6, 0.32), circle(c, 0.64, 0.6, 0.12, 'fill'), path(c, 'M0 0.12 C0.25 0.0 0.42 0.12 0.52 0.42 M0.38 0.36 L0.52 0.44 L0.58 0.28')],
  'work-package': (c) => [path(c, 'M0.82 0.32 A0.38 0.38 0 1 0 0.88 0.6'), path(c, 'M0.68 0.3 L0.84 0.33 L0.88 0.16')],
  deliverable: (c) => [path(c, 'M0.05 0.08 H0.95 V0.78 C0.72 0.6 0.52 0.98 0.05 0.8 Z')],
  plateau: (c) => [path(c, 'M0.3 0.25 H1 M0.15 0.5 H0.85 M0 0.75 H0.7')],
  location: (c) => [path(c, 'M0.5 1 L0.2 0.48 A0.33 0.33 0 1 1 0.8 0.48 Z'), circle(c, 0.5, 0.36, 0.11)],
  grouping: () => [],
};

export function glyph(id: GlyphId, x: number, y: number, s: number, stroke: string, fill = 'none'): SvgNode | null {
  if (id === 'none') return null;
  const fn = GLYPHS[id];
  return h('g', { className: 'am-glyph', 'aria-hidden': 'true' }, ...fn({ x, y, s, stroke, fill }));
}

export const GLYPH_IDS = Object.keys(GLYPHS) as Exclude<GlyphId, 'none'>[];
