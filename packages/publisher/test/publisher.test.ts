import { describe, expect, it } from 'vitest';
import { addRelationship, snapshotHash } from '@enterarch/archimate-core';
import { validateProject } from '@enterarch/archimate-rules';
import {
  BUNDLE_PLACEHOLDER,
  BUNDLE_SCHEMA_VERSION,
  TITLE_PLACEHOLDER,
  assembleHtml,
  buildBundle,
  escapeJsonForHtml,
  matchPreset,
  PUBLISH_PRESETS,
  previewManifest,
  publishFileName,
  type PublishBundle,
  type PublishOptions,
} from '../src/index.ts';
import { NASTY, TEMPLATE, extractBlock, fixtureProject } from './fixture.ts';

const FULL: PublishOptions = { scope: 'full-model', includeDocumentation: true, includeProperties: true, includeScenarios: false, appVersion: '0.1.0-test' };
const NOW = '2026-12-04T10:00:00.000Z';

async function bundleOf(project = fixtureProject(), options: PublishOptions = FULL): Promise<PublishBundle> {
  const result = await buildBundle(project, options, NOW);
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.bundle;
}

describe('escapeJsonForHtml', () => {
  it('removes every character that could close or alter a script block and round-trips', () => {
    const value = { a: NASTY.script, b: NASTY.comment, c: NASTY.cdata, d: NASTY.separators, e: NASTY.ampersand, f: '</SCRIPT >', g: '<!--<script>' };
    const json = JSON.stringify(value);
    const escaped = escapeJsonForHtml(json);
    expect(escaped).not.toMatch(/[<>&\u2028\u2029]/);
    expect(escaped).toContain('\\u003c/script\\u003e');
    expect(JSON.parse(escaped)).toEqual(value);
  });

  it('leaves JSON without special characters unchanged', () => {
    const json = JSON.stringify({ name: 'Plain ünïcødé 日本語 🚀', n: 1 });
    expect(escapeJsonForHtml(json)).toBe(json);
  });
});

describe('assembleHtml', () => {
  it('round-trips labels and documentation containing script delimiters exactly', async () => {
    const hostile = Object.values(NASTY).join(' | ');
    const project = fixtureProject({ name: `Outage ${NASTY.script} ${NASTY.dollar}`, label: `Registrar ${NASTY.script}`, documentation: hostile });
    const bundle = await bundleOf(project);
    const html = assembleHtml(TEMPLATE, bundle);
    const block = extractBlock(html);
    expect(block).not.toMatch(/[<>\u2028\u2029]/);
    const parsed = JSON.parse(block) as PublishBundle;
    expect(parsed).toEqual(JSON.parse(JSON.stringify(bundle)));
    expect(parsed.project.elements['el-actor'].documentation).toBe(hostile);
    expect(parsed.project.elements['el-actor'].name).toBe(`Registrar ${NASTY.script}`);
    // Exactly the template's own script elements remain: JSON block + module script.
    expect(html.match(/<script\b/gi)).toHaveLength(2);
    expect(html.match(/<\/script>/gi)).toHaveLength(2);
    expect(html).not.toContain('<!--');
  });

  it('HTML-escapes the title and never re-interprets replacement patterns', async () => {
    const name = `A </title><script>alert(1)</script> & ${NASTY.dollar} ${TITLE_PLACEHOLDER} ${BUNDLE_PLACEHOLDER}`;
    const bundle = await bundleOf(fixtureProject({ name }));
    const html = assembleHtml(TEMPLATE, bundle);
    const title = html.slice(html.indexOf('<title>') + 7, html.indexOf('</title>'));
    expect(title).toBe(
      `A &lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt; &amp; $&amp; $&#39; $\` $1 ${TITLE_PLACEHOLDER} ${BUNDLE_PLACEHOLDER}`,
    );
    expect((JSON.parse(extractBlock(html)) as PublishBundle).snapshot.projectName).toBe(name);
  });

  it('throws when a placeholder is missing or duplicated', async () => {
    const bundle = await bundleOf();
    expect(() => assembleHtml(TEMPLATE.replace(BUNDLE_PLACEHOLDER, ''), bundle)).toThrow(/exactly once \(found 0\)/);
    expect(() => assembleHtml(TEMPLATE.replace(TITLE_PLACEHOLDER, 'x'), bundle)).toThrow(/exactly once \(found 0\)/);
    expect(() => assembleHtml(`${TEMPLATE}<!-- ${BUNDLE_PLACEHOLDER} -->`, bundle)).toThrow(/exactly once \(found 2\)/);
    expect(() => assembleHtml(TEMPLATE.replace('</body>', `<p>${TITLE_PLACEHOLDER}</p></body>`), bundle)).toThrow(/exactly once \(found 2\)/);
  });

  it('throws when placeholders are outside their elements or the CSP placeholder survives', async () => {
    const bundle = await bundleOf();
    const misplaced = TEMPLATE.replace(`<script type="application/json" id="enterarch-bundle">${BUNDLE_PLACEHOLDER}</script>`, `<div>${BUNDLE_PLACEHOLDER}</div>`);
    expect(() => assembleHtml(misplaced, bundle)).toThrow(/directly inside <script/);
    const csp = TEMPLATE.replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="__ENTERARCH_CSP__">');
    expect(() => assembleHtml(csp, bundle)).toThrow(/CSP placeholder/);
  });
});

