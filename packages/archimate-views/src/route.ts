import type { Point, Project, View } from '@hexarch/archimate-core';
import { compareIds } from '@hexarch/analysis';

/**
 * Connection routing around elements (STYLE.md 270: detect blocked routes, keep view-local
 * routes when possible). A connection is drawn from the centre of its source, through its
 * bendpoints, to the centre of its target, clipped at both borders, as HEXarch and Archi both
 * draw it. It is blocked when that line runs through another element. A blocked connection gets
 * right-angled bendpoints that keep ROUTE_CLEARANCE away from every other element; connections
 * that are not blocked stay as they are. Groupings, and boxes that contain or sit inside either
 * end, never block. The result depends only on the boxes and connections, not on their order.
 */

/**
 * Distance a routed connection keeps from element borders: one grid step, longer than an
 * arrowhead, so a route's last stretch into a box shows its arrowhead clear of the corner.
 */
export const ROUTE_CLEARANCE = 16;
/** Cost of one bend, in pixels of length: a route takes a detour this long to save a bend. */
export const ROUTE_BEND_COST = 40;
/** Work limit for one connection (search states expanded); past it the connection stays straight. */
export const ROUTE_STATE_LIMIT = 30_000;
/**
 * Work limit for one call (states expanded, plus grid points set up); connections past it stay
 * straight. Keeps arranging large views quick. Ordinary views stay far below it.
 */
export const ROUTE_TOTAL_LIMIT = 400_000;
/** Views with more nodes than this are not routed at all ('reset' still removes old bendpoints). */
export const ROUTE_MAX_NODES = 1500;
/** Extra cost per pixel of running along a stretch another route already uses. */
const SHARED_COST = 3;
/**
 * Extra cost of attaching to the middle of a side another connection already attaches to.
 * Lines are aimed at box centres, so a right-angled route can only attach mid-side; two there overlap.
 */
const ATTACH_COST = 60;
/** Share of a stretch's length a line saves by running along its own bus (see RouteInput.junctions), so it joins the trunk. */
const BUS_DISCOUNT = 0.5;
/** Extra cost per pixel of hugging an element at exactly the clearance, so routes take the middle of a gap. */
const BORDER_COST = 0.15;

export interface RouteBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RouteConnection {
  id: string;
  source: string;
  target: string;
  bendpoints: Point[];
  /** Drawn dashed or dotted: never joins a bus, since overlapping dash patterns read as a solid line. */
  dashed?: boolean;
}

export interface RouteInput {
  /** Box of every node, by node id. */
  boxes: Record<string, RouteBox>;
  /** Node ids that never block a connection (groupings). */
  passThrough?: ReadonlySet<string>;
  /**
   * Junction node ids. The solid lines into one junction may run together, and so may the solid
   * lines out of it: they join into one trunk, the way a bus is drawn, instead of keeping apart.
   */
  junctions?: ReadonlySet<string>;
  connections: RouteConnection[];
}

/**
 * - `reset`: every connection starts without bendpoints (after a layout has moved elements);
 *   blocked ones are routed, the rest become straight.
 * - `blocked`: only connections whose current line is blocked are rerouted; the others keep
 *   their bendpoints.
 * - `orthogonal`: as `reset`, but a straight line that is neither horizontal nor vertical is
 *   routed too, so the whole view reads in right angles. A connection that cannot be routed
 *   stays straight.
 */
export type RouteMode = 'reset' | 'blocked' | 'orthogonal';

type Pt = Point;
const centre = (b: RouteBox): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const inside = (b: RouteBox, p: Pt) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
const contains = (outer: RouteBox, inner: RouteBox) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
const grow = (b: RouteBox, m: number): RouteBox => ({ x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m });
/** `grow`, with the borders moved outwards to whole pixels (routes run on whole-pixel tracks). */
function growOut(b: RouteBox, m: number): RouteBox {
  const x = Math.floor(b.x - m);
  const y = Math.floor(b.y - m);
  return { x, y, w: Math.ceil(b.x + b.w + m) - x, h: Math.ceil(b.y + b.h + m) - y };
}
const overlaps = (a: RouteBox, b: RouteBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function union(boxes: RouteBox[]): RouteBox {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** True when segment a–b passes through the inside of `r` shrunk by `inset` (touching or running along a border does not count). */
export function segmentCrossesBox(a: Pt, b: Pt, r: RouteBox, inset = 1): boolean {
  const x1 = r.x + inset;
  const y1 = r.y + inset;
  const x2 = r.x + r.w - inset;
  const y2 = r.y + r.h - inset;
  if (x2 <= x1 || y2 <= y1) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - x1, x2 - a.x, a.y - y1, y2 - a.y];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] <= 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 < t1;
}

