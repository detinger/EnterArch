import {
  DEFAULT_NODE_SIZE,
  JUNCTION_NODE_SIZE,
  JUNCTION_TYPE,
  LayoutOptionsSchema,
  elementType,
  getEdition,
  type DomainId,
  type LayoutOptions,
  type LayoutOptionsInput,
  type Project,
  type View,
} from '@hexarch/archimate-core';
import { compareElementNames, compareIds } from '@hexarch/analysis';
import { classify } from './filter.ts';
import { ASPECT_ORDER, DOMAIN_BAND_ORDER, queryOrderComparator } from './order.ts';

/** Snap a coordinate to the 16px grid (STYLE.md 9). */
export const GRID = 16;
export const snap = (v: number): number => Math.round(v / GRID) * GRID;
const ceilGrid = (v: number): number => Math.ceil(v / GRID) * GRID;
const floorGrid = (v: number): number => Math.floor(v / GRID) * GRID;

/** Requested outer margin. The first position is this margin rounded up to the grid (48, 48). */
export const LAYOUT_MARGIN = 40;
/** Space reserved at the top of every domain band for its label. */
export const BAND_HEADER_HEIGHT = 32;
/** Inner padding of a domain band (left, right and bottom). */
export const BAND_PADDING = 16;
/** Fixed number of barycentre sweeps (alternating down and up) in the layered layout. */
export const BARYCENTRE_SWEEPS = 8;

export interface LayoutBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutBand {
  domain: DomainId | 'other';
  name: string;
  /**
   * Band area, header included. Content starts at (box.x + BAND_PADDING, box.y +
   * BAND_HEADER_HEIGHT); a collapsed band's summary node goes there, sized DEFAULT_NODE_SIZE.
   */
  box: LayoutBox;
  /** Elements classified in this band (shown or collapsed). */
  count: number;
  collapsed: boolean;
}

export interface LayoutResult {
  boxes: Record<string, LayoutBox>;
  /** Domain bands (domain-bands layout only; empty otherwise). */
  bands: LayoutBand[];
  /** Smallest box containing every box and band; all zero when empty. */
  bounds: LayoutBox;
}

/** One plain sentence per layout kind, for display in the UI. */
export const LAYOUT_CONVENTIONS: Record<LayoutOptions['kind'], string> = {
  'domain-bands':
    'One labelled band per domain (motivation, strategy, business, common, application, technology, implementation and migration, other), Common Domain elements in their declared context. Inside a band elements keep aspect order, and a band too large for one row starts a new row for each aspect; within an aspect, connected elements are placed next to each other and in line with related elements in other bands (fixed barycentre sweeps, then name). Triggering and flow chains inside an aspect keep their order, and when more of them still point backwards than forwards the layout is mirrored, so processes read in their direction.',
  layered:
    'Every relationship points from an earlier layer to a later one (source above or left of its target), cycles are broken by ignoring back edges found in id order, and order within a layer reduces crossings with a fixed number of barycentre sweeps.',
  grid: 'Elements in rows of up to the maximum per row, ordered by domain, aspect and then name.',
  tree: 'A breadth-first tree from the root elements over the shown relationships regardless of their direction, children ordered by name and centred under their parent, with elements not connected to a root in a final row.',
};

/** How layoutView treats a manual view, for display next to the apply/undo command. */
export const LAYOUT_VIEW_NOTE =
  'Locked occurrences and groupings keep their place; if the new layout would overlap them it is moved below them. Collapsed bands do not apply to manual views.';

const GROUPING_TYPE = 'grouping';

interface Item {
  key: string;
  conceptId: string;
  w: number;
  h: number;
}

interface Edge {
  source: string;
  target: string;
  /** Triggering or flow: sets the reading direction of domain bands. */
  dynamic?: boolean;
}

const DYNAMIC_TYPES = new Set(['triggering', 'flow']);

interface Ctx {
  project: Project;
  o: LayoutOptions;
  useCtx: boolean;
  /** Items in query order (domain, aspect, name, id, then key). */
  items: Item[];
  edges: Edge[];
  /** Resolved root item keys (tree). */
  roots: string[];
}