describe('buildBundle', () => {
  it('builds a full-model bundle with provenance and a plain pre-release notice', async () => {
    const project = fixtureProject();
    const bundle = await bundleOf(project);
    expect(bundle.bundleSchemaVersion).toBe(BUNDLE_SCHEMA_VERSION);
    expect(bundle.publishedAt).toBe(NOW);
    expect(bundle.generator).toMatchObject({ app: 'EnterArch', version: '0.1.0-test' });
    expect(bundle.generator.rulesRevision).toMatch(/provisional/);
    expect(bundle.generator.notationRevision).toMatch(/unresolved/);
    expect(bundle.snapshot).toEqual({
      projectId: 'prj-fixture',
      projectName: 'Campus service outage',
      revision: 0,
      hash: await snapshotHash(project),
      edition: 'archimate-4',
      editionName: 'ArchiMate 4',
    });
    expect(bundle.prerelease.notice).toMatch(/not a conformance claim/);
    expect(bundle.prerelease.notice).toMatch(/C260/);
    expect(bundle.prerelease.incompleteScope.length).toBeGreaterThan(3);
    expect(bundle.prerelease.incompleteScope.join(' ')).toMatch(/Composition/);
  });

  it('full model includes everything except scenarios unless opted in', async () => {
    const project = fixtureProject();
    const bundle = await bundleOf(project);
    expect(Object.keys(bundle.project.elements).sort()).toEqual(Object.keys(project.elements).sort());
    expect(Object.keys(bundle.project.relationships).sort()).toEqual(Object.keys(project.relationships).sort());
    expect(bundle.project.views).toEqual(project.views);
    expect(bundle.project.elements['el-actor'].documentation).toBe('Handles enrolment.');
    expect(bundle.project.scenarios).toEqual([]);
    expect(bundle.runs).toEqual([]);
    expect(bundle.includes).toEqual({ views: 2, elements: 5, relationships: 3, scenarios: 0, runs: 0 });
    expect(bundle.redactions).toEqual(['Scenario overlays excluded: 1 scenario not included.']);

    const withRuns = await buildBundle(project, { ...FULL, runs: [{ id: 'run-1' }] }, NOW);
    expect(withRuns.ok && withRuns.bundle.redactions).toContain('Run records excluded: 1 run not included.');
    expect(withRuns.ok && withRuns.bundle.runs).toEqual([]);

    const opted = await bundleOf(project, { ...FULL, includeScenarios: true, runs: [{ id: 'run-1', projectId: 'prj-fixture', metrics: [] }] });
    expect(opted.project.scenarios).toEqual(project.scenarios);
    expect(opted.runs).toEqual([{ id: 'run-1', projectId: 'prj-fixture', metrics: [] }]);
    expect(opted.includes).toMatchObject({ scenarios: 1, runs: 1 });
    expect(opted.redactions).toEqual([]);
  });

  it('refuses a project with validation errors', async () => {
    let project = fixtureProject();
    project = addRelationship(project, { id: 'rel-bad', type: 'assignment', source: 'el-object', target: 'el-actor' }).project;
    expect(validateProject(project).some((d) => d.severity === 'error')).toBe(true);
    const result = await buildBundle(project, FULL, NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join('\n')).toMatch(/E-REL-001 Relationship not permitted/);
  });

  it('refuses input that fails the project schema', async () => {
    const broken = { ...fixtureProject(), name: '' };
    const result = await buildBundle(broken, FULL, NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/^Schema: name/);
  });

  it('selected content keeps only the concepts its views show and stays valid', async () => {
    const project = fixtureProject();
    const bundle = await bundleOf(project, { ...FULL, scope: 'selected-content', viewIds: ['view-apps'], includeScenarios: true });
    expect(bundle.scope).toBe('selected-content');
    expect(bundle.project.views.map((v) => v.id)).toEqual(['view-apps']);
    expect(Object.keys(bundle.project.elements).sort()).toEqual(['el-app', 'el-process']);
    expect(Object.keys(bundle.project.relationships)).toEqual(['rel-serve']);
    expect(bundle.project.workspace.lastViewId).toBe('view-apps');
    expect(validateProject(bundle.project).filter((d) => d.severity === 'error')).toEqual([]);
    expect(bundle.includes).toEqual({ views: 1, elements: 2, relationships: 1, scenarios: 1, runs: 0 });
    // Scenario parameters for excluded concepts are not leaked.
    expect(Object.keys(bundle.project.scenarios[0].parameters)).toEqual(['el-app']);
    expect(bundle.redactions[0]).toBe('Selected content: 1 view of 2. 3 elements, 2 relationships and 1 view outside the selection are not included.');
    expect(bundle.redactions).toContain('Scenario parameters for 1 out-of-scope concept removed.');
    // Snapshot provenance still names the source revision.
    expect(bundle.snapshot.hash).toBe(await snapshotHash(project));
  });

  it('run records: only this project’s, and in selected content only those that mention nothing outside it', async () => {
    const project = fixtureProject();
    const inside = { id: 'run-in', projectId: 'prj-fixture', trace: [{ elementId: 'el-app', relationshipId: 'rel-serve' }], affected: [{ elementId: 'el-process', elementName: 'Enrol student' }] };
    const outside = { id: 'run-out', projectId: 'prj-fixture', trace: [{ elementId: 'el-app' }], affected: [{ elementId: 'el-actor', elementName: 'Registrar' }] };
    const keyed = { id: 'run-keyed', projectId: 'prj-fixture', params: { durations: { 'el-object': { kind: 'fixed', value: 1 } } } };
    const foreign = { id: 'run-foreign', projectId: 'prj-other', trace: [] };

    const full = await bundleOf(project, { ...FULL, includeScenarios: true, runs: [inside, outside, keyed, foreign] });
    expect(full.runs.map((r) => (r as { id: string }).id)).toEqual(['run-in', 'run-out', 'run-keyed']);
    expect(full.redactions).toEqual(['Run records excluded: 1 record not from this project.']);

    const selected = await bundleOf(project, { ...FULL, scope: 'selected-content', viewIds: ['view-apps'], includeScenarios: true, runs: [inside, outside, keyed, foreign] });
    expect(selected.runs).toEqual([inside]);
    expect(selected.includes.runs).toBe(1);
    expect(selected.redactions).toContain('Run records excluded: 1 record not from this project.');
    expect(selected.redactions).toContain('Run records excluded: 2 runs refer to elements or relationships outside the selected content.');
    expect(JSON.stringify(selected)).not.toContain('Registrar');
  });

  it('selected content drops relationships whose endpoints are excluded', async () => {
    let project = fixtureProject();
    // A relationship shown in no selected view between an in-scope and an out-of-scope element.
    project = addRelationship(project, { id: 'rel-extra', type: 'serving', source: 'el-app', target: 'el-actor' }).project;
    // A view that shows the access connection but not its target cannot exist (E-VIEW-002), so
    // scope a view and check that relationship-on-relationship chains collapse with it.
    project = addRelationship(project, { id: 'rel-on-rel', type: 'association', source: 'el-app', target: 'rel-access' }).project;
    const bundle = await bundleOf(project, { ...FULL, scope: 'selected-content', viewIds: ['view-apps'] });
    expect(Object.keys(bundle.project.relationships)).toEqual(['rel-serve']);
    for (const r of Object.values(bundle.project.relationships)) {
      expect(bundle.project.elements[r.source] ?? bundle.project.relationships[r.source]).toBeDefined();
      expect(bundle.project.elements[r.target] ?? bundle.project.relationships[r.target]).toBeDefined();
    }
  });

  it('rejects selected content without valid views', async () => {
    const project = fixtureProject();
    const none = await buildBundle(project, { ...FULL, scope: 'selected-content', viewIds: [] }, NOW);
    expect(none).toEqual({ ok: false, errors: ['Selected content needs at least one view.'] });
    const unknown = await buildBundle(project, { ...FULL, scope: 'selected-content', viewIds: ['view-nope'] }, NOW);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.errors).toContain('Unknown view id(s): view-nope.');
  });

  it('empties documentation and properties when excluded and lists the redactions', async () => {
    const bundle = await bundleOf(fixtureProject(), { ...FULL, includeDocumentation: false, includeProperties: false });
    const els = Object.values(bundle.project.elements);
    const rels = Object.values(bundle.project.relationships);
    expect([...els, ...rels].every((c) => c.documentation === '')).toBe(true);
    expect(bundle.project.views.every((v) => v.documentation === '')).toBe(true);
    expect(bundle.project.description).toBe('');
    expect([...els, ...rels].every((c) => c.properties.length === 0)).toBe(true);
    expect(bundle.redactions).toEqual([
      'Documentation excluded: removed from 2 elements, 1 relationship, 1 view and the project description.',
      'Properties excluded: removed from 2 elements and 1 relationship.',
      'Scenario overlays excluded: 1 scenario not included.',
    ]);
  });

  it('does not mutate the source project', async () => {
    const project = fixtureProject();
    const before = structuredClone(project);
    await buildBundle(project, { ...FULL, scope: 'selected-content', viewIds: ['view-apps'], includeDocumentation: false, includeProperties: false }, NOW);
    expect(project).toEqual(before);
  });
});

