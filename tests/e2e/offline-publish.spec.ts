import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  addConnectionToView,
  addElement,
  addNodeToView,
  addRelationship,
  addView,
  createProject,
  type Project,
} from '@enterarch/archimate-core';
import { assembleHtml, buildBundle, publishFileName, type PublishOptions } from '@enterarch/publisher';
import { runScenario, type ImpactRunRecord } from '@enterarch/simulation';
import { TEMPLATE_PATH } from './global-setup.ts';

/**
 * Offline publish gate (PLAN.md 2.9): build a hostile fixture, assemble it into the real
 * viewer template, open it from a fresh directory over file:// with all networking
 * blocked, and check rendering, inspection, escaping and the content policy.
 */

const LS = String.fromCharCode(0x2028);
const SCRIPT_BREAKOUT = '</script><script>window.__pwned=1</script>';
const IMG_XSS = '<img src=x onerror="window.__pwned=2">';
const PROJECT_NAME = `Campus ${SCRIPT_BREAKOUT} outage <!-- ü 日本語 🚀`;
const REGISTRAR = `Registrar ${IMG_XSS}`;
const LONG_LABEL = `Student portal ${'with a very long descriptive label '.repeat(13)}end`.trim();
const DOCUMENTATION = [
  `Line one ${SCRIPT_BREAKOUT}`,
  IMG_XSS,
  '<!-- not a comment --> ]]> & &amp; "quotes" \'single\'',
  `Separator${LS}after U+2028`,
  'Ünïcødé 日本語 🚀 $& $1',
  '    indented line',
].join('\n');

const FULL: PublishOptions = { scope: 'full-model', includeDocumentation: true, includeProperties: true, includeScenarios: false, appVersion: 'e2e' };

function fixture(): Project {
  let p = createProject({ name: PROJECT_NAME, id: 'prj-e2e', now: '2026-12-04T09:00:00.000Z' });
  const main = p.views[0].id;
  p = { ...p, views: [{ ...p.views[0], name: 'Main <b>view</b>' }] };
  p = addElement(p, { id: 'el-registrar', type: 'business-actor', name: REGISTRAR, documentation: DOCUMENTATION, properties: [{ key: '<owner>', value: SCRIPT_BREAKOUT }] }).project;
  p = addElement(p, { id: 'el-enrol', type: 'process', name: 'Enrol student', domainContext: 'business' }).project;
  p = addElement(p, { id: 'el-portal', type: 'application-component', name: LONG_LABEL }).project;
  p = addElement(p, { id: 'el-record', type: 'business-object', name: 'Student record <!--' }).project;
  p = addElement(p, { id: 'el-db', type: 'node', name: 'Database & <cluster>' }).project;
  p = addRelationship(p, { id: 'rel-assign', type: 'assignment', source: 'el-registrar', target: 'el-enrol', name: SCRIPT_BREAKOUT }).project;
  p = addRelationship(p, { id: 'rel-serve', type: 'serving', source: 'el-portal', target: 'el-enrol' }).project;
  p = addRelationship(p, { id: 'rel-access', type: 'access', source: 'el-enrol', target: 'el-record', accessMode: 'write' }).project;
  p = addRelationship(p, { id: 'rel-host', type: 'serving', source: 'el-db', target: 'el-portal' }).project;

  const nodes: [string, string, number, number, number?][] = [
    ['o-registrar', 'el-registrar', 40, 40],
    ['o-enrol', 'el-enrol', 260, 40],
    ['o-record', 'el-record', 480, 40],
    ['o-portal', 'el-portal', 220, 200, 200],
  ];
  for (const [id, conceptId, x, y, w] of nodes) p = addNodeToView(p, main, { id, conceptId, x, y, w }).project;
  p = addConnectionToView(p, main, { id: 'c-assign', relationshipId: 'rel-assign', sourceNodeId: 'o-registrar', targetNodeId: 'o-enrol' }).project;
  p = addConnectionToView(p, main, { id: 'c-serve', relationshipId: 'rel-serve', sourceNodeId: 'o-portal', targetNodeId: 'o-enrol' }).project;
  p = addConnectionToView(p, main, { id: 'c-access', relationshipId: 'rel-access', sourceNodeId: 'o-enrol', targetNodeId: 'o-record' }).project;

  p = addView(p, { id: 'view-tech', name: 'Technology' }).project;
  p = addNodeToView(p, 'view-tech', { id: 't-portal', conceptId: 'el-portal', x: 40, y: 40 }).project;
  p = addNodeToView(p, 'view-tech', { id: 't-db', conceptId: 'el-db', x: 40, y: 200 }).project;
  p = addConnectionToView(p, 'view-tech', { id: 't-host', relationshipId: 'rel-host', sourceNodeId: 't-db', targetNodeId: 't-portal' }).project;
  return p;
}