/** The drawn line of a connection: source centre, bendpoints outside both ends, target centre. */
function linePoints(s: RouteBox, t: RouteBox, bendpoints: Pt[]): Pt[] {
  return [centre(s), ...bendpoints.filter((p) => !inside(s, p) && !inside(t, p)), centre(t)];
}

function lineBlocked(points: Pt[], obstacles: RouteBox[]): boolean {
  for (let i = 1; i < points.length; i++) for (const o of obstacles) if (segmentCrossesBox(points[i - 1], points[i], o)) return true;
  return false;
}

/** Side of a box (0 right, 1 bottom, 2 left, 3 top) a line from its centre `c` towards `p` leaves by, when the line is axis-aligned. */
function sideTowards(c: Pt, p: Pt): number | null {
  if (Math.abs(p.x - c.x) < 0.5) return p.y > c.y ? 1 : 3;
  if (Math.abs(p.y - c.y) < 0.5) return p.x > c.x ? 0 : 2;
  return null;
}

/**
 * Covered stretches along one coordinate: sorted, disjoint, merged intervals, so a lookup is a
 * binary search (large views route hundreds of connections through the same gaps).
 */
class Intervals {
  private starts: number[] = [];
  private ends: number[] = [];
  /** Index of the first interval ending after `v`. */
  private first(v: number): number {
    let lo = 0;
    let hi = this.ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.ends[mid] <= v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  add(a: number, b: number) {
    let i = this.first(a - 1e-9);
    let lo = a;
    let hi = b;
    let j = i;
    while (j < this.starts.length && this.starts[j] <= b) {
      lo = Math.min(lo, this.starts[j]);
      hi = Math.max(hi, this.ends[j]);
      j++;
    }
    if (i > 0 && this.ends[i - 1] >= a) {
      i--;
      lo = Math.min(lo, this.starts[i]);
      hi = Math.max(hi, this.ends[i]);
    }
    this.starts.splice(i, j - i, lo);
    this.ends.splice(i, j - i, hi);
  }
  /** Covered length of [a, b]. */
  covered(a: number, b: number): number {
    let n = 0;
    for (let i = this.first(a); i < this.starts.length && this.starts[i] < b; i++) n += Math.min(b, this.ends[i]) - Math.max(a, this.starts[i]);
    return n;
  }
}

/** Axis-aligned stretches and mid-side attachments already used in this call, for the sharing penalties. */
class Usage {
  private h = new Map<number, Intervals>();
  private v = new Map<number, Intervals>();
  private sides = new Map<string, number>();
  private buses = new Map<string, Usage>();
  attached(node: string, side: number): number {
    return this.sides.get(`${node}|${side}`) ?? 0;
  }
  /** What the lines of one bus use (also counted here). */
  bus(key: string | null): Usage | undefined {
    return key === null ? undefined : this.buses.get(key);
  }
  /** Record a drawn line (centre to centre) and the mid-side attachments it makes. */
  addLine(source: string, target: string, points: Pt[], bus: string | null = null) {
    if (bus !== null) (this.buses.get(bus) ?? this.buses.set(bus, new Usage()).get(bus)!).addLine(source, target, points);
    this.add(points);
    const ends: [string, Pt, Pt][] = [
      [source, points[0], points[1]],
      [target, points[points.length - 1], points[points.length - 2]],
    ];
    for (const [node, c, p] of ends) {
      const side = sideTowards(c, p);
      if (side !== null) this.sides.set(`${node}|${side}`, this.attached(node, side) + 1);
    }
  }
  add(points: Pt[]) {
    // Whole pixels, like the tracks and the bendpoints, so later lookups find these stretches.
    const at = points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
    for (let i = 1; i < at.length; i++) {
      const a = at[i - 1];
      const b = at[i];
      if (a.y === b.y && a.x !== b.x) (this.h.get(a.y) ?? this.h.set(a.y, new Intervals()).get(a.y)!).add(Math.min(a.x, b.x), Math.max(a.x, b.x));
      else if (a.x === b.x && a.y !== b.y) (this.v.get(a.x) ?? this.v.set(a.x, new Intervals()).get(a.x)!).add(Math.min(a.y, b.y), Math.max(a.y, b.y));
    }
  }
  /** Length of [lo, hi] at `at` already used along the axis. */
  shared(horizontal: boolean, at: number, lo: number, hi: number): number {
    return (horizontal ? this.h : this.v).get(at)?.covered(lo, hi) ?? 0;
  }
}

/**
 * Minimal binary heap keyed by f; among equal f the entry nearer the target (smaller h) comes
 * first, which keeps A* from fanning out over equally good tracks; then insertion order.
 */
class Heap {
  private f: number[] = [];
  private h: number[] = [];
  private seq: number[] = [];
  private v: number[] = [];
  private n = 0;
  get size() {
    return this.v.length;
  }
  push(f: number, h: number, value: number) {
    this.f.push(f);
    this.h.push(h);
    this.seq.push(this.n++);
    this.v.push(value);
    let i = this.v.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): number {
    const top = this.v[0];
    const last = this.v.length - 1;
    this.swap(0, last);
    this.f.pop();
    this.h.pop();
    this.seq.pop();
    this.v.pop();
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < this.v.length && this.less(l, m)) m = l;
      if (r < this.v.length && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
    return top;
  }
  private less(a: number, b: number) {
    return this.f[a] < this.f[b] || (this.f[a] === this.f[b] && (this.h[a] < this.h[b] || (this.h[a] === this.h[b] && this.seq[a] < this.seq[b])));
  }
  private swap(a: number, b: number) {
    [this.f[a], this.f[b]] = [this.f[b], this.f[a]];
    [this.h[a], this.h[b]] = [this.h[b], this.h[a]];
    [this.seq[a], this.seq[b]] = [this.seq[b], this.seq[a]];
    [this.v[a], this.v[b]] = [this.v[b], this.v[a]];
  }
}

const sortedUnique = (values: Iterable<number>) => [...new Set(values)].sort((a, b) => a - b);

/** Index of `v` in sorted `list` (present), or of the first value above it. */
function lowerBound(list: number[], v: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Track coordinates in whole pixels: grown borders, the centres, the region edges and lanes in
 * the gaps between borders.
 */
function tracks(edges: number[], fixed: number[]): number[] {
  const sorted = sortedUnique(edges.map(Math.round));
  const out = [...sorted, ...fixed.map(Math.round)];
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i] - sorted[i - 1];
    if (gap < 2) continue;
    const mid = Math.round((sorted[i] + sorted[i - 1]) / 2);
    out.push(mid);
    if (gap >= 36) out.push(mid - 10, mid + 10);
  }
  return sortedUnique(out);
}

