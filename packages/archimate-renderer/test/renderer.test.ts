import { describe, expect, it } from 'vitest';
import { ARCHIMATE_4_ELEMENTS, addConnectionToView, addElement, addNodeToView, addRelationship, createProject, type Project } from '@enterarch/archimate-core';
import { NOTATION_THEMES, RELATIONSHIP_NOTATION_4, type SvgNode } from '@enterarch/archimate-notation';
import { buildScene, clipAtBox, elementPrimitive, markerDefs, relationshipPrimitive, renderViewSvg, routeConnection, textWidth, toSvgString, wrapText } from '../src/index.ts';

/**
 * Vector structural assertions (PLAN.md 4.1). These pin EnterArch's own drawing contract.
 * They do not establish conformity with official figures; that needs human review.
 */
const theme = NOTATION_THEMES.light;

function find(node: SvgNode | string | null | undefined, pred: (n: SvgNode) => boolean, out: SvgNode[] = []): SvgNode[] {
  if (!node || typeof node === 'string') return out;
  if (pred(node)) out.push(node);
  for (const c of node.children ?? []) find(c as SvgNode, pred, out);
  return out;
}

function sample(): { p: Project; viewId: string } {
  let p = createProject({ name: 'R', id: 'prj', now: '2026-12-04T00:00:00.000Z' });
  const viewId = p.views[0].id;
  p = addElement(p, { id: 'a', type: 'business-actor', name: 'Clerk & <Co>' }).project;
  p = addElement(p, { id: 'b', type: 'process', name: 'Handle claim', domainContext: 'business' }).project;
  p = addRelationship(p, { id: 'r1', type: 'assignment', source: 'a', target: 'b' }).project;
  p = addNodeToView(p, viewId, { id: 'n1', conceptId: 'a', x: 0, y: 0 }).project;
  p = addNodeToView(p, viewId, { id: 'n2', conceptId: 'b', x: 300, y: 0 }).project;
  p = addConnectionToView(p, viewId, { id: 'c1', relationshipId: 'r1', sourceNodeId: 'n1', targetNodeId: 'n2' }).project;
  return { p, viewId };
}

describe('element primitives', () => {
  it('draws every inventory type from the registry, none as the unsupported diagnostic', () => {
    for (const t of ARCHIMATE_4_ELEMENTS) {
      const node = elementPrimitive({ typeId: t.id, label: t.name, w: 120, h: 55, theme, variant: 'box' });
      expect(node.attrs.className, t.id).not.toContain('am-unknown');
      expect(node.attrs['data-type']).toBe(t.id);
    }
  });
  it('keeps unknown types visible as a red dashed diagnostic', () => {
    const node = elementPrimitive({ typeId: 'gap', label: 'Old gap', w: 120, h: 55, theme, variant: 'box' });
    expect(node.attrs.className).toContain('am-unknown');
    expect(toSvgString(node)).toContain('unsupported: gap');
  });
  it('fills Common Domain instances by declared domain context', () => {
    const fillOf = (ctx?: 'business' | 'application') => find(elementPrimitive({ typeId: 'process', label: '', w: 120, h: 55, theme, variant: 'box', domainContext: ctx }), (n) => n.tag === 'path')[0]?.attrs.fill;
    expect(fillOf('business')).toBe(theme.fills.business);
    expect(fillOf('application')).toBe(theme.fills.application);
    expect(fillOf(undefined)).toBe(theme.fills.common);
  });
  it('draws And junctions filled and Or junctions hollow', () => {
    const and = find(elementPrimitive({ typeId: 'junction', label: '', w: 15, h: 15, theme, variant: 'box', junctionType: 'and' }), (n) => n.tag === 'circle')[0];
    const or = find(elementPrimitive({ typeId: 'junction', label: '', w: 15, h: 15, theme, variant: 'box', junctionType: 'or' }), (n) => n.tag === 'circle')[0];
    expect(and.attrs.fill).not.toBe(or.attrs.fill);
    expect(or.attrs.fill).toBe(theme.surface);
  });
});

