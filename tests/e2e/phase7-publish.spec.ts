import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 7 (PLAN.md 2.9, 2.13): sharing presets on the Publish page, opt-in run records, and
 * replay of those runs in the offline file.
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

async function runCampusOutage(page: Page) {
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: 'Campus service outage' }).getByRole('button', { name: 'Run scenario' }).click();
  await expect(page).toHaveURL(/#\/analyze\?tab=simulation/);
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByRole('heading', { name: 'Run provenance' })).toBeVisible();
}

test('sharing presets set the switches, custom settings are named and remembered', async ({ page }) => {
  const errors = watchErrors(page);
  await runCampusOutage(page);
  await page.goto(`${STUDIO}#/publish`);
  const presets = page.getByRole('group', { name: 'Sharing preset' });
  await expect(presets.getByRole('radio', { name: /^Full model/ })).toBeChecked();

  await presets.getByRole('radio', { name: /^Stakeholder views/ }).check();
  await expect(page.getByRole('radio', { name: /Selected views only/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Properties' })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Documentation text' })).toBeChecked();
  await expect(page.getByRole('group', { name: 'Views' })).toBeVisible();

  await presets.getByRole('radio', { name: /^Names only/ }).check();
  await expect(page.getByRole('radio', { name: /^Full model: every element/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Documentation text' })).not.toBeChecked();
  await expect(page.getByText(/Documentation excluded/)).toBeVisible();

  // One change away from a preset is custom, and the page remembers it for this project.
  await page.getByRole('checkbox', { name: 'Properties' }).check();
  await expect(page.getByText('Custom settings: they match none of the presets.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Custom settings: they match none of the presets.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Properties' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Documentation text' })).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('analysis handover publishes the chosen run, and the offline file replays it', async ({ page, browser }) => {
  const errors = watchErrors(page);
  await runCampusOutage(page);
  await page.goto(`${STUDIO}#/publish`);
  await page.getByRole('group', { name: 'Sharing preset' }).getByRole('radio', { name: /^Analysis handover/ }).check();
  const runs = page.getByRole('group', { name: 'Run records to include' });
  const run = runs.getByRole('checkbox', { name: /Impact propagation/ });
  await expect(run).toBeChecked();
  await expect(runs).toContainText('Readers can replay impact, behaviour and migration runs');
  await expect(page.locator('.kpi').filter({ hasText: 'Run records' })).toContainText('1');

  // Leaving the run out is visible in the manifest before publishing.
  await run.uncheck();
  await expect(page.locator('.kpi').filter({ hasText: 'Run records' })).toContainText('0');
  await run.check();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Publish HTML' }).click();
  const file = join(mkdtempSync(join(tmpdir(), 'enterarch-p7-')), (await download).suggestedFilename());
  await (await download).saveAs(file);
  expect(errors).toEqual([]);

  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', (route) => (route.request().url().startsWith('file:') ? route.continue() : route.abort('blockedbyclient')));
  const viewer = await context.newPage();
  const viewerErrors = watchErrors(viewer);
  await viewer.goto(pathToFileURL(file).href);
  await viewer.getByRole('tab', { name: 'Runs' }).click();
  await expect(viewer.locator('#vw-run option')).toHaveCount(1);
  await expect(viewer.locator('#vw-run option')).toContainText('Impact propagation');
  const status = viewer.getByTestId('replay-status');
  await expect(status).toContainText(/ of \d+ disrupted/);
  await viewer.getByLabel('Replay time').focus();
  await viewer.keyboard.press('Home');
  await expect(status).toContainText('t = 0 h');
  await expect(viewer.locator('#vw-canvas svg .am-overlay').first()).toBeVisible();
  expect(viewerErrors).toEqual([]);
  await context.close();
});
