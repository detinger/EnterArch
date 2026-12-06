import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

/**
 * The validated rendering-to-publishing slice (PLAN.md Phase 3, 6.3): open the guided
 * example in Studio, see it rendered in the Modeler, run the impact scenario in the
 * worker, inspect the run record, publish offline HTML and open that file with all
 * networking blocked.
 */
const STUDIO = 'http://localhost:5181/';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

test('example → modeler → simulation → results → offline HTML', async ({ page, browser }) => {
  const errors = watchErrors(page);
  await page.goto(`${STUDIO}#/examples`);
  const card = page.getByRole('article', { name: 'Campus service outage' });
  await card.getByRole('button', { name: 'View completed' }).click();

  // Modeler renders the example's view through the shared notation registry.
  await expect(page).toHaveURL(/#\/modeler$/);
  const nodes = page.locator('.react-flow__node');
  await expect(nodes.first()).toBeVisible();
  await expect(nodes).toHaveCount(20);
  await expect(page.locator('.react-flow__edge')).toHaveCount(21);
  await expect(page.getByText('ArchiMate 4 · provisional').first()).toBeVisible();

  // Selecting an element shows its properties in the inspector.
  await page.locator('.am-rf-node[aria-label^="Submit coursework,"]').click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Submit coursework');

  // Simulation runs in a worker on the saved scenario overlay.
  await page.goto(`${STUDIO}#/analyze?tab=simulation`);
  await expect(page.getByLabel('Scenario', { exact: true })).toHaveValue('scn-campus-outage');
  await page.getByRole('button', { name: 'Run simulation' }).click();

  // The run record carries provenance and the expected affected elements, shown inline.
  await expect(page.getByRole('heading', { name: 'Run provenance' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Run provenance' })).toContainText('enterarch-impact-engine/');
  // The run's result views are tab panels inside the Analyze page's Simulation panel.
  const affected = page.getByRole('tabpanel', { name: 'Simulation' }).getByRole('tabpanel');
  for (const name of ['Campus data centre', 'Submit coursework']) await expect(affected).toContainText(name);
  await page.getByRole('tab', { name: 'Replay on view' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Replay on view' }).locator('svg g.am-node').first()).toBeVisible();

  // Publish downloads one self-contained HTML file.
  await page.goto(`${STUDIO}#/publish`);
  await expect(page.getByText('No validation errors.')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Publish HTML' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^campus-service-outage-\d{4}-\d{2}-\d{2}\.html$/);
  const file = join(mkdtempSync(join(tmpdir(), 'hexarch-slice-')), download.suggestedFilename());
  await download.saveAs(file);
  await expect(page.getByRole('status').filter({ hasText: 'Downloaded' })).toBeVisible();
  expect(errors).toEqual([]);

  // The published file opens from disk with no network and shows the same model.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const network: string[] = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('file:')) return route.continue();
    network.push(url);
    return route.abort('blockedbyclient');
  });
  const offline = await context.newPage();
  const offlineErrors = watchErrors(offline);
  await offline.goto(pathToFileURL(file).href);
  await expect(offline.getByTestId('project-title')).toHaveText('Campus service outage');
  await expect(offline.locator('#vw-canvas svg g.am-node')).toHaveCount(20);
  expect(offlineErrors).toEqual([]);
  expect(network).toEqual([]);
  await context.close();
});

test('every workspace page renders without errors', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: 'Campus service outage' }).getByRole('button', { name: 'View completed' }).click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  for (const route of ['/', '/projects', '/views', '/analyze?tab=analysis', '/analyze?tab=simulation', '/publish', '/learn', '/examples', '/challenges', '/reference']) {
    await page.goto(`${STUDIO}#${route}`);
    await expect(page.locator('h1').first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('challenge feedback checks legality, then intent', async ({ page }) => {
  await page.goto(`${STUDIO}#/challenges`);
  const task = page.getByRole('group', { name: 'Task 1' });
  await task.getByLabel('Serving').check();
  await expect(task.getByRole('status')).toBeVisible();
  await task.getByRole('button', { name: 'Try again' }).click();
  await task.getByLabel('Assignment').check();
  await expect(task.getByRole('status')).toContainText('Correct');
});

test('editing: drop from palette, connect by keyboard, undo/redo, reload keeps the work', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${STUDIO}#/projects`);
  await page.getByLabel('Name', { exact: true }).fill('E2E editing');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/#\/modeler$/);

  const palette = page.getByRole('complementary', { name: 'Construct palette' });
  const pane = page.locator('.react-flow__pane');
  const search = palette.getByLabel('Search constructs');
  await search.fill('business actor');
  await palette.getByRole('button', { name: 'Business Actor' }).dragTo(pane, { targetPosition: { x: 80, y: 120 } });
  // The first element on an empty canvas brings the view to it (fitView), centring it in the
  // pane; drop the second one well below the centre so the two never overlap, whatever the
  // pane's size.
  const paneBox = (await pane.boundingBox())!;
  await search.fill('process');
  await palette.getByRole('button', { name: 'Process', exact: true }).dragTo(pane, { targetPosition: { x: paneBox.width / 2, y: Math.min(paneBox.height - 40, paneBox.height / 2 + 140) } });
  await expect(page.locator('.react-flow__node')).toHaveCount(2);

  // Keyboard connection flow: the dialog lists only targets and relationships the rules permit.
  await page.locator('.am-rf-node[aria-label="Business Actor, Business Actor"]').click();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: /Connect from/ });
  await dialog.getByLabel('Target element in this view').selectOption({ label: 'Process (Process)' });
  await dialog.getByLabel('Relationship').selectOption('assignment');
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);

  // One undo reverses the combined model + view change; redo restores it.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.react-flow__edge')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);

  // Autosave, then reload: the project reopens with its content.
  await expect(page.locator('.save-status')).toContainText(/Saved/i, { timeout: 5000 });
  await page.reload();
  await expect(page.locator('.react-flow__node')).toHaveCount(2);
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('modeler side panes collapse, give the canvas the space, and stay collapsed after reload', async ({ page }) => {
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: 'Campus service outage' }).getByRole('button', { name: 'View completed' }).click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const canvas = page.locator('.modeler__canvas');
  const before = (await canvas.boundingBox())!.width;

  await page.getByRole('button', { name: 'Hide inspector' }).click();
  await expect(inspector).toHaveCount(0);
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(before + 300);

  await page.getByRole('button', { name: 'Hide palette' }).click();
  await expect(page.getByRole('complementary', { name: 'Construct palette' })).toHaveCount(0);

  await page.reload();
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  await expect(inspector).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show inspector' })).toHaveAttribute('aria-expanded', 'false');

  // Asking for an inspector tab (validation counter) reopens it.
  await page.getByRole('button', { name: /errors, .* warnings/ }).click();
  await expect(inspector).toBeVisible();
  await expect(inspector.getByRole('tab', { name: 'Validation' })).toHaveAttribute('aria-selected', 'true');

  // Keyboard: I toggles the inspector from the canvas.
  await page.locator('.am-rf-node').first().click();
  await page.keyboard.press('i');
  await expect(inspector).toHaveCount(0);
});

test('canvas has no minimap or attribution; the inspector resizes by drag and keyboard and keeps its width', async ({ page }) => {
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: 'Campus service outage' }).getByRole('button', { name: 'View completed' }).click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  await expect(page.locator('.react-flow__minimap')).toHaveCount(0);
  await expect(page.locator('.react-flow__attribution')).toHaveCount(0);

  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const handle = page.getByRole('separator', { name: 'Resize inspector' });
  const width = async () => Math.round((await inspector.boundingBox())!.width);
  const w0 = await width();

  // Dragging the handle 150px to the left widens the inspector by about that much.
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 150, box.y + 200, { steps: 8 });
  await page.mouse.up();
  await expect.poll(width).toBeGreaterThan(w0 + 140);
  const wide = await width();

  // The width survives a reload.
  await page.reload();
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  await expect.poll(width).toBe(wide);

  // Keyboard: ArrowRight narrows in 16px steps; Enter restores the default.
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(width).toBe(wide - 32);
  await page.keyboard.press('Enter');
  await expect.poll(width).toBe(w0);
});