describe('previewManifest', () => {
  it('matches what buildBundle packages and estimates the file size', async () => {
    const project = fixtureProject();
    const options: PublishOptions = { ...FULL, scope: 'selected-content', viewIds: ['view-apps'], includeDocumentation: false };
    const manifest = previewManifest(project, options);
    const bundle = await bundleOf(project, options);
    expect(manifest.views).toEqual([{ id: 'view-apps', name: 'Applications' }]);
    expect(manifest).toMatchObject({ elements: 2, relationships: 1, scenarios: 0, runs: 0 });
    expect(manifest.redactions).toEqual(bundle.redactions);
    const actual = new TextEncoder().encode(assembleHtml(TEMPLATE, bundle)).length;
    const estimate = manifest.estimatedBytes(new TextEncoder().encode(TEMPLATE).length);
    expect(Math.abs(estimate - actual) / actual).toBeLessThan(0.01);
  });
});

describe('publishFileName', () => {
  const date = new Date(2026, 11, 4, 12, 0, 0);
  it('slugifies to ASCII with the local date', () => {
    expect(publishFileName('Campus Service Outage', date)).toBe('campus-service-outage-2026-12-04.html');
    expect(publishFileName('  Ünïversité — Admissions / 2027!  ', date)).toBe('universite-admissions-2027-2026-12-04.html');
  });
  it('falls back when nothing ASCII remains', () => {
    expect(publishFileName('日本語', date)).toBe('enterarch-model-2026-12-04.html');
    expect(publishFileName('</script>', date)).toBe('script-2026-12-04.html');
  });
  it('limits the slug length and rejects invalid dates', () => {
    const name = publishFileName('a'.repeat(200), date);
    expect(name.length).toBeLessThanOrEqual(60 + '-2026-12-04.html'.length);
    expect(() => publishFileName('x', new Date('nope'))).toThrow(RangeError);
  });
});