function boundsOf(boxes: LayoutBox[]): LayoutBox {
  if (!boxes.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const x2 = Math.max(...boxes.map((b) => b.x + b.w));
  const y2 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: x2 - x, h: y2 - y };
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function bandName(project: Project, domain: DomainId | 'other'): string {
  if (domain === 'other') return 'Other';
  return getEdition(project.edition).domains.find((d) => d.id === domain)?.name ?? domain;
}

// ── domain-bands ──────────────────────────────────────────────────────────

function domainBands(ctx: Ctx): Omit<LayoutResult, 'bounds'> {
  const { project, o } = ctx;
  const origin = ceilGrid(LAYOUT_MARGIN);
  const vertical = o.orientation === 'vertical';
  const groups = new Map<DomainId | 'other', Item[]>();
  const aspectOf = new Map<string, number>();
  for (const it of ctx.items) {
    const e = project.elements[it.conceptId];
    const c = e ? classify(project, e, ctx.useCtx) : { domain: 'other' as const, aspect: 'connector' as const };
    aspectOf.set(it.key, ASPECT_ORDER.indexOf(c.aspect));
    (groups.get(c.domain) ?? groups.set(c.domain, []).get(c.domain)!).push(it);
  }
  const collapsed = new Set(o.collapsedDomains ?? []);
  const lineGap = o.gapY / 2;
  const present = DOMAIN_BAND_ORDER.filter((d) => groups.get(d)?.length);
  const open = present.filter((d) => !collapsed.has(d));
  const slots = bandSlots(
    open.map((d) => groups.get(d)!),
    ctx.edges,
    aspectOf,
    o.maxPerRow,
  );
  // Slots stay in line across bands: columns (vertical) or rows (horizontal), each as wide (or
  // tall) as the largest element placed in it; a slot no band uses takes the smallest size.
  const openItems = open.flatMap((d) => groups.get(d)!);
  const sizeAlong = (it: Item) => (vertical ? it.w : it.h);
  const slotSize = new Map<number, number>();
  for (const it of openItems) {
    const s = slots.get(it.key)!.slot;
    slotSize.set(s, Math.max(slotSize.get(s) ?? 0, sizeAlong(it)));
  }
  const smallest = openItems.length ? Math.min(...openItems.map(sizeAlong)) : 0;
  const slotStart: number[] = [];
  for (let s = 0, at = 0; s <= Math.max(-1, ...slotSize.keys()); s++) {
    slotStart.push(at);
    at += ceilGrid((slotSize.get(s) ?? smallest) + (vertical ? o.gapX : lineGap));
  }
  const linesOf = (list: Item[]): Item[][] => {
    const lines = new Map<number, Item[]>();
    for (const it of list) {
      const l = slots.get(it.key)!.line;
      (lines.get(l) ?? lines.set(l, []).get(l)!).push(it);
    }
    return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, items]) => items);
  };
  const plans = present.map((domain) => {
    const list = groups.get(domain)!;
    const rel = new Map<string, { x: number; y: number }>();
    let cw = 0;
    let ch = 0;
    if (collapsed.has(domain)) {
      cw = DEFAULT_NODE_SIZE.w;
      ch = DEFAULT_NODE_SIZE.h;
    } else if (vertical) {
      // Lines are rows stacked downwards; a slot is a column.
      let y = 0;
      for (const row of linesOf(list)) {
        const rowH = Math.max(...row.map((it) => it.h));
        for (const it of row) {
          const x = slotStart[slots.get(it.key)!.slot];
          rel.set(it.key, { x, y });
          cw = Math.max(cw, x + it.w);
        }
        ch = y + rowH;
        y += ceilGrid(rowH + lineGap);
      }
    } else {
      // Lines are columns placed rightwards; a slot is a row.
      let x = 0;
      for (const col of linesOf(list)) {
        const colW = Math.max(...col.map((it) => it.w));
        for (const it of col) {
          const y = slotStart[slots.get(it.key)!.slot];
          rel.set(it.key, { x, y });
          ch = Math.max(ch, y + it.h);
        }
        cw = x + colW;
        x += ceilGrid(colW + o.gapX);
      }
    }
    return { domain, list, collapsed: collapsed.has(domain), rel, cw, ch };
  });

  const boxes: Record<string, LayoutBox> = {};
  const bands: LayoutBand[] = [];
  const maxCw = Math.max(0, ...plans.map((p) => p.cw));
  const maxCh = Math.max(0, ...plans.map((p) => p.ch));
  let cursor = origin;
  for (const p of plans) {
    const box: LayoutBox = vertical
      ? { x: origin, y: cursor, w: ceilGrid(2 * BAND_PADDING + maxCw), h: ceilGrid(BAND_HEADER_HEIGHT + p.ch + BAND_PADDING) }
      : { x: cursor, y: origin, w: ceilGrid(2 * BAND_PADDING + p.cw), h: ceilGrid(BAND_HEADER_HEIGHT + maxCh + BAND_PADDING) };
    for (const it of p.list) {
      const r = p.rel.get(it.key);
      if (r) boxes[it.key] = { x: box.x + BAND_PADDING + r.x, y: box.y + BAND_HEADER_HEIGHT + r.y, w: it.w, h: it.h };
    }
    bands.push({ domain: p.domain, name: bandName(project, p.domain), box, count: p.list.length, collapsed: p.collapsed });
    cursor += vertical ? box.h + ceilGrid(lineGap) : box.w + ceilGrid(o.gapX);
  }
  return { boxes, bands };
}