// Directions: 0 right, 1 down, 2 left, 3 up.
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/**
 * Shortest right-angled route from the centre of `s` to the centre of `t` that keeps
 * ROUTE_CLEARANCE from every obstacle, counting ROUTE_BEND_COST per bend: A* over the tracks
 * through and between the grown obstacles. Returns the bendpoints, or null when no route is
 * found inside `region` within `limit` expanded states.
 */
function searchRoute(ends: { s: RouteBox; t: RouteBox; source: string; target: string }, obstacles: RouteBox[], region: RouteBox, usage: Usage, budget: { left: number }, bus?: Usage): Pt[] | null {
  const { s, t } = ends;
  const m = ROUTE_CLEARANCE;
  // Archi's integer centre (x + width / 2, rounded down): the first and last stretches are then
  // exactly straight in Archi too; HEXarch's half-pixel centre differs by less than a pixel.
  const archiCentre = (b: RouteBox): Pt => ({ x: Math.floor(b.x + b.w / 2), y: Math.floor(b.y + b.h / 2) });
  const sc = archiCentre(s);
  const tc = archiCentre(t);
  const S = growOut(s, m);
  const T = growOut(t, m);
  const blocks = [S, T, ...obstacles.map((o) => growOut(o, m)).filter((o) => overlaps(o, region))];
  const xs = tracks(
    blocks.flatMap((b) => [b.x, b.x + b.w]),
    [sc.x, tc.x, region.x, region.x + region.w],
  ).filter((x) => x >= region.x && x <= region.x + region.w);
  const ys = tracks(
    blocks.flatMap((b) => [b.y, b.y + b.h]),
    [sc.y, tc.y, region.y, region.y + region.h],
  ).filter((y) => y >= region.y && y <= region.y + region.h);
  const nx = xs.length;
  const ny = ys.length;
  // Setting up the grid is work too: a long connection across a large view has many tracks.
  budget.left -= Math.ceil((nx * ny) / 8);
  if (budget.left <= 0) return null;
  const borderX = new Set(blocks.flatMap((b) => [b.x, b.x + b.w]));
  const borderY = new Set(blocks.flatMap((b) => [b.y, b.y + b.h]));
  const at = (i: number, j: number) => j * nx + i;
  const pointIn = new Uint8Array(nx * ny);
  const edgeH = new Uint8Array(nx * ny); // edge (i,j)–(i+1,j) runs through a block
  const edgeV = new Uint8Array(nx * ny); // edge (i,j)–(i,j+1)
  for (const b of blocks) {
    const i0 = lowerBound(xs, b.x);
    const i1 = lowerBound(xs, b.x + b.w);
    const j0 = lowerBound(ys, b.y);
    const j1 = lowerBound(ys, b.y + b.h);
    for (let j = j0; j < ny && ys[j] <= b.y + b.h; j++) {
      const rowInside = ys[j] > b.y && ys[j] < b.y + b.h;
      for (let i = i0; i < nx && xs[i] <= b.x + b.w; i++) {
        const colInside = xs[i] > b.x && xs[i] < b.x + b.w;
        if (rowInside && colInside) pointIn[at(i, j)] = 1;
        if (rowInside && i < i1 && xs[i + 1] <= b.x + b.w) edgeH[at(i, j)] = 1;
        if (colInside && j < j1 && ys[j + 1] <= b.y + b.h) edgeV[at(i, j)] = 1;
      }
    }
  }
  const ix = (x: number) => {
    const i = lowerBound(xs, x);
    return xs[i] === x ? i : -1;
  };
  const iy = (y: number) => {
    const j = lowerBound(ys, y);
    return ys[j] === y ? j : -1;
  };
  // Leaving the source straight out of each side, and entering the target straight into each side.
  const sides = (b: RouteBox, c: Pt) => [
    { p: { x: b.x + b.w, y: c.y }, out: 0 },
    { p: { x: c.x, y: b.y + b.h }, out: 1 },
    { p: { x: b.x, y: c.y }, out: 2 },
    { p: { x: c.x, y: b.y }, out: 3 },
  ];
  const others = blocks.slice(2);
  const usable = (p: Pt, from: Pt) => {
    const i = ix(p.x);
    const j = iy(p.y);
    if (i < 0 || j < 0 || pointIn[at(i, j)]) return -1;
    return others.some((o) => segmentCrossesBox(from, p, o, 0)) ? -1 : at(i, j);
  };
  const states = nx * ny * 4;
  const g = new Float64Array(states).fill(Infinity);
  const parent = new Int32Array(states).fill(-1);
  const heap = new Heap();
  const h = (k: number) => Math.abs(xs[k % nx] - tc.x) + Math.abs(ys[Math.floor(k / nx)] - tc.y);
  // Attaching where other lines attach costs, unless they are lines of the same bus.
  const attachCost = (node: string, side: number) => ATTACH_COST * (usage.attached(node, side) - (bus?.attached(node, side) ?? 0));
  for (const { p, out } of sides(S, sc)) {
    const k = usable(p, { x: p.x - DX[out] * m, y: p.y - DY[out] * m });
    if (k < 0) continue;
    const st = k * 4 + out;
    const cost = Math.abs(p.x - sc.x) + Math.abs(p.y - sc.y) + attachCost(ends.source, out);
    if (cost < g[st]) {
      g[st] = cost;
      heap.push(cost + h(k), h(k), st);
    }
  }
  const entries = new Map<number, { dir: number; leg: number }>();
  for (const { p, out } of sides(T, tc)) {
    const k = usable(p, { x: p.x - DX[out] * m, y: p.y - DY[out] * m });
    if (k >= 0) entries.set(k, { dir: (out + 2) % 4, leg: Math.abs(p.x - tc.x) + Math.abs(p.y - tc.y) + attachCost(ends.target, out) });
  }
  if (!entries.size) return null;
  const GOAL = states;
  let goalFrom = -1;
  let goalCost = Infinity;
  const closed = new Uint8Array(states);
  while (heap.size) {
    const st = heap.pop();
    if (st === GOAL) break;
    if (closed[st]) continue;
    closed[st] = 1;
    if (--budget.left < 0) return null;
    const k = st >> 2;
    const d = st & 3;
    const entry = entries.get(k);
    if (entry) {
      const total = g[st] + entry.leg + (entry.dir === d ? 0 : ROUTE_BEND_COST);
      if (total < goalCost) {
        goalCost = total;
        goalFrom = st;
        heap.push(total, 0, GOAL);
      }
    }
    const i = k % nx;
    const j = Math.floor(k / nx);
    for (let nd = 0; nd < 4; nd++) {
      if (nd === (d + 2) % 4) continue;
      const ni = i + DX[nd];
      const nj = j + DY[nd];
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const nk = at(ni, nj);
      if (pointIn[nk]) continue;
      if (nd === 0 && edgeH[k]) continue;
      if (nd === 2 && edgeH[nk]) continue;
      if (nd === 1 && edgeV[k]) continue;
      if (nd === 3 && edgeV[nk]) continue;
      const horizontal = nd === 0 || nd === 2;
      const len = horizontal ? Math.abs(xs[ni] - xs[i]) : Math.abs(ys[nj] - ys[j]);
      const along = (u: Usage | undefined) => (!u ? 0 : horizontal ? u.shared(true, ys[j], Math.min(xs[i], xs[ni]), Math.max(xs[i], xs[ni])) : u.shared(false, xs[i], Math.min(ys[j], ys[nj]), Math.max(ys[j], ys[nj])));
      const own = along(bus);
      const shared = Math.max(0, along(usage) - own);
      const hugs = horizontal ? borderY.has(ys[j]) : borderX.has(xs[i]);
      const cost = g[st] + len * (hugs ? 1 + BORDER_COST : 1) - own * BUS_DISCOUNT + (nd === d ? 0 : ROUTE_BEND_COST) + shared * SHARED_COST;
      const ns = nk * 4 + nd;
      if (cost < g[ns]) {
        g[ns] = cost;
        parent[ns] = st;
        const hn = h(nk);
        heap.push(cost + hn, hn, ns);
      }
    }
  }
  if (goalFrom < 0) return null;
  const path: Pt[] = [tc];
  for (let st = goalFrom; st >= 0; st = parent[st]) path.push({ x: xs[(st >> 2) % nx], y: ys[Math.floor((st >> 2) / nx)] });
  path.push(sc);
  path.reverse();
  // Keep only the corners.
  const corners: Pt[] = [];
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1];
    const b = path[i];
    const c = path[i + 1];
    const straight = (a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y);
    if (!straight) corners.push(b);
  }
  return corners;
}