async function publish(project: Project, options: PublishOptions = FULL): Promise<string> {
  const result = await buildBundle(project, options, '2026-12-04T10:00:00.000Z');
  if (!result.ok) throw new Error(`buildBundle refused the fixture:\n${result.errors.join('\n')}`);
  const html = assembleHtml(readFileSync(TEMPLATE_PATH, 'utf8'), result.bundle);
  const dir = mkdtempSync(join(tmpdir(), 'enterarch-e2e-'));
  const file = join(dir, publishFileName(project.name, new Date(2026, 11, 4)));
  writeFileSync(file, html, 'utf8');
  return file;
}

interface Watch {
  page: Page;
  context: BrowserContext;
  /** Non-file requests that were attempted (all are aborted). */
  network: string[];
  errors: string[];
  cspViolations: () => Promise<string[]>;
}

/** Fresh context with every non-file request aborted and console errors collected. */
async function openOffline(browser: import('@playwright/test').Browser, file: string): Promise<Watch> {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const network: string[] = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('file:')) return route.continue();
    network.push(url);
    return route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith('file:') && !url.startsWith('data:') && !network.includes(url)) network.push(url);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.addInitScript(() => {
    const w = window as unknown as { __cspViolations: string[] };
    w.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto(pathToFileURL(file).href);
  return {
    page,
    context,
    network,
    errors,
    cspViolations: () => page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations),
  };
}

async function expectClean(w: Watch): Promise<void> {
  expect(await w.page.evaluate(() => (window as unknown as { __pwned?: unknown }).__pwned)).toBeUndefined();
  expect(await w.cspViolations()).toEqual([]);
  expect(w.errors).toEqual([]);
  expect(w.network).toEqual([]);
}