/**
 * Line and slot of every item of the (expanded) bands. A band is filled in lines of up to
 * `perLine` items; a slot is the position along a line, shared by all bands (a column when
 * bands are stacked). Aspect order is kept: items move only within a run of one aspect. Each
 * sweep (BARYCENTRE_SWEEPS alternating down and up the bands, then one more down) sorts every run by the mean slot
 * of each item's neighbours, unconnected items last (ties: query order), then gives each line
 * its slots: in order,
 * each item as near as it fits to the mean slot of its neighbours in other bands, the others
 * packed after the previous item. Lines with free slots therefore line up with related bands.
 */
function bandSlots(bands: Item[][], edges: Edge[], aspectOf: Map<string, number>, perLine: number): Map<string, { line: number; slot: number }> {
  const bandOf = new Map<string, number>();
  const queryIndex = new Map<string, number>();
  bands.forEach((list, b) => list.forEach((it, i) => (bandOf.set(it.key, b), queryIndex.set(it.key, i))));
  const nb = new Map<string, string[]>([...bandOf.keys()].map((k) => [k, []]));
  for (const e of edges) {
    if (e.source === e.target || !bandOf.has(e.source) || !bandOf.has(e.target)) continue;
    nb.get(e.source)!.push(e.target);
    nb.get(e.target)!.push(e.source);
  }
  for (const [k, list] of nb) nb.set(k, [...new Set(list)].sort(compareIds));
  // Triggering and flow successors, to keep chains in reading order inside a run.
  const next = new Map<string, Set<string>>();
  for (const e of edges) if (e.dynamic && e.source !== e.target && bandOf.has(e.source) && bandOf.has(e.target)) (next.get(e.source) ?? next.set(e.source, new Set()).get(e.source)!).add(e.target);
  const forwards = (run: string[]): string[] => {
    const inRun = new Set(run);
    const waiting = new Map(run.map((k) => [k, 0]));
    for (const k of run) for (const t of next.get(k) ?? []) if (inRun.has(t)) waiting.set(t, waiting.get(t)! + 1);
    const out: string[] = [];
    const done = new Set<string>();
    while (out.length < run.length) {
      // The first element (in barycentre order) with no unplaced predecessor; in a cycle, the first left.
      const k = run.find((x) => !done.has(x) && waiting.get(x) === 0) ?? run.find((x) => !done.has(x))!;
      done.add(k);
      out.push(k);
      for (const t of next.get(k) ?? []) if (inRun.has(t)) waiting.set(t, waiting.get(t)! - 1);
    }
    return out;
  };
  const width = Math.min(perLine, Math.max(0, ...bands.map((l) => l.length)));
  const CONNECTOR = ASPECT_ORDER.indexOf('connector');
  // A band's lines: up to perLine items each. A band too large for one line also starts a new
  // line at each aspect change (junctions excepted), so actors, behaviour and objects get rows of their own.
  const linesOf = (keys: string[]): string[][] => {
    const runs: string[][] = [];
    if (keys.length <= perLine) runs.push(keys);
    else for (const k of keys) {
      const last = runs.at(-1);
      if (last && (aspectOf.get(k) === aspectOf.get(last[0]) || aspectOf.get(k) === CONNECTOR)) last.push(k);
      else runs.push([k]);
    }
    return runs.flatMap((r) => Array.from({ length: Math.ceil(r.length / perLine) }, (_, i) => r.slice(i * perLine, (i + 1) * perLine)));
  };
  const order = bands.map((list) => list.map((it) => it.key));
  const slot = new Map<string, number>();
  const line = new Map<string, number>();
  order.forEach((keys) => linesOf(keys).forEach((ln, l) => ln.forEach((k, i) => (slot.set(k, i), line.set(k, l)))));
  const mean = (list: string[]) => list.reduce((s, n) => s + slot.get(n)!, 0) / list.length;

  const place = (b: number) => {
    const keys = order[b];
    // Reorder each run of one aspect by the mean slot of all neighbours.
    for (let start = 0; start < keys.length; ) {
      let end = start + 1;
      while (end < keys.length && aspectOf.get(keys[end]) === aspectOf.get(keys[start])) end++;
      const run = keys.slice(start, end);
      // Unconnected items go last, so they never sit between two connected ones.
      const bary = new Map(run.map((k) => [k, nb.get(k)!.length ? mean(nb.get(k)!) : Infinity]));
      run.sort((a, c) => (bary.get(a) === bary.get(c) ? 0 : bary.get(a)! - bary.get(c)!) || queryIndex.get(a)! - queryIndex.get(c)!);
      keys.splice(start, run.length, ...forwards(run));
      start = end;
    }
    // Slots per line: as near as possible to related items in other bands, order kept.
    linesOf(keys).forEach((ln, l) => {
      const cols: number[] = [];
      ln.forEach((k, i) => {
        const lo = i === 0 ? 0 : cols[i - 1] + 1;
        const across = nb.get(k)!.filter((n) => bandOf.get(n) !== b);
        cols.push(across.length ? Math.max(lo, Math.round(mean(across))) : lo);
      });
      for (let i = ln.length - 1; i >= 0; i--) cols[i] = Math.min(cols[i], i === ln.length - 1 ? width - 1 : cols[i + 1] - 1);
      ln.forEach((k, i) => (slot.set(k, cols[i]), line.set(k, l)));
    });
  };
  // Sweeps alternate down and up; one more downward sweep ends them, so every band is last
  // placed against the final slots of the band above it.
  for (let sweep = 0; sweep <= BARYCENTRE_SWEEPS; sweep++) {
    const down = sweep % 2 === 0;
    for (let step = 0; step < order.length; step++) place(down ? step : order.length - 1 - step);
  }
  // Reading direction: when more triggering and flow relationships run against the slot order
  // than with it, mirror every slot. A mirror keeps all crossings and the alignment across bands.
  let drift = 0;
  for (const e of edges) if (e.dynamic && slot.has(e.source) && slot.has(e.target)) drift += Math.sign(slot.get(e.target)! - slot.get(e.source)!);
  if (drift < 0) for (const [k, s] of slot) slot.set(k, width - 1 - s);
  return new Map([...slot.keys()].map((k) => [k, { line: line.get(k)!, slot: slot.get(k)! }]));
}