/** The bus a connection belongs to: the lines into a junction, or else the lines out of one. */
function busOf(c: RouteConnection, junctions: ReadonlySet<string> | undefined): string | null {
  if (c.dashed) return null;
  if (junctions?.has(c.target)) return `${c.target}|in`;
  if (junctions?.has(c.source)) return `${c.source}|out`;
  return null;
}

interface Pending {
  c: RouteConnection;
  s: RouteBox;
  t: RouteBox;
  obstaclesIn: (r: RouteBox) => RouteBox[];
}

/**
 * First pass: connections whose line ('reset': straight; 'blocked': as drawn) runs through an
 * element are pending; the others are recorded as used and, in 'reset', lose old bendpoints.
 */
function survey(input: RouteInput, mode: RouteMode): { todo: Pending[]; result: Record<string, Point[]>; usage: Usage; whole: RouteBox } {
  const { boxes } = input;
  const pass = input.passThrough ?? new Set<string>();
  const nodeIds = Object.keys(boxes).sort(compareIds);
  const all = nodeIds.map((id) => boxes[id]);
  const index = new BoxIndex(all);
  const whole = all.length ? grow(union(all), 4 * ROUTE_CLEARANCE) : { x: 0, y: 0, w: 0, h: 0 };
  const usage = new Usage();
  // A container's border counts as used: a route from a nested element may cross it, not run along it.
  for (const o of all) {
    if (!all.some((i) => i !== o && contains(o, i))) continue;
    usage.add([{ x: o.x, y: o.y }, { x: o.x + o.w, y: o.y }, { x: o.x + o.w, y: o.y + o.h }, { x: o.x, y: o.y + o.h }, { x: o.x, y: o.y }]);
  }
  const result: Record<string, Point[]> = {};
  const todo: Pending[] = [];
  for (const c of [...input.connections].sort((a, b) => compareIds(a.id, b.id))) {
    const s = boxes[c.source];
    const t = boxes[c.target];
    if (!s || !t || c.source === c.target || overlaps(s, t)) continue;
    const blocks = (i: number) => {
      const id = nodeIds[i];
      const o = all[i];
      return id !== c.source && id !== c.target && !pass.has(id) && !contains(o, s) && !contains(o, t) && !contains(s, o) && !contains(t, o);
    };
    /** Boxes of this connection's obstacles that overlap `r`, in node-id order. */
    const obstaclesIn = (r: RouteBox) => index.query(r).filter(blocks).map((i) => all[i]);
    const line = linePoints(s, t, mode === 'blocked' ? c.bendpoints : []);
    const aligned = line.length === 2 && sideTowards(line[0], line[1]) !== null;
    if ((mode !== 'orthogonal' || aligned) && !lineBlocked(line, obstaclesIn(grow(union(line.map((p) => ({ ...p, w: 0, h: 0 }))), 1)))) {
      if (mode !== 'blocked' && c.bendpoints.length) result[c.id] = [];
      usage.addLine(c.source, c.target, line, busOf(c, input.junctions));
      continue;
    }
    todo.push({ c, s, t, obstaclesIn });
  }
  return { todo, result, usage, whole };
}

