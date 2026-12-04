import { expect, test, type Page } from '@playwright/test';
import { applyViewFilter } from '@enterarch/archimate-views';
import { fixtureStats, generateFixture, largestView } from '@enterarch/fixtures';

/**
 * Studio responsiveness with a large model (PLAN.md Phase 7): import fixture profile L
 * (2000 elements, 4000 relationships, 30 views) as a native project file, open the
 * Modeler on its ≈300-node landscape view and use the canvas, palette and filter.
 * Budgets are generous (roughly ten times the times measured on a laptop); the measured
 * times are attached to the test as annotations.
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

/** Runs `fn`, records its duration and fails if it exceeds `budgetMs`. */
async function within(label: string, budgetMs: number, fn: () => Promise<void>): Promise<void> {
  const t0 = Date.now();
  await fn();
  const ms = Date.now() - t0;
  test.info().annotations.push({ type: 'timing', description: `${label}: ${ms} ms (budget ${budgetMs} ms)` });
  expect(ms, `${label} took ${ms} ms`).toBeLessThan(budgetMs);
}

/** Centre of a node that is fully inside the visible canvas, with its React Flow id. */
async function visibleNode(page: Page): Promise<{ id: string; x: number; y: number }> {
  const hit = await page.evaluate(() => {
    const pane = document.querySelector('.react-flow__pane')!.getBoundingClientRect();
    for (const el of document.querySelectorAll<HTMLElement>('.react-flow__node')) {
      const r = el.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 2;
      if (r.width < 200 && x > pane.x + 100 && x < pane.right - 200 && y > pane.y + 100 && y < pane.bottom - 150) {
        if (document.elementFromPoint(x, y)?.closest('.react-flow__node') === el) return { id: el.dataset.id ?? '', x, y };
      }
    }
    return null;
  });
  expect(hit, 'a node inside the visible canvas').not.toBeNull();
  return hit!;
}

test('large model (profile L) imports and stays responsive in the Modeler', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  const project = generateFixture('L');
  const stats = fixtureStats(project);
  const view = largestView(project);
  expect(view.nodes.length).toBeGreaterThanOrEqual(300);

  await page.goto(`${STUDIO}#/projects`);
  await expect(page.getByRole('heading', { name: 'Projects' }).first()).toBeVisible();

  // Native project import goes through the staged import dialog.
  const dialog = page.getByRole('dialog', { name: 'Staged import' });
  await within('import file → staged dialog', 15_000, async () => {
    await page.locator('input[type=file]').setInputFiles({ name: 'fixture-L.enterarch.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    await expect(dialog).toContainText(`${stats.elements} elements, ${stats.relationships} relationships, ${stats.views} views`, { timeout: 15_000 });
  });

  // The Modeler opens on the landscape view and renders every node and connection.
  await within('commit → canvas rendered', 30_000, async () => {
    await dialog.getByRole('button', { name: 'Commit import' }).click();
    await expect(page).toHaveURL(/#\/modeler$/, { timeout: 30_000 });
    await expect(page.locator('.react-flow__node')).toHaveCount(view.nodes.length, { timeout: 30_000 });
    await expect(page.locator('.react-flow__edge')).toHaveCount(view.connections.length, { timeout: 30_000 });
  });
  await expect(page.getByRole('tablist', { name: 'Views' }).getByRole('tab', { selected: true })).toContainText(view.name);

  // Selection and dragging update the canvas without long stalls.
  const node = await visibleNode(page);
  await within('select a node', 5_000, async () => {
    await page.mouse.click(node.x, node.y);
    await expect(page.locator('.am-rf-node.is-selected')).toHaveCount(1);
  });
  const dragged = page.locator(`.react-flow__node[data-id="${node.id}"]`);
  const before = (await dragged.boundingBox())!;
  await within('drag a node (30 steps)', 15_000, async () => {
    await page.mouse.move(node.x, node.y);
    await page.mouse.down();
    await page.mouse.move(node.x + 96, node.y + 64, { steps: 30 });
    await page.mouse.up();
  });
  await expect.poll(async () => (await dragged.boundingBox())!.x).toBeGreaterThan(before.x + 40);

  const pane = (await page.locator('.react-flow__pane').boundingBox())!;
  await within('pan the canvas (40 steps)', 15_000, async () => {
    await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height - 20);
    await page.mouse.down();
    await page.mouse.move(pane.x + pane.width / 2 + 160, pane.y + pane.height - 100, { steps: 40 });
    await page.mouse.up();
  });

  // Palette search and the Model tab, which lists every element of the model.
  const palette = page.getByRole('complementary', { name: 'Construct palette' });
  await within('palette search', 5_000, async () => {
    await palette.getByLabel('Search constructs').fill('process');
    await expect(palette.getByText(/^\d+ match(es)?$/)).toBeVisible();
  });
  await palette.getByLabel('Search constructs').fill('');
  await within('palette Model tab', 5_000, async () => {
    await palette.getByRole('tab', { name: /^Model/ }).click();
    await expect(palette.getByRole('tab', { name: `Model (${stats.elements - stats.junctions})` })).toBeVisible();
    await expect(palette.getByRole('list', { name: 'Model elements' }).getByRole('listitem')).toHaveCount(stats.elements - stats.junctions);
  });

  // The view filter hides the same nodes as applyViewFilter on the generated project.
  const filterButton = page.getByRole('button', { name: 'Filter', exact: true });
  const byText = applyViewFilter(project, view, { text: 'service' }).hiddenNodeCount;
  const byTextAndDomain = applyViewFilter(project, view, { text: 'service', domains: ['application'] }).hiddenNodeCount;
  expect(byText).toBeGreaterThan(0);
  await within('filter by text', 5_000, async () => {
    await filterButton.click();
    await page.getByLabel('Filter by text').fill('service');
    await expect(filterButton).toContainText(`${byText} hidden`);
  });
  await within('filter by domain', 5_000, async () => {
    await page.getByRole('group', { name: 'Domains' }).getByRole('button', { name: 'Application' }).click();
    await expect(filterButton).toContainText(`${byTextAndDomain} hidden`);
  });

  expect(errors).toEqual([]);
});