// ── grid ──────────────────────────────────────────────────────────────────

function grid(ctx: Ctx): Record<string, LayoutBox> {
  const { o } = ctx;
  const origin = ceilGrid(LAYOUT_MARGIN);
  const rows = chunks(ctx.items, o.maxPerRow);
  // Each column as wide as its widest element.
  const colStart: number[] = [];
  for (let i = 0, at = origin; i < o.maxPerRow; i++) {
    colStart.push(at);
    at += ceilGrid(Math.max(0, ...rows.map((row) => row[i]?.w ?? 0)) + o.gapX);
  }
  const boxes: Record<string, LayoutBox> = {};
  let y = origin;
  for (const row of rows) {
    row.forEach((it, i) => (boxes[it.key] = { x: colStart[i], y, w: it.w, h: it.h }));
    y += ceilGrid(Math.max(...row.map((i) => i.h)) + o.gapY);
  }
  return boxes;
}

// ── shared axis helpers for layered and tree ─────────────────────────────

function axes(o: LayoutOptions) {
  const vertical = o.orientation === 'vertical';
  return {
    /** Size along a level (a layer or tree depth). */
    cross: (it: Item) => (vertical ? it.w : it.h),
    /** Size across levels. */
    main: (it: Item) => (vertical ? it.h : it.w),
    crossGap: vertical ? o.gapX : o.gapY,
    mainGap: vertical ? o.gapY : o.gapX,
    box: (it: Item, c: number, m: number): LayoutBox => (vertical ? { x: c, y: m, w: it.w, h: it.h } : { x: m, y: c, w: it.w, h: it.h }),
  };
}