/** Ids of the connections whose line, as drawn now, runs through another element (same rules as routing). */
export function blockedConnections(input: RouteInput): string[] {
  return survey(input, 'blocked').todo.map((p) => p.c.id);
}

/**
 * New bendpoints for the connections whose route changes, by connection id (see RouteMode).
 * A blocked connection that cannot be routed keeps its line ('blocked') or becomes straight
 * ('reset'); so do the connections left when ROUTE_TOTAL_LIMIT is used up (shortest first), and
 * every connection of a view with more than ROUTE_MAX_NODES nodes. Bendpoints are whole pixels.
 */
export function routeConnections(input: RouteInput, mode: RouteMode): Record<string, Point[]> {
  const { boxes } = input;
  if (Object.keys(boxes).length > ROUTE_MAX_NODES) {
    if (mode === 'blocked') return {};
    return Object.fromEntries(input.connections.filter((c) => c.bendpoints.length).map((c) => [c.id, []]));
  }
  const { todo, result, usage, whole } = survey(input, mode);
  const budget = { left: ROUTE_TOTAL_LIMIT };

  // Shorter connections first: they get the nearest lanes.
  const length = (x: (typeof todo)[number]) => Math.abs(centre(x.s).x - centre(x.t).x) + Math.abs(centre(x.s).y - centre(x.t).y);
  todo.sort((a, b) => length(a) - length(b) || compareIds(a.c.id, b.c.id));
  for (const { c, s, t, obstaclesIn } of todo) {
    const near = grow(union([s, t]), 4 * ROUTE_CLEARANCE + Math.max(s.w, s.h, t.w, t.h));
    let route: Pt[] | null = null;
    for (const region of contains(near, whole) ? [near] : [near, whole]) {
      if (budget.left <= 0) break;
      const local = { left: Math.min(ROUTE_STATE_LIMIT, budget.left) };
      route = searchRoute({ s, t, source: c.source, target: c.target }, obstaclesIn(grow(region, ROUTE_CLEARANCE + 1)), region, usage, local, usage.bus(busOf(c, input.junctions)));
      budget.left -= Math.min(ROUTE_STATE_LIMIT, budget.left) - Math.max(0, local.left);
      if (route) break;
    }
    if (route) {
      const bends = route.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
      result[c.id] = bends;
      usage.addLine(c.source, c.target, linePoints(s, t, bends), busOf(c, input.junctions));
    } else if (mode !== 'blocked' && c.bendpoints.length) {
      result[c.id] = [];
    }
  }
  return result;
}

