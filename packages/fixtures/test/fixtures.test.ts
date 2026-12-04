import { describe, expect, it } from 'vitest';
import { JUNCTION_TYPE, parseProject, type Project } from '@enterarch/archimate-core';
import { checkRelationship, validateProject } from '@enterarch/archimate-rules';
import { IMPACT_POLICY, reach } from '@enterarch/analysis';
import { DEFAULT_FIXTURE_SEED, FIXTURE_PROFILES, fixtureStats, generateFixture, largestView, type FixtureProfileId } from '../src/index.ts';

/** Profiles checked here; XL is measured by the perf harness only. */
const CHECKED: FixtureProfileId[] = ['S', 'M', 'L'];

describe.each(CHECKED)('fixture profile %s', (id) => {
  const project = generateFixture(id);

  it('parses with parseProject and is already canonical', () => {
    const parsed = parseProject(JSON.parse(JSON.stringify(project)));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.project).toEqual(project);
  });

  it('has zero Error diagnostics', () => {
    const errors = validateProject(project).filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('has the exact element and relationship counts of the profile', () => {
    const stats = fixtureStats(project);
    expect(stats.elements).toBe(FIXTURE_PROFILES[id].elements);
    expect(stats.relationships).toBe(FIXTURE_PROFILES[id].relationships);
    expect(stats.views).toBe(FIXTURE_PROFILES[id].views);
  });

  it('only uses relationship triples that the rules package permits without an unresolved rule', () => {
    for (const r of Object.values(project.relationships)) {
      const st = project.elements[r.source].type;
      const tt = project.elements[r.target].type;
      const check = checkRelationship(project.edition, st, r.type, tt);
      expect(check.allowed, `${r.id}: ${st} ${r.type} ${tt}`).toBe(true);
      if (st !== JUNCTION_TYPE && tt !== JUNCTION_TYPE) expect(check.status).not.toBe('unresolved');
    }
  });

  it('is deterministic for a seed', () => {
    expect(JSON.stringify(generateFixture(id, { seed: DEFAULT_FIXTURE_SEED }))).toBe(JSON.stringify(project));
  });

  it('includes the PLAN.md 4.2 fixture features', () => {
    const elements = Object.values(project.elements);
    const stats = fixtureStats(project);
    // Junctions with legal ends on both sides (no E-JCT diagnostics, checked above).
    expect(stats.junctions).toBeGreaterThan(0);
    // Cross-view reuse, and an element repeated inside one view.
    expect(stats.reusedAcrossViews).toBeGreaterThan(0);
    expect(project.views.some((v) => new Set(v.nodes.map((n) => n.conceptId)).size < v.nodes.length)).toBe(true);
    // Unicode (non-Latin scripts, right-to-left, emoji sequences) and long labels.
    const names = elements.map((e) => e.name);
    expect(names.some((n) => /[぀-ヿ一-鿿]/.test(n))).toBe(true);
    expect(names.some((n) => /[֐-ۿ]/.test(n))).toBe(true);
    expect(names.some((n) => /\p{Extended_Pictographic}/u.test(n))).toBe(true);
    expect(Math.max(...names.map((n) => n.length))).toBeGreaterThanOrEqual(300);
    // Documentation and properties with units.
    expect(elements.some((e) => e.documentation.length > 1000)).toBe(true);
    expect(elements.some((e) => e.properties.some((p) => p.unit === 'EUR'))).toBe(true);
    // Nested nodes: a node box inside another node box of the same view.
    expect(project.views.some((v) => v.nodes.some((outer) => v.nodes.some((inner) => inner !== outer && inside(inner, outer))))).toBe(true);
    // Cycles under the impact policy.
    const proc = elements.find((e) => e.type === 'process' && e.domainContext === 'business')!;
    expect(reach(project, { seeds: [proc.id], policy: IMPACT_POLICY, maxDepth: 4 }).cycles.length).toBeGreaterThan(0);
    // A runnable impact scenario and a generated view definition.
    expect(project.scenarios[0]?.type).toBe('impact-propagation');
  });
});

describe('fixture generator', () => {
  it('gives a different project for a different seed', () => {
    const a = generateFixture('S', { seed: 1 });
    const b = generateFixture('S', { seed: 2 });
    expect(JSON.stringify(a.relationships)).not.toBe(JSON.stringify(b.relationships));
    expect(validateProject(b).filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('gives profile L a landscape view of at least 300 nodes that Studio opens first', () => {
    const project = generateFixture('L');
    const view = largestView(project);
    expect(view.nodes.length).toBeGreaterThanOrEqual(FIXTURE_PROFILES.L.largeViewNodes!);
    expect(project.workspace.lastViewId).toBe(view.id);
  });
});

function inside(a: Project['views'][number]['nodes'][number], b: Project['views'][number]['nodes'][number]): boolean {
  return a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
}