function nameOrder(ctx: Ctx, byKey: Map<string, Item>): (a: string, b: string) => number {
  return (a, b) => compareElementNames(ctx.project, byKey.get(a)!.conceptId, byKey.get(b)!.conceptId) || compareIds(a, b);
}

// ── layered ───────────────────────────────────────────────────────────────

function layered(ctx: Ctx): Record<string, LayoutBox> {
  const byKey = new Map(ctx.items.map((i) => [i.key, i]));
  const byName = nameOrder(ctx, byKey);
  const keys = [...byKey.keys()].sort(compareIds);
  const succ = new Map<string, string[]>(keys.map((k) => [k, []]));
  const nb = new Map<string, Set<string>>(keys.map((k) => [k, new Set()]));
  for (const e of ctx.edges) {
    if (e.source === e.target) continue;
    succ.get(e.source)!.push(e.target);
    nb.get(e.source)!.add(e.target);
    nb.get(e.target)!.add(e.source);
  }
  for (const [k, list] of succ) succ.set(k, [...new Set(list)].sort(compareIds));

  // Cycle breaking: DFS in sorted-id order; edges to a node on the stack (back edges) are ignored.
  const state = new Map<string, 0 | 1 | 2>(keys.map((k) => [k, 0]));
  const dagSucc = new Map<string, string[]>(keys.map((k) => [k, []]));
  const post: string[] = [];
  for (const root of keys) {
    if (state.get(root) !== 0) continue;
    state.set(root, 1);
    const stack: { node: string; i: number }[] = [{ node: root, i: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const list = succ.get(top.node)!;
      if (top.i < list.length) {
        const v = list[top.i++];
        if (state.get(v) === 1) continue;
        dagSucc.get(top.node)!.push(v);
        if (state.get(v) === 0) {
          state.set(v, 1);
          stack.push({ node: v, i: 0 });
        }
      } else {
        state.set(top.node, 2);
        post.push(top.node);
        stack.pop();
      }
    }
  }

  // Longest-path layering: sources in layer 0, each target at least one layer after its source.
  const layerOf = new Map<string, number>(keys.map((k) => [k, 0]));
  for (const u of post.reverse()) {
    for (const v of dagSucc.get(u)!) layerOf.set(v, Math.max(layerOf.get(v)!, layerOf.get(u)! + 1));
  }
  const count = keys.length ? Math.max(...layerOf.values()) + 1 : 0;
  const layers: string[][] = Array.from({ length: count }, () => []);
  for (const k of keys) layers[layerOf.get(k)!].push(k);
  for (const l of layers) l.sort(byName);

  // Crossing reduction: barycentre of neighbours in the adjacent layer, fixed sweeps.
  const pos = new Map<string, number>();
  const index = (l: string[]) => l.forEach((k, i) => pos.set(k, i));
  layers.forEach(index);
  for (let sweep = 0; sweep < BARYCENTRE_SWEEPS; sweep++) {
    const down = sweep % 2 === 0;
    for (let step = 1; step < count; step++) {
      const li = down ? step : count - 1 - step;
      const ref = down ? li - 1 : li + 1;
      const bary = new Map<string, number>();
      for (const k of layers[li]) {
        const ns = [...nb.get(k)!].filter((n) => layerOf.get(n) === ref).sort(compareIds);
        bary.set(k, ns.length ? ns.reduce((s, n) => s + pos.get(n)!, 0) / ns.length : pos.get(k)!);
      }
      layers[li].sort((a, b) => bary.get(a)! - bary.get(b)! || byName(a, b));
      index(layers[li]);
    }
  }

  const ax = axes(ctx.o);
  const origin = ceilGrid(LAYOUT_MARGIN);
  const rows = layers.map((l) => {
    let c = 0;
    let extent = 0;
    const rel = l.map((k) => {
      const it = byKey.get(k)!;
      const at = c;
      extent = at + ax.cross(it);
      c += ceilGrid(ax.cross(it) + ax.crossGap);
      return at;
    });
    return { l, rel, extent };
  });
  const widest = Math.max(0, ...rows.map((r) => r.extent));
  const boxes: Record<string, LayoutBox> = {};
  let m = origin;
  for (const { l, rel, extent } of rows) {
    const offset = floorGrid((widest - extent) / 2);
    l.forEach((k, i) => (boxes[k] = ax.box(byKey.get(k)!, origin + offset + rel[i], m)));
    m += ceilGrid(Math.max(...l.map((k) => ax.main(byKey.get(k)!))) + ax.mainGap);
  }
  return boxes;
}

// ── tree ──────────────────────────────────────────────────────────────────

function tree(ctx: Ctx): Record<string, LayoutBox> {
  const byKey = new Map(ctx.items.map((i) => [i.key, i]));
  if (!byKey.size) return {};
  const byName = nameOrder(ctx, byKey);
  const ax = axes(ctx.o);
  const origin = ceilGrid(LAYOUT_MARGIN);
  const roots = [...new Set(ctx.roots.filter((k) => byKey.has(k)))];
  if (!roots.length) roots.push(ctx.items[0].key);

  const nb = new Map<string, Set<string>>([...byKey.keys()].map((k) => [k, new Set()]));
  for (const e of ctx.edges) {
    if (e.source === e.target) continue;
    nb.get(e.source)!.add(e.target);
    nb.get(e.target)!.add(e.source);
  }
  const depth = new Map<string, number>();
  const children = new Map<string, string[]>();
  const queue = [...roots];
  for (const r of roots) depth.set(r, 0);
  for (let i = 0; i < queue.length; i++) {
    const u = queue[i];
    const kids: string[] = [];
    for (const v of [...nb.get(u)!].sort(byName)) {
      if (depth.has(v)) continue;
      depth.set(v, depth.get(u)! + 1);
      kids.push(v);
      queue.push(v);
    }
    children.set(u, kids);
  }

  // Tidy placement in slot units: leaves left to right, parents centred over their children.
  const unit = new Map<string, number>();
  let next = 0;
  const placeSubtree = (u: string): void => {
    const kids = children.get(u) ?? [];
    if (!kids.length) {
      unit.set(u, next++);
      return;
    }
    kids.forEach(placeSubtree);
    unit.set(u, (unit.get(kids[0])! + unit.get(kids[kids.length - 1])!) / 2);
  };
  roots.forEach(placeSubtree);

  const slot = ceilGrid(Math.max(...ctx.items.map(ax.cross)) + ax.crossGap);
  const levels: string[][] = [];
  for (const k of queue) (levels[depth.get(k)!] ??= []).push(k);
  const boxes: Record<string, LayoutBox> = {};
  let m = origin;
  for (const level of levels) {
    level.sort((a, b) => unit.get(a)! - unit.get(b)! || byName(a, b));
    let minNext = -Infinity;
    for (const k of level) {
      const it = byKey.get(k)!;
      // Snapping can pull neighbours together by less than one grid step; push right if needed.
      const c = Math.max(snap(origin + unit.get(k)! * slot), minNext);
      boxes[k] = ax.box(it, c, m);
      minNext = ceilGrid(c + ax.cross(it) + ax.crossGap);
    }
    m += ceilGrid(Math.max(...level.map((k) => ax.main(byKey.get(k)!))) + ax.mainGap);
  }

  // Elements not connected to a root: final rows (columns when horizontal), query order.
  const rest = ctx.items.filter((i) => !depth.has(i.key));
  for (const line of chunks(rest, ctx.o.maxPerRow)) {
    line.forEach((it, i) => (boxes[it.key] = ax.box(it, origin + i * slot, m)));
    m += ceilGrid(Math.max(...line.map(ax.main)) + ax.mainGap);
  }
  return boxes;
}

// ── entry points ──────────────────────────────────────────────────────────

function computeLayout(ctx: Ctx): LayoutResult {
  const cmp = queryOrderComparator(ctx.project, ctx.useCtx);
  ctx.items.sort((a, b) => cmp(a.conceptId, b.conceptId) || compareIds(a.key, b.key));
  let boxes: Record<string, LayoutBox>;
  let bands: LayoutBand[] = [];
  switch (ctx.o.kind) {
    case 'domain-bands':
      ({ boxes, bands } = domainBands(ctx));
      break;
    case 'layered':
      boxes = layered(ctx);
      break;
    case 'grid':
      boxes = grid(ctx);
      break;
    case 'tree':
      boxes = tree(ctx);
      break;
  }
  // Stable key order (query order) for serialization.
  const ordered: Record<string, LayoutBox> = {};
  for (const it of ctx.items) if (boxes[it.key]) ordered[it.key] = boxes[it.key];
  return { boxes: ordered, bands, bounds: boundsOf([...Object.values(ordered), ...bands.map((b) => b.box)]) };
}

function sizeOf(project: Project, id: string): { w: number; h: number } {
  return project.elements[id]?.type === JUNCTION_TYPE ? JUNCTION_NODE_SIZE : DEFAULT_NODE_SIZE;
}

/**
 * Lay out elements (keys of `boxes` are element ids). Unknown and duplicate ids are
 * ignored; only relationships whose ends are both laid out are used. Elements use
 * DEFAULT_NODE_SIZE, junctions JUNCTION_NODE_SIZE. Every coordinate is a multiple of GRID,
 * the first position is LAYOUT_MARGIN rounded up to the grid, and boxes never overlap.
 * The result depends only on the sets of ids, never on their input order.
 *
 * - domain-bands: see LAYOUT_CONVENTIONS. Vertical = bands stacked top to bottom, each
 *   filled in rows of up to maxPerRow; horizontal = bands side by side as columns, each
 *   filled in columns of up to maxPerRow. A collapsed domain's elements get no box; its
 *   band still appears (collapsed, with count) sized for one summary node. Empty bands
 *   are omitted. Junctions fall in the 'other' band.
 * - layered: longest-path layering source → target after DFS cycle breaking; within-layer
 *   order by BARYCENTRE_SWEEPS barycentre sweeps, ties by name then id; layers are centred.
 *   maxPerRow does not apply.
 * - grid: query order, maxPerRow columns; orientation does not apply.
 * - tree: multi-source BFS from `rootIds` (default: the first element in query order)
 *   ignoring relationship direction; children by name then id; parents centred over their
 *   children; unreachable elements in final rows of up to maxPerRow.
 * gapX is always the horizontal gap and gapY the vertical gap (rows inside a band use gapY/2).
 */
export function layoutElements(
  project: Project,
  elementIds: string[],
  relationshipIds: string[],
  options: LayoutOptionsInput,
  opts: { useDomainContext?: boolean } = {},
): LayoutResult {
  const o = LayoutOptionsSchema.parse(options);
  const keys = new Set<string>();
  const items: Item[] = [];
  for (const id of elementIds) {
    if (keys.has(id) || !Object.hasOwn(project.elements, id)) continue;
    keys.add(id);
    items.push({ key: id, conceptId: id, ...sizeOf(project, id) });
  }
  const edges = [...new Set(relationshipIds)].sort(compareIds).flatMap((rid) => {
    const r = Object.hasOwn(project.relationships, rid) ? project.relationships[rid] : undefined;
    return r && keys.has(r.source) && keys.has(r.target) ? [{ source: r.source, target: r.target, dynamic: DYNAMIC_TYPES.has(r.type) }] : [];
  });
  const roots = (o.rootIds ?? []).filter((id) => keys.has(id));
  return computeLayout({ project, o, useCtx: opts.useDomainContext ?? true, items, edges, roots });
}

const intersects = (a: LayoutBox, b: LayoutBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Positions for the occurrences of an existing manual view (keys = occurrence ids), using
 * each occurrence's own w/h and the view's connections. Locked occurrences, groupings and
 * occurrences of missing elements are omitted: they keep their position (LAYOUT_VIEW_NOTE).
 * When the new layout would overlap any of them it is shifted down, as a whole, below the
 * lowest of them. `rootIds` are element ids (every occurrence of a root is a root).
 * `collapsedDomains` is ignored. Domain context is used. One call = one undoable command.
 */
export function layoutView(project: Project, view: View, options: LayoutOptionsInput): Record<string, { x: number; y: number }> {
  const o: LayoutOptions = { ...LayoutOptionsSchema.parse(options), collapsedDomains: [] };
  const items: Item[] = [];
  const kept: LayoutBox[] = [];
  for (const n of view.nodes) {
    const e = project.elements[n.conceptId];
    if (n.locked || !e || e.type === GROUPING_TYPE) kept.push({ x: n.x, y: n.y, w: n.w, h: n.h });
    else items.push({ key: n.id, conceptId: n.conceptId, w: n.w, h: n.h });
  }
  const keys = new Set(items.map((i) => i.key));
  const edges = [...view.connections]
    .sort((a, b) => compareIds(a.id, b.id))
    .filter((c) => keys.has(c.sourceNodeId) && keys.has(c.targetNodeId))
    .map((c) => ({ source: c.sourceNodeId, target: c.targetNodeId, dynamic: DYNAMIC_TYPES.has(project.relationships[c.relationshipId]?.type ?? '') }));
  const roots = (o.rootIds ?? []).flatMap((cid) =>
    items
      .filter((i) => i.conceptId === cid)
      .map((i) => i.key)
      .sort(compareIds),
  );
  const { boxes } = computeLayout({ project, o, useCtx: true, items, edges, roots });
  const placed = Object.values(boxes);
  let dy = 0;
  if (placed.some((b) => kept.some((k) => intersects(b, k)))) {
    const keptBottom = Math.max(...kept.map((k) => k.y + k.h));
    dy = ceilGrid(keptBottom + o.gapY) - Math.min(...placed.map((b) => b.y));
  }
  const positions: Record<string, { x: number; y: number }> = {};
  for (const n of view.nodes) {
    const b = boxes[n.id];
    if (b) positions[n.id] = { x: b.x, y: b.y + dy };
  }
  return positions;
}

/**
 * Legacy domain-band arrangement of a manual view, kept unchanged for compatibility (HEXarch
 * itself now uses layoutView and routeViewConnections): one horizontal band per domain (Common Domain instances use
 * their declared context), ordered by aspect, then name, then id. Locked nodes and groupings
 * keep their position. Coordinates are not snapped. Returns new positions only; callers
 * commit them as one undoable command.
 * @deprecated Prefer `layoutView(project, view, { kind: 'domain-bands' })` (grid-snapped, band headers, all layout kinds).
 */
export function domainBandLayout(project: Project, view: View, opts: { gapX?: number; gapY?: number; maxPerRow?: number } = {}): Record<string, { x: number; y: number }> {
  const gapX = opts.gapX ?? 40;
  const gapY = opts.gapY ?? 60;
  const maxPerRow = opts.maxPerRow ?? 6;
  const bands = new Map<string, View['nodes']>();
  for (const n of view.nodes) {
    if (n.locked) continue;
    const e = project.elements[n.conceptId];
    const def = e ? elementType(project.edition, e.type) : undefined;
    const domain = def ? (def.acceptsDomainContext && e?.domainContext ? e.domainContext : def.domain) : 'other';
    if (e?.type === 'grouping') continue;
    bands.set(domain, [...(bands.get(domain) ?? []), n]);
  }
  const positions: Record<string, { x: number; y: number }> = {};
  let y = 40;
  for (const band of DOMAIN_BAND_ORDER) {
    const nodes = bands.get(band);
    if (!nodes?.length) continue;
    nodes.sort((a, b) => {
      const ea = project.elements[a.conceptId];
      const eb = project.elements[b.conceptId];
      const da = ea ? elementType(project.edition, ea.type) : undefined;
      const db = eb ? elementType(project.edition, eb.type) : undefined;
      return (
        ASPECT_ORDER.indexOf(da?.aspect ?? 'connector') - ASPECT_ORDER.indexOf(db?.aspect ?? 'connector') ||
        (ea?.name ?? '').localeCompare(eb?.name ?? '') ||
        a.id.localeCompare(b.id)
      );
    });
    let rowH = 0;
    nodes.forEach((n, i) => {
      const col = i % maxPerRow;
      if (col === 0 && i > 0) {
        y += rowH + gapY / 2;
        rowH = 0;
      }
      positions[n.id] = { x: 40 + col * (120 + gapX), y };
      rowH = Math.max(rowH, n.h);
    });
    y += rowH + gapY;
  }
  return positions;
}