/** Uniform bucket grid over boxes, so a connection only looks at the boxes near it. */
class BoxIndex {
  private static CELL = 256;
  private buckets = new Map<number, number[]>();
  private seen: Int32Array;
  private stamp = 0;
  constructor(private boxes: RouteBox[]) {
    this.seen = new Int32Array(boxes.length);
    boxes.forEach((b, i) => this.cells(b, (k) => (this.buckets.get(k) ?? this.buckets.set(k, []).get(k)!).push(i)));
  }
  private cells(b: RouteBox, visit: (key: number) => void) {
    const c = BoxIndex.CELL;
    const x0 = Math.floor(b.x / c);
    const x1 = Math.floor((b.x + b.w) / c);
    const y0 = Math.floor(b.y / c);
    const y1 = Math.floor((b.y + b.h) / c);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) visit((x + 32768) * 65536 + (y + 32768));
  }
  /** Indices of the boxes overlapping `r`, ascending. */
  query(r: RouteBox): number[] {
    const out: number[] = [];
    this.stamp++;
    this.cells(r, (k) => {
      for (const i of this.buckets.get(k) ?? []) {
        if (this.seen[i] === this.stamp) continue;
        this.seen[i] = this.stamp;
        if (touches(this.boxes[i], r)) out.push(i);
      }
    });
    return out.sort((a, b) => a - b);
  }
}
const touches = (a: RouteBox, b: RouteBox) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

