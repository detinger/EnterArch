import { describe, expect, it } from 'vitest';
import { DEFAULT_NODE_SIZE, JUNCTION_NODE_SIZE, type LayoutOptionsInput, type Project, type View } from '@enterarch/archimate-core';
import { validateProject } from '@enterarch/archimate-rules';
import {
  ASPECT_ORDER,
  BAND_HEADER_HEIGHT,
  BAND_PADDING,
  DOMAIN_BAND_ORDER,
  GRID,
  LAYOUT_CONVENTIONS,
  LAYOUT_VIEW_NOTE,
  classify,
  layoutElements,
  layoutView,
  materializeView,
  runQuery,
  type LayoutBox,
} from '../src/index.ts';
import { library, mini, shuffled } from './fixture.ts';

const p = library();
const allIds = Object.keys(p.elements);
const allRels = Object.keys(p.relationships);

const intersects = (a: LayoutBox, b: LayoutBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function expectNoOverlap(boxes: LayoutBox[]) {
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(intersects(boxes[i], boxes[j]), `${JSON.stringify(boxes[i])} × ${JSON.stringify(boxes[j])}`).toBe(false);
}
function expectOnGrid(points: { x: number; y: number }[]) {
  for (const b of points) {
    expect(b.x % GRID).toBe(0);
    expect(b.y % GRID).toBe(0);
  }
}
const inside = (inner: LayoutBox, outer: LayoutBox) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

const KINDS: LayoutOptionsInput[] = [
  { kind: 'domain-bands' },
  { kind: 'domain-bands', orientation: 'horizontal', maxPerRow: 3 },
  { kind: 'domain-bands', collapsedDomains: ['technology'] },
  { kind: 'layered' },
  { kind: 'layered', orientation: 'horizontal' },
  { kind: 'grid', maxPerRow: 5 },
  { kind: 'tree', rootIds: ['app-ils'] },
  { kind: 'tree', orientation: 'horizontal', rootIds: ['plat-base', 'goal-access'], gapX: 0, gapY: 0 },
];

describe('layoutElements: common guarantees', () => {
  it('every kind: grid-snapped, non-overlapping, sized by type, starts at the margin, bounded', () => {
    for (const options of KINDS) {
      const r = layoutElements(p, allIds, allRels, options);
      const boxes = Object.values(r.boxes);
      expectOnGrid(boxes);
      expectNoOverlap(boxes);
      expect(Math.min(...boxes.map((b) => b.x))).toBeGreaterThanOrEqual(40);
      expect(Math.min(...boxes.map((b) => b.y))).toBeGreaterThanOrEqual(40);
      expect(r.boxes['j-and']).toMatchObject(JUNCTION_NODE_SIZE);
      expect(r.boxes['app-ils'] ?? DEFAULT_NODE_SIZE).toMatchObject(DEFAULT_NODE_SIZE);
      for (const b of [...boxes, ...r.bands.map((x) => x.box)]) expect(inside(b, r.bounds)).toBe(true);
    }
  });

  it('is deterministic: repeated calls, shuffled inputs and shuffled model insertion order', () => {
    for (const options of KINDS) {
      const a = JSON.stringify(layoutElements(p, allIds, allRels, options));
      expect(JSON.stringify(layoutElements(p, allIds, allRels, options))).toBe(a);
      expect(JSON.stringify(layoutElements(p, shuffled(allIds, 5), shuffled(allRels, 6), options))).toBe(a);
      const q = library(11);
      expect(JSON.stringify(layoutElements(q, Object.keys(q.elements), Object.keys(q.relationships), options))).toBe(a);
    }
  });

  it('ignores unknown ids, duplicates and relationships with an end outside the set', () => {
    const r = layoutElements(p, ['app-ils', 'nope', 'app-ils', 'app-portal'], ['r-serve-ils-portal', 'r-serve-host-ils', 'zzz'], { kind: 'layered' });
    expect(Object.keys(r.boxes)).toEqual(['app-ils', 'app-portal']);
    expect(layoutElements(p, [], [], { kind: 'tree' })).toEqual({ boxes: {}, bands: [], bounds: { x: 0, y: 0, w: 0, h: 0 } });
  });

  it('publishes one plain sentence per kind', () => {
    expect(Object.keys(LAYOUT_CONVENTIONS).sort()).toEqual(['domain-bands', 'grid', 'layered', 'tree']);
    for (const s of Object.values(LAYOUT_CONVENTIONS)) expect(s).toMatch(/^[A-Z].*\.$/);
    expect(LAYOUT_VIEW_NOTE).toMatch(/Locked/);
  });
});

describe('domain-bands', () => {
  it('vertical: bands stacked in band order with a header; elements in their band, rows of maxPerRow', () => {
    const r = layoutElements(p, allIds, allRels, { kind: 'domain-bands', maxPerRow: 4 });
    expect(r.bands.map((b) => b.domain)).toEqual(DOMAIN_BAND_ORDER);
    expect(r.bands.map((b) => b.name)).toEqual(['Motivation', 'Strategy', 'Business', 'Common', 'Application', 'Technology', 'Implementation and migration', 'Other']);
    expect(r.bands.find((b) => b.domain === 'business')!.count).toBe(11);
    expectNoOverlap(r.bands.map((b) => b.box));
    for (let i = 1; i < r.bands.length; i++) expect(r.bands[i].box.y).toBeGreaterThan(r.bands[i - 1].box.y);
    expect(new Set(r.bands.map((b) => b.box.w)).size).toBe(1);
    for (const id of allIds) {
      const band = r.bands.find((b) => b.domain === classify(p, p.elements[id]).domain)!;
      expect(inside(r.boxes[id], band.box)).toBe(true);
      expect(r.boxes[id].y).toBeGreaterThanOrEqual(band.box.y + BAND_HEADER_HEIGHT);
      expect(r.boxes[id].x).toBeGreaterThanOrEqual(band.box.x + BAND_PADDING);
    }
    const rows = new Map<number, number>();
    for (const b of Object.values(r.boxes)) rows.set(b.y, (rows.get(b.y) ?? 0) + 1);
    expect(Math.max(...rows.values())).toBeLessThanOrEqual(4);
    // Within a band, reading rows top to bottom and left to right keeps aspect order.
    for (const band of r.bands) {
      const ids = allIds.filter((id) => r.boxes[id] && inside(r.boxes[id], band.box));
      ids.sort((a, b) => r.boxes[a].y - r.boxes[b].y || r.boxes[a].x - r.boxes[b].x);
      const aspects = ids.map((id) => ASPECT_ORDER.indexOf(classify(p, p.elements[id]).aspect));
      expect(aspects, band.name).toEqual([...aspects].sort((a, b) => a - b));
    }
  });

  it('places connected elements next to each other, unconnected ones last', () => {
    const q = mini(['alpha', 'beta', 'gamma'], [['r1', 'association', 'alpha', 'gamma']]);
    const r = layoutElements(q, ['alpha', 'beta', 'gamma'], ['r1'], { kind: 'domain-bands' });
    const x = (id: string) => r.boxes[id].x;
    // One column step: 120px wide plus the default 64px gap, on the 16px grid.
    expect(Math.abs(x('alpha') - x('gamma'))).toBe(192);
    expect(x('beta')).toBeGreaterThan(Math.max(x('alpha'), x('gamma')));
  });

  it('lines up an element with the related element in another band', () => {
    const q = mini(
      [['clerk', 'business-actor', 'Clerk'], 'a-app', 'b-app', 'c-app', 'd-app'],
      [['r1', 'association', 'clerk', 'd-app']],
    );
    for (const orientation of ['vertical', 'horizontal'] as const) {
      const r = layoutElements(q, Object.keys(q.elements), ['r1'], { kind: 'domain-bands', orientation });
      const axis = orientation === 'vertical' ? 'x' : 'y';
      expect(r.boxes.clerk[axis], orientation).toBe(r.boxes['d-app'][axis]);
    }
  });

  it('reads triggering and flow in their direction, whatever the element order', () => {
    const steps = [['p1', 'process', 'Pay'], ['p2', 'process', 'Check out'], ['p3', 'process', 'Browse']] as [string, string, string][];
    for (const forward of [true, false]) {
      const rels: [string, 'triggering' | 'flow', string, string][] = forward
        ? [['t1', 'triggering', 'p1', 'p2'], ['t2', 'flow', 'p2', 'p3']]
        : [['t1', 'triggering', 'p3', 'p2'], ['t2', 'flow', 'p2', 'p1']];
      const q = mini(steps, rels);
      const r = layoutElements(q, ['p1', 'p2', 'p3'], ['t1', 't2'], { kind: 'domain-bands' });
      const [first, , last] = forward ? ['p1', 'p2', 'p3'] : ['p3', 'p2', 'p1'];
      expect(r.boxes[first].x, `forward ${forward}`).toBeLessThan(r.boxes.p2.x);
      expect(r.boxes.p2.x, `forward ${forward}`).toBeLessThan(r.boxes[last].x);
    }
  });

  it('horizontal: bands side by side as columns of up to maxPerRow elements', () => {
    const r = layoutElements(p, allIds, allRels, { kind: 'domain-bands', orientation: 'horizontal', maxPerRow: 3 });
    expect(new Set(r.bands.map((b) => b.box.y)).size).toBe(1);
    expect(new Set(r.bands.map((b) => b.box.h)).size).toBe(1);
    for (let i = 1; i < r.bands.length; i++) expect(r.bands[i].box.x).toBeGreaterThanOrEqual(r.bands[i - 1].box.x + r.bands[i - 1].box.w);
    const cols = new Map<number, number>();
    for (const b of Object.values(r.boxes)) cols.set(b.x, (cols.get(b.x) ?? 0) + 1);
    expect(Math.max(...cols.values())).toBeLessThanOrEqual(3);
    const business = r.bands.find((b) => b.domain === 'business')!;
    expect(Object.values(r.boxes).filter((b) => inside(b, business.box))).toHaveLength(11);
  });

  it('collapsed domains: no boxes, band kept with its count and room for one summary node', () => {
    const r = layoutElements(p, allIds, allRels, { kind: 'domain-bands', collapsedDomains: ['technology', 'motivation'] });
    const tech = r.bands.find((b) => b.domain === 'technology')!;
    expect(tech).toMatchObject({ collapsed: true, count: 7 });
    expect(r.bands.find((b) => b.domain === 'motivation')).toMatchObject({ collapsed: true, count: 5 });
    expect(tech.box.h).toBeGreaterThanOrEqual(BAND_HEADER_HEIGHT + DEFAULT_NODE_SIZE.h);
    expect(tech.box.w).toBeGreaterThanOrEqual(2 * BAND_PADDING + DEFAULT_NODE_SIZE.w);
    expect(r.boxes['node-vm']).toBeUndefined();
    expect(r.boxes['goal-access']).toBeUndefined();
    expect(Object.keys(r.boxes)).toHaveLength(42 - 12);
    expect(r.bands.filter((b) => !b.collapsed).every((b) => !b.collapsed && b.count > 0)).toBe(true);
    // Collapsed bands in a materialized view: relationships to hidden elements are omitted.
    const m = materializeView(p, { name: 'Collapsed', query: {}, layout: { kind: 'domain-bands', collapsedDomains: ['technology'] } }, 'gv');
    expect(m.view.nodes.some((n) => n.conceptId === 'node-vm')).toBe(false);
    expect(m.view.connections.some((c) => c.relationshipId === 'r-serve-host-ils')).toBe(false);
    expect(validateProject({ ...p, views: [...p.views, m.view] }).filter((d) => d.severity === 'error')).toEqual([]);
  });
});

describe('layered', () => {
  const cyc = mini(['A', 'B', 'C', 'D', 'E'], [
    ['r1', 'serving', 'A', 'B'],
    ['r2', 'serving', 'B', 'C'],
    ['r3', 'serving', 'C', 'A'],
    ['r4', 'serving', 'C', 'D'],
  ]);
  const ids = ['A', 'B', 'C', 'D', 'E'];
  const rels = ['r1', 'r2', 'r3', 'r4'];

  it('breaks cycles by ignoring back edges found in sorted-id DFS, then layers source → target', () => {
    const r = layoutElements(cyc, ids, rels, { kind: 'layered' });
    const y = (id: string) => r.boxes[id].y;
    expect(y('A')).toBe(y('E')); // A and the isolated E are sources
    expect(y('A')).toBeLessThan(y('B'));
    expect(y('B')).toBeLessThan(y('C'));
    expect(y('C')).toBeLessThan(y('D'));
    const h = layoutElements(cyc, ids, rels, { kind: 'layered', orientation: 'horizontal' });
    expect(h.boxes.A.x).toBeLessThan(h.boxes.B.x);
    expect(h.boxes.C.x).toBeLessThan(h.boxes.D.x);
    expect(h.boxes.A.x).toBe(h.boxes.E.x);
  });

  it('on the fixture, every relationship outside a cycle points downwards', () => {
    const r = layoutElements(p, allIds, allRels, { kind: 'layered' });
    const succ = new Map<string, string[]>();
    for (const rel of Object.values(p.relationships)) succ.set(rel.source, [...(succ.get(rel.source) ?? []), rel.target]);
    const reaches = (from: string, to: string) => {
      const seen = new Set<string>();
      const stack = [from];
      while (stack.length) {
        const u = stack.pop()!;
        if (u === to) return true;
        if (seen.has(u)) continue;
        seen.add(u);
        stack.push(...(succ.get(u) ?? []));
      }
      return false;
    };
    let checked = 0;
    for (const rel of Object.values(p.relationships)) {
      if (reaches(rel.target, rel.source)) continue; // part of a cycle
      expect(r.boxes[rel.source].y, rel.id).toBeLessThan(r.boxes[rel.target].y);
      checked++;
    }
    expect(checked).toBe(56); // all but the app-ils ⇄ app-portal serving cycle
  });

  it('orders a layer by barycentre, ties by name', () => {
    // Two sources, each with its own child; children follow their parents' order.
    const q = mini([['s1', 'application-component', 'Zulu'], ['s2', 'application-component', 'Alpha'], ['t1', 'application-component', 'Bravo'], ['t2', 'application-component', 'Yankee']], [
      ['r1', 'serving', 's1', 't1'],
      ['r2', 'serving', 's2', 't2'],
    ]);
    const r = layoutElements(q, ['s1', 's2', 't1', 't2'], ['r1', 'r2'], { kind: 'layered' });
    expect(r.boxes.s2.x).toBeLessThan(r.boxes.s1.x); // Alpha before Zulu
    expect(r.boxes.t2.x).toBeLessThan(r.boxes.t1.x); // Yankee under Alpha, Bravo under Zulu
  });
});

describe('grid', () => {
  it('rows of maxPerRow in query order', () => {
    const r = layoutElements(p, allIds, allRels, { kind: 'grid', maxPerRow: 5 });
    const order = runQuery(p, {}).elementIds;
    const keys = Object.keys(r.boxes);
    expect(keys).toEqual(order);
    const pos = keys.map((k) => r.boxes[k]);
    for (let i = 1; i < pos.length; i++) {
      if (i % 5 === 0) expect(pos[i].y).toBeGreaterThan(pos[i - 1].y);
      else {
        expect(pos[i].y).toBe(pos[i - 1].y);
        expect(pos[i].x).toBeGreaterThan(pos[i - 1].x);
      }
    }
    expect(new Set(pos.map((b) => b.x)).size).toBe(5);
  });
});

describe('tree', () => {
  const t = mini(['R', 'A', 'B', 'C', 'D', 'X'], [
    ['r1', 'serving', 'R', 'A'],
    ['r2', 'serving', 'B', 'R'], // direction is ignored
    ['r3', 'serving', 'A', 'C'],
    ['r4', 'serving', 'A', 'D'],
    ['r5', 'serving', 'B', 'D'], // not a tree edge
  ]);
  const ids = ['R', 'A', 'B', 'C', 'D', 'X'];
  const rels = ['r1', 'r2', 'r3', 'r4', 'r5'];
  const cx = (b: LayoutBox) => b.x + b.w / 2;

  it('BFS from the roots ignoring direction, parents centred over children, unreachable in a final row', () => {
    const r = layoutElements(t, ids, rels, { kind: 'tree', rootIds: ['R'] });
    const b = r.boxes;
    expect(b.A.y).toBe(b.B.y);
    expect(b.C.y).toBe(b.D.y);
    expect(b.R.y).toBeLessThan(b.A.y);
    expect(b.A.y).toBeLessThan(b.C.y);
    expect(b.A.x).toBeLessThan(b.B.x); // children ordered by name
    expect(Math.abs(cx(b.R) - (cx(b.A) + cx(b.B)) / 2)).toBeLessThanOrEqual(GRID / 2);
    expect(Math.abs(cx(b.A) - (cx(b.C) + cx(b.D)) / 2)).toBeLessThanOrEqual(GRID / 2);
    expect(b.X.y).toBeGreaterThan(b.C.y); // not connected to the root
  });

  it('horizontal orientation grows to the right; default root is the first element in query order', () => {
    const h = layoutElements(t, ids, rels, { kind: 'tree', orientation: 'horizontal', rootIds: ['R'] });
    expect(h.boxes.R.x).toBeLessThan(h.boxes.A.x);
    expect(h.boxes.A.x).toBeLessThan(h.boxes.C.x);
    expect(h.boxes.X.x).toBeGreaterThan(h.boxes.C.x);
    const d = layoutElements(t, ids, rels, { kind: 'tree' });
    expect(d.boxes.A.y).toBeLessThan(d.boxes.R.y); // 'A' sorts first, so it is the root
    expect(layoutElements(t, ids, rels, { kind: 'tree', rootIds: ['missing'] })).toEqual(d);
  });
});

describe('layoutView', () => {
  function manual(): View {
    const base = materializeView(p, { name: 'Manual', query: { domains: ['application', 'technology'] }, layout: { kind: 'grid' } }, 'mv').view;
    return {
      ...base,
      nodes: base.nodes.map((n) => {
        if (n.conceptId === 'app-ils') return { ...n, x: 64, y: 64, locked: true };
        if (n.conceptId === 'node-vm') return { ...n, w: 240, h: 120 };
        return n;
      }),
    };
  }

  it('omits locked occurrences and groupings, uses occurrence sizes, and stays clear of kept nodes', () => {
    let proj: Project = { ...p };
    const view = manual();
    proj = { ...proj, elements: { ...proj.elements, grp: { id: 'grp', type: 'grouping', name: 'Hosting', documentation: '', properties: [] } } };
    const withGroup: View = { ...view, nodes: [...view.nodes, { id: 'mv~grp', conceptId: 'grp', x: 600, y: 40, w: 400, h: 300, variant: 'box', locked: false }] };
    for (const options of KINDS) {
      const pos = layoutView(proj, withGroup, options);
      expect(pos['mv~app-ils']).toBeUndefined();
      expect(pos['mv~grp']).toBeUndefined();
      const moved = withGroup.nodes.filter((n) => pos[n.id]).map((n) => ({ ...n, ...pos[n.id] }));
      expect(moved).toHaveLength(withGroup.nodes.length - 2);
      expectOnGrid(moved);
      expectNoOverlap(moved);
      const kept = withGroup.nodes.filter((n) => !pos[n.id]);
      for (const m of moved) for (const k of kept) expect(intersects(m, k)).toBe(false);
      expect(JSON.stringify(layoutView(proj, withGroup, options))).toBe(JSON.stringify(pos));
    }
  });

  it('roots are element ids; every occurrence of a root is a root', () => {
    const view = materializeView(p, { name: 'T', query: { domains: ['application'] }, layout: { kind: 'grid' } }, 'tv').view;
    const pos = layoutView(p, view, { kind: 'tree', rootIds: ['do-loan'] });
    const ys = Object.values(pos).map((q) => q.y);
    expect(pos['tv~do-loan'].y).toBe(Math.min(...ys));
  });
});
