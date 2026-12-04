export interface Pt {
  x: number;
  y: number;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const center = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/**
 * Point where the segment from the box centre towards `toward` leaves the box.
 * Rectangular clipping; for rounded and chamfered outlines the end sits on the bounding
 * rectangle (tolerance: up to the corner radius/cut, 8px). Junctions clip at the circle.
 */
export function clipAtBox(b: Box, toward: Pt, shape: 'rect' | 'circle' = 'rect'): Pt {
  const c = center(b);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;
  if (shape === 'circle') {
    const r = Math.min(b.w, b.h) / 2;
    const len = Math.hypot(dx, dy);
    return { x: c.x + (dx / len) * r, y: c.y + (dy / len) * r };
  }
  const sx = dx === 0 ? Infinity : b.w / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : b.h / 2 / Math.abs(dy);
  const s = Math.min(sx, sy);
  return { x: c.x + dx * s, y: c.y + dy * s };
}

export function inside(b: Box, p: Pt): boolean {
  return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
}

/** Route through bendpoints, clipped at both silhouettes. Bendpoints inside an end box are ignored. */
export function routeConnection(source: Box, target: Box, bendpoints: Pt[], shapes: { source?: 'rect' | 'circle'; target?: 'rect' | 'circle' } = {}): Pt[] {
  const bends = bendpoints.filter((p) => !inside(source, p) && !inside(target, p));
  const first = bends[0] ?? center(target);
  const last = bends.at(-1) ?? center(source);
  const start = clipAtBox(source, first, shapes.source);
  const end = clipAtBox(target, last, shapes.target);
  return [start, ...bends, end];
}

/** Midpoint along a polyline, with the direction of that segment. */
export function polylineMidpoint(points: Pt[]): { p: Pt; angle: number } {
  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const l = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    lengths.push(l);
    total += l;
  }
  let remaining = total / 2;
  for (let i = 1; i < points.length; i += 1) {
    const l = lengths[i - 1];
    if (remaining <= l || i === points.length - 1) {
      const t = l === 0 ? 0 : remaining / l;
      const a = points[i - 1];
      const b = points[i];
      return { p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    remaining -= l;
  }
  return { p: points[0] ?? { x: 0, y: 0 }, angle: 0 };
}

/** Point at distance d from the start of segment a→b (clamped). */
export function along(a: Pt, b: Pt, d: number): Pt {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const t = Math.min(1, d / l);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function boundsOf(boxes: Box[], pad = 20): Box {
  if (boxes.length === 0) return { x: 0, y: 0, w: 400, h: 300 };
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.w));
  const maxY = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}