test('published model opens offline over file:// and renders hostile text as text', async ({ browser }) => {
  const project = fixture();
  const file = await publish(project);
  const w = await openOffline(browser, file);
  const { page } = w;

  // Title and project name render as literal text.
  await expect(page.getByTestId('project-title')).toHaveText(PROJECT_NAME);
  expect(await page.title()).toBe(PROJECT_NAME);
  await expect(page.locator('.vw-meta')).toContainText('ArchiMate 4 · provisional');
  await expect(page.getByLabel('Pre-release notice')).toContainText('not a conformance claim');

  // Exactly the template's three script elements; no injected images anywhere.
  await expect(page.locator('script')).toHaveCount(3);
  await expect(page.locator('img')).toHaveCount(0);

  // The first view renders SVG element nodes and relationship paths.
  const nodes = page.locator('#vw-canvas svg g.am-node');
  await expect(nodes).toHaveCount(4);
  expect(await page.locator('#vw-canvas svg g.am-node :is(path, rect)').count()).toBeGreaterThan(4);
  await expect(page.locator('#vw-canvas svg')).toHaveAttribute('aria-label', 'Diagram: Main <b>view</b>');

  // Clicking an element shows its documentation as literal text.
  await nodes.filter({ hasText: 'Registrar' }).click();
  await expect(page.getByTestId('details-title')).toHaveText(REGISTRAR);
  await expect(page.getByTestId('details-id')).toHaveText('el-registrar');
  const doc = page.getByTestId('documentation');
  await expect(doc).toBeVisible();
  expect(await doc.textContent()).toBe(DOCUMENTATION);
  expect(await doc.evaluate((el) => el.children.length)).toBe(0);
  await expect(page.getByTestId('details').locator('table')).toContainText(SCRIPT_BREAKOUT);

  // Search by ID selects the element and switches to a view that contains it.
  await page.locator('#vw-search').fill('el-db');
  const hit = page.locator('.vw-results button[data-concept-id="el-db"]');
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(page.getByTestId('details-id')).toHaveText('el-db');
  await expect(page.getByTestId('details-title')).toHaveText('Database & <cluster>');
  await expect(page.locator('.vw-toolbar__title')).toHaveText('Technology');
  await expect(page.locator('#vw-canvas g.am-node[aria-pressed="true"]')).toHaveCount(1);

  // Search by name with Enter; long labels stay intact in the inspector.
  await page.locator('#vw-search').fill('very long descriptive');
  await page.locator('#vw-search').press('Enter');
  await expect(page.getByTestId('details-title')).toHaveText(LONG_LABEL);

  // Relationship inspector via the incoming list; its hostile name is text.
  await page.locator('#vw-search').fill('rel-assign');
  await page.locator('.vw-results button[data-concept-id="rel-assign"]').click();
  await expect(page.getByTestId('details-title')).toHaveText(SCRIPT_BREAKOUT);
  await expect(page.locator('.vw-toolbar__title')).toHaveText('Main <b>view</b>');

  // Keyboard canvas controls: zoom in, then fit.
  const zoom = page.locator('.vw-zoom');
  const before = await zoom.textContent();
  await page.locator('#vw-canvas').focus();
  await page.keyboard.press('+');
  await expect(zoom).not.toHaveText(before ?? '');
  await page.keyboard.press('0');
  await expect(zoom).toHaveText(before ?? '');

  // Domain × aspect table lists a cell's elements.
  await page.getByRole('tab', { name: 'Domain × aspect' }).click();
  await expect(page.getByRole('table')).toContainText('Business');
  await page.getByRole('button', { name: /^Business, Active structure: 1 element/ }).click();
  await expect(page.locator('.vw-cell-list')).toContainText(REGISTRAR);

  // Theme switch and notices dialog.
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Notices' }).click();
  const dialog = page.getByRole('dialog', { name: 'Notices' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('react-dom');
  await expect(dialog).toContainText('MIT');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await expectClean(w);
  await w.context.close();
});

test('scoped publication without documentation lists its redactions', async ({ browser }) => {
  const file = await publish(fixture(), { ...FULL, scope: 'selected-content', viewIds: ['view-tech'], includeDocumentation: false });
  const w = await openOffline(browser, file);
  const { page } = w;
  await expect(page.locator('#vw-canvas svg g.am-node')).toHaveCount(2);
  const details = page.getByTestId('details');
  await expect(details).toContainText('Selected content');
  await expect(details).toContainText('Documentation excluded');
  await page.locator('#vw-search').fill('el-registrar');
  await expect(page.locator('#vw-search-status')).toHaveText('No matches.');
  await expectClean(w);
  await w.context.close();
});

test('opt-in run records replay offline on the views, with provenance as text', async ({ browser }) => {
  const project = fixture();
  const impact = (await runScenario(
    project,
    { mode: 'impact-propagation', params: { seeds: [{ elementId: 'el-db', time: 0 }], policyId: 'enterarch-impact-v1', delays: {}, resilient: [], maxTime: 1000, maxEvents: 10_000, seed: 7, timeUnit: 'h' } },
    `Database outage ${IMG_XSS}`,
  )) as ImpactRunRecord;
  const total = impact.affected.length;
  expect(total).toBeGreaterThan(1);
  const junk = { id: 'run-junk', projectId: project.id, mode: 'teleport', trace: 'nope' };
  const file = await publish(project, { ...FULL, includeScenarios: true, runs: [impact, junk] });
  const w = await openOffline(browser, file);
  const { page } = w;

  await expect(page.getByTestId('details')).toContainText('replay them in the Runs tab');
  await page.getByRole('tab', { name: 'Runs' }).click();
  await expect(page.locator('#vw-run option')).toHaveCount(1);
  await expect(page.locator('#vw-run option')).toHaveText(new RegExp(`^Database outage <img .*> · Impact propagation · `));
  await expect(page.getByText('1 other record could not be read and is not shown.')).toBeVisible();

  // The replay opens at the end state on a view that shows the seed.
  await expect(page.locator('.vw-toolbar__title')).toHaveText('Technology');
  const status = page.getByTestId('replay-status');
  await expect(status).toContainText(`${total} of ${total} disrupted`);
  expect(await page.locator('#vw-canvas svg .am-overlay').count()).toBeGreaterThanOrEqual(3);

  // Back to t = 0: only the seed is marked.
  await page.getByLabel('Replay time').focus();
  await page.keyboard.press('Home');
  await expect(status).toContainText(`t = 0 h · 1 of ${total} disrupted`);
  await expect(page.locator('#vw-canvas svg .am-overlay')).toHaveCount(1);
  await page.getByRole('button', { name: 'Next event time' }).click();
  await expect(status).toContainText('t = 1 h');

  // Provenance is text; the hostile scenario name injects nothing.
  await page.getByText('Run details and results').click();
  const provenance = page.getByTestId('run-provenance');
  await expect(provenance).toContainText(`Database outage ${IMG_XSS}`);
  await expect(provenance).toContainText('(the published revision)');
  await expect(page.locator('img')).toHaveCount(0);

  // Searching while replaying keeps the replay and moves to a view with the hit.
  await page.locator('#vw-search').fill('el-registrar');
  await page.locator('.vw-results button[data-concept-id="el-registrar"]').click();
  await expect(page.getByRole('tab', { name: 'Runs' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.vw-toolbar__title')).toHaveText('Main <b>view</b>');
  await expect(page.getByTestId('details-id')).toHaveText('el-registrar');

  await expectClean(w);
  await w.context.close();
});

test('a publication without run records has no Runs tab', async ({ browser }) => {
  const w = await openOffline(browser, await publish(fixture()));
  await expect(w.page.getByRole('tab', { name: 'Diagram' })).toBeVisible();
  await expect(w.page.getByRole('tab', { name: 'Runs' })).toHaveCount(0);
  await expectClean(w);
  await w.context.close();
});

test('the unpublished template explains itself instead of failing silently', async ({ browser }) => {
  const dir = mkdtempSync(join(tmpdir(), 'enterarch-e2e-'));
  const file = join(dir, 'viewer-template.html');
  copyFileSync(TEMPLATE_PATH, file);
  const w = await openOffline(browser, file);
  await expect(w.page.getByRole('alert')).toContainText('no model has been published');
  await expectClean(w);
  await w.context.close();
});