describe('sharing presets', () => {
  it('are distinct, each matches itself, and custom settings match none', () => {
    expect(new Set(PUBLISH_PRESETS.map((p) => p.id)).size).toBe(PUBLISH_PRESETS.length);
    for (const p of PUBLISH_PRESETS) expect(matchPreset(p.settings)).toBe(p);
    expect(matchPreset({ scope: 'selected-content', includeDocumentation: false, includeProperties: true, includeScenarios: true })).toBeUndefined();
  });

  it('each preset leaves out what its description says', async () => {
    const project = fixtureProject();
    const runs = [{ id: 'run-1', projectId: 'prj-fixture', trace: [] }];
    const of = async (id: string) => {
      const p = PUBLISH_PRESETS.find((x) => x.id === id)!;
      return bundleOf(project, { ...FULL, ...p.settings, viewIds: ['view-apps'], runs });
    };
    const full = await of('full-model');
    expect(full.includes).toEqual({ views: 2, elements: 5, relationships: 3, scenarios: 0, runs: 0 });
    expect(full.project.elements['el-actor'].properties).not.toEqual([]);

    const stakeholder = await of('stakeholder-views');
    expect(stakeholder.includes).toMatchObject({ views: 1, scenarios: 0, runs: 0 });
    expect(stakeholder.project.elements['el-process'].documentation).not.toBe('');
    expect(Object.values(stakeholder.project.elements).every((e) => e.properties.length === 0)).toBe(true);

    const names = await of('names-only');
    expect(names.includes).toMatchObject({ views: 2, elements: 5, runs: 0 });
    expect(JSON.stringify(names.project)).not.toContain('Handles enrolment.');
    expect(Object.values(names.project.elements).every((e) => e.properties.length === 0 && e.documentation === '')).toBe(true);

    const handover = await of('analysis-handover');
    expect(handover.includes).toEqual({ views: 2, elements: 5, relationships: 3, scenarios: 1, runs: 1 });
  });
});
