import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 4 (PLAN.md 2.4, 2.5, 2.8): generated views, domain view, heatmap, relationship
 * matrix and drill-through from the Explorer back to the Modeler.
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

async function openExample(page: Page) {
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: 'Campus service outage' }).getByRole('button', { name: 'View completed' }).click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
}

test('generated views: catalogue, focus input, save definition, create an editable view', async ({ page }) => {
  const errors = watchErrors(page);
  await openExample(page);
  await page.goto(`${STUDIO}#/views`);

  const diagram = page.getByRole('region', { name: 'Generated view' });
  await expect(diagram.locator('svg g.am-node')).toHaveCount(20);
  await expect(page.getByText('HEXarch-generated · provisional')).toBeVisible();

  // A focus view explains what it needs, then resolves once a focus is chosen.
  await page.getByRole('navigation', { name: 'View catalogue' }).getByRole('button', { name: /Impact tree/ }).click();
  await expect(page.locator('.callout').filter({ hasText: /focus/i })).toBeVisible();
  await page.getByLabel('Focus elements', { exact: true }).fill('Campus data centre');
  await page.getByRole('listbox', { name: 'Focus elements: results' }).getByRole('option', { name: /Campus data centre/ }).click();
  await expect(diagram.locator('svg g.am-node').first()).toBeVisible();
  const shown = await diagram.locator('svg g.am-node').count();
  expect(shown).toBeGreaterThan(3);
  expect(shown).toBeLessThan(20);

  // Saving keeps the definition (query + layout) in the project.
  await page.getByRole('button', { name: 'Save definition' }).click();
  await expect(page.getByRole('navigation', { name: 'View catalogue' }).getByText('Saved in this project')).toBeVisible();

  // Creating an editable view adds a manual view and opens it in the Modeler.
  await page.getByRole('button', { name: 'Create editable view' }).click();
  await expect(page).toHaveURL(/#\/modeler$/);
  await expect(page.locator('.react-flow__node')).toHaveCount(shown);
  await expect(page.getByRole('region', { name: /^Canvas: Impact tree.*\(generated\)$/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('heatmap shows method, thresholds, units and unknown values', async ({ page }) => {
  const errors = watchErrors(page);
  await openExample(page);
  await page.goto(`${STUDIO}#/views?tab=heatmap`);
  await expect(page.getByLabel('Property')).toHaveValue('recovery time objective');
  const legend = page.getByLabel('Heatmap legend');
  await expect(legend).toContainText('equal-interval');
  await expect(legend).toContainText('2–11.2 h');
  await expect(legend).toContainText('No numeric value (11)');
  // Rings with labels on the diagram, dashed for unknown values.
  await expect(page.locator('svg .am-overlay-label').filter({ hasText: '48 h' })).toHaveCount(1);
  expect(await page.locator('svg rect.am-overlay[stroke-dasharray]').count()).toBe(11);
  // The same data as a table, sortable.
  const table = page.getByRole('table', { name: 'Values of recovery time objective' });
  await expect(table.locator('tbody tr').first()).toContainText('Campus data centre');
  expect(errors).toEqual([]);
});

test('relationship matrix cell and cross-domain row drill through to the Modeler', async ({ page }) => {
  const errors = watchErrors(page);
  await openExample(page);
  await page.goto(`${STUDIO}#/views?tab=matrix`);
  const cell = page.getByRole('button', { name: 'Campus data centre to Virtualization cluster: Serving' });
  await cell.click();
  const evidence = page.getByRole('complementary', { name: 'Evidence' });
  await expect(evidence).toContainText('Campus data centre → Virtualization cluster');
  await expect(evidence).toContainText('Selected relationships');

  await page.getByRole('tab', { name: 'Domains' }).click();
  await expect(page).toHaveURL(/tab=domains/);
  const cross = page.getByRole('table', { name: 'Cross-domain relationships' });
  await cross.locator('tbody tr').first().getByRole('button').click();
  await evidence.getByRole('button', { name: 'Show selection in Modeler' }).click();
  await expect(page).toHaveURL(/#\/modeler$/);
  await expect(page.locator('.react-flow__edge.selected, .react-flow__edge [aria-pressed="true"]').first()).toBeAttached();
  expect(errors).toEqual([]);
});

test('modeler filter hides by domain and property, explains why, and changes nothing', async ({ page }) => {
  const errors = watchErrors(page);
  await openExample(page);
  const nodes = page.locator('.react-flow__node');
  await expect(nodes).toHaveCount(20);
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const bar = page.getByRole('region', { name: 'View filter' });
  await bar.getByRole('group', { name: 'Domains' }).getByRole('button', { name: 'Technology' }).click();
  await expect(nodes).toHaveCount(7);
  await expect(bar).toContainText('7 of 20 elements');
  await expect(bar).toContainText('Hidden by domain (13)');

  await bar.getByLabel('Property', { exact: true }).selectOption('recovery time objective');
  await bar.getByLabel('Property condition').selectOption('gt');
  await bar.getByLabel('Property value').fill('10');
  await expect(nodes).toHaveCount(2);
  await expect(bar).toContainText('domain (13), property (5)');

  // Closing the filter shows everything again; the model revision did not change.
  await bar.getByRole('button', { name: 'Close filter (show everything)' }).click();
  await expect(nodes).toHaveCount(20);
  await expect(page.getByText('rev 0')).toBeVisible();
  expect(errors).toEqual([]);
});