describe('relationship primitives', () => {
  const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  it('uses the registry dash pattern and terminal ends for every relationship type', () => {
    for (const rec of Object.values(RELATIONSHIP_NOTATION_4)) {
      const line = find(relationshipPrimitive({ typeId: rec.typeId, points: pts, theme, markerPrefix: 'x' }), (n) => n.tag === 'path')[0];
      expect(line.attrs.strokeDasharray, rec.typeId).toBe(rec.dash);
      if (rec.typeId === 'access' || rec.typeId === 'association') continue;
      expect(line.attrs.markerEnd, rec.typeId).toBe(rec.targetEnd === 'none' ? undefined : `url(#x-${rec.targetEnd})`);
      expect(line.attrs.markerStart, rec.typeId).toBe(rec.sourceEnd === 'none' ? undefined : `url(#x-${rec.sourceEnd})`);
    }
  });
  it('places access arrowheads by mode', () => {
    const ends = (accessMode: 'access' | 'read' | 'write' | 'readwrite') => {
      const l = find(relationshipPrimitive({ typeId: 'access', points: pts, theme, markerPrefix: 'x', accessMode }), (n) => n.tag === 'path')[0];
      return [Boolean(l.attrs.markerStart), Boolean(l.attrs.markerEnd)];
    };
    expect(ends('access')).toEqual([false, false]);
    expect(ends('read')).toEqual([true, false]);
    expect(ends('write')).toEqual([false, true]);
    expect(ends('readwrite')).toEqual([true, true]);
  });
  it('defines every marker once per prefix and reverses start markers', () => {
    const defs = markerDefs('pfx', theme);
    const ids = find(defs, (n) => n.tag === 'marker').map((m) => m.attrs.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => String(id).startsWith('pfx-'))).toBe(true);
    expect(find(defs, (n) => n.tag === 'marker').every((m) => m.attrs.orient === 'auto-start-reverse')).toBe(true);
  });
});

describe('geometry and scene', () => {
  it('clips connection endpoints at the node boundary', () => {
    const box = { x: 0, y: 0, w: 100, h: 50 };
    expect(clipAtBox(box, { x: 300, y: 25 })).toEqual({ x: 100, y: 25 });
    const route = routeConnection(box, { x: 300, y: 0, w: 100, h: 50 }, []);
    expect(route[0].x).toBe(100);
    expect(route.at(-1)!.x).toBe(300);
  });
  it('wraps labels deterministically', () => {
    expect(wrapText('A fairly long element name that must wrap', 100, 3)).toEqual(wrapText('A fairly long element name that must wrap', 100, 3));
    expect(wrapText('A fairly long element name that must wrap', 100, 2).length).toBeLessThanOrEqual(2);
  });
  it('keeps a long word whole when it fits the line on its own, and hyphenates forced breaks', () => {
    const w = textWidth('Authentication');
    // Fits the full width but not the joined-word safety margin: stays whole on its own line.
    expect(wrapText('Authentication service', w + 1, 3)).toEqual(['Authentication', 'service']);
    // Wider than any line: broken with hyphens, every piece within the width.
    const lines = wrapText('Supercalifragilistic', 50, 5);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.slice(0, -1).every((l) => l.endsWith('-'))).toBe(true);
    expect(lines.every((l) => textWidth(l) <= 50)).toBe(true);
    expect(lines.join('').replace(/-/g, '')).toBe('Supercalifragilistic');
  });

  it('builds one scene that the string adapter renders with escaped labels', () => {
    const { p, viewId } = sample();
    const view = p.views.find((v) => v.id === viewId)!;
    const scene = buildScene(p, view);
    expect(scene.nodes).toHaveLength(2);
    expect(scene.connections).toHaveLength(1);
    const svg = renderViewSvg(p, view, theme);
    expect(svg).toContain('Clerk &amp; &lt;Co&gt;');
    expect(svg).not.toContain('<Co>');
    expect(svg).toMatch(/^(<\?xml[^>]*>\s*)?<svg /);
    expect(renderViewSvg(p, view, theme)).toBe(svg);
  });
});