/**
 * routeConnections for a view: boxes are the view's nodes, groupings never block, and only
 * connections between two nodes of the view are considered.
 */
export function routeViewConnections(project: Project, view: View, mode: RouteMode): Record<string, Point[]> {
  return routeConnections(viewRouteInput(project, view), mode);
}

/** Connections of a view that run through another element as drawn now (see blockedConnections). */
export function blockedViewConnections(project: Project, view: View): string[] {
  return blockedConnections(viewRouteInput(project, view));
}

/** Relationship types drawn dashed or dotted (RELATIONSHIP_NOTATION_4 in archimate-notation). */
const DASHED_TYPES = new Set(['realization', 'access', 'influence', 'flow']);

function viewRouteInput(project: Project, view: View): RouteInput {
  const boxes: Record<string, RouteBox> = {};
  const passThrough = new Set<string>();
  const junctions = new Set<string>();
  for (const n of view.nodes) {
    boxes[n.id] = { x: n.x, y: n.y, w: n.w, h: n.h };
    if (project.elements[n.conceptId]?.type === 'grouping') passThrough.add(n.id);
    if (project.elements[n.conceptId]?.type === 'junction') junctions.add(n.id);
  }
  const dashed = (relationshipId: string) => DASHED_TYPES.has(project.relationships[relationshipId]?.type ?? '');
  return {
    boxes,
    passThrough,
    junctions,
    connections: view.connections.map((c) => ({ id: c.id, source: c.sourceNodeId, target: c.targetNodeId, bendpoints: c.bendpoints, dashed: dashed(c.relationshipId) })),
  };
}
