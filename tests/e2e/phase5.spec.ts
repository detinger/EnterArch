import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

/** Original synthetic exchange files (ArchiMate 3.1 content) written for HEXarch's tests. */
const EXCHANGE_FIXTURE = fileURLToPath(new URL('./fixtures/library-exchange-3.1.xml', import.meta.url));
/** Schema-valid file with every 3.x element type, folders, property definitions, styles and nested nodes. */
const FERRY_FIXTURE = fileURLToPath(new URL('../fixtures/exchange/ferry-cooperative.xml', import.meta.url));

/**
 * Phase 5 (PLAN.md 6.5): scenario modes beyond impact propagation run in the worker from the
 * Simulation page, and revisions compare in project history and between runs.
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

async function runExampleScenario(page: Page, title: string) {
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: title }).getByRole('button', { name: 'Run scenario' }).click();
  await expect(page).toHaveURL(/#\/analyze\?tab=simulation/);
  await page.getByRole('button', { name: 'Run simulation' }).click();
  // The result appears inline under the Runs table once the worker finishes.
  await expect(page.getByRole('heading', { name: 'Run provenance' })).toBeVisible();
}

test('Monte Carlo risk example: worker run, charts with tables, conventions and CSV provenance', async ({ page }) => {
  const errors = watchErrors(page);
  await runExampleScenario(page, 'Supplier risk');
  const provenance = page.getByRole('region', { name: 'Run provenance' });
  await expect(provenance).toContainText('enterarch-risk-engine/');
  await expect(provenance).toContainText('Monte Carlo risk');
  await expect(page.getByRole('tab', { name: 'Loss distribution' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('img', { name: /Total loss per sample/ })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Quantiles' })).toContainText('P95');

  await page.getByText(/Conventions this run applied/).click();
  await expect(page.locator('.conventions')).toContainText('Hyndman–Fan type 7');

  await page.getByRole('tab', { name: 'Convergence' }).click();
  await expect(page.getByRole('img', { name: /Running mean loss/ })).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).first().click();
  const csv = readFileSync((await (await download).path())!, 'utf8');
  expect(csv).toContain('# mode: monte-carlo-risk');
  expect(csv).toContain('# loss unit: h');
  expect(csv).not.toContain('# time unit:');
  expect(errors).toEqual([]);
});

test('migration example reports the pinned cut-over conflict and draws the schedule', async ({ page }) => {
  const errors = watchErrors(page);
  await runExampleScenario(page, 'Cloud migration');
  await expect(page.getByRole('img', { name: /Work package schedule/ })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Schedule' })).toContainText('Re-platform the LMS');
  await page.getByRole('tab', { name: 'Conflicts (1)' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Conflicts (1)' })).toContainText('Fixed start before prerequisite');
  expect(errors).toEqual([]);
});

test('revision comparison: project history and runs on different model revisions', async ({ page }) => {
  const errors = watchErrors(page);
  await runExampleScenario(page, 'Campus service outage');

  // Change the model: rename one element in the Modeler, then wait for the save.
  await page.goto(`${STUDIO}#/modeler`);
  await page.locator('.am-rf-node[aria-label^="Submit coursework,"]').click();
  const name = page.getByLabel('Name', { exact: true });
  await name.fill('Submit coursework online');
  await name.press('Tab');
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

  // Project history lists the earlier revision; comparing shows the field-level change.
  await page.goto(`${STUDIO}#/projects`);
  await page.getByRole('button', { name: 'Compare with current' }).first().click();
  const diff = page.getByTestId('revision-diff');
  await expect(diff).toContainText('1 changed');
  await expect(diff).toContainText('Submit coursework online');

  // A second run on the new revision; Compare runs loads both snapshots and shows the difference.
  await page.goto(`${STUDIO}#/analyze?tab=simulation`);
  await page.getByRole('button', { name: 'Run simulation' }).click();
  // The first run's details are already on the page; wait for the new run on the current revision.
  await expect(page.getByRole('row', { name: /rev 1 Current/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Run provenance' })).toBeVisible();
  await page.getByRole('tab', { name: 'Compare runs' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Compare runs' })).toContainText('different model snapshots');
  await page.getByRole('button', { name: 'Show model differences' }).click();
  await expect(page.getByTestId('revision-diff')).toContainText('Submit coursework online');
  expect(errors).toEqual([]);
});

test('exchange XML import: preview, decision, destination validation, commit with origin', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${STUDIO}#/projects`);
  await page.locator('input[type=file]').setInputFiles(EXCHANGE_FIXTURE);
  const dialog = page.getByRole('dialog', { name: 'Import exchange file' });
  await expect(dialog).toContainText('Open Group Model Exchange File Format');
  await expect(dialog).toContainText('6 elements, 4 relationships, 1 views');
  await expect(dialog).toContainText('1 need a decision');
  // The removed Contract type needs a decision; the proposed conversion is preselected.
  await expect(dialog.getByLabel('Decision for Borrowing terms')).toBeVisible();
  // Migration and destination validation run as soon as the preview opens, and again after each decision.
  await expect(dialog.getByRole('status')).toContainText('Destination validation: 0 errors');
  await dialog.getByRole('button', { name: 'Commit import' }).click();

  await expect(page).toHaveURL(/#\/modeler$/);
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await expect(page.locator('.react-flow__edge')).toHaveCount(2);
  await page.goto(`${STUDIO}#/projects`);
  await expect(page.getByText(/Imported from library-exchange-3\.1\.xml/)).toBeVisible();
  await expect(page.getByText(/use Export for Archi in the project list/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('exchange XML import refuses a malformed file and keeps the original downloadable', async ({ page }) => {
  await page.goto(`${STUDIO}#/projects`);
  await page.locator('input[type=file]').setInputFiles({ name: 'broken.xml', mimeType: 'application/xml', buffer: Buffer.from('<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/"><elements>') });
  const dialog = page.getByRole('dialog', { name: 'Import exchange file' });
  await expect(dialog).toContainText('The file cannot be imported.');
  await expect(dialog.getByRole('button', { name: 'Commit import' })).toHaveCount(0);
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download original file' }).click();
  expect((await download).suggestedFilename()).toBe('broken.xml');
});

test('exchange XML import of a full 3.x model: decisions first, live revalidation, commit', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${STUDIO}#/projects`);
  await page.locator('input[type=file]').setInputFiles(FERRY_FIXTURE);
  const dialog = page.getByRole('dialog', { name: 'Import exchange file' });
  await expect(dialog).toContainText('67 elements, 88 relationships, 2 views');
  await expect(dialog).toContainText('9 need a decision');
  // Items needing a decision come first in the table.
  await expect(dialog.getByRole('table', { name: 'Element mappings' }).locator('tbody tr').first()).toContainText('decide');
  const status = dialog.getByRole('status');
  const commit = dialog.getByRole('button', { name: 'Commit import' });
  await expect(status).toContainText('Destination validation: 0 errors');
  await expect(commit).toBeEnabled();

  // Each decision reruns the migration and destination validation: dropping an element adds a loss.
  const lost = async () => Number((await status.locator('strong').filter({ hasText: 'items not carried over' }).textContent())?.match(/\d+/)?.[0] ?? 0);
  const before = await lost();
  await dialog.getByLabel('Decision for Ticketing Gap').selectOption({ label: 'Drop' });
  await expect.poll(lost).toBeGreaterThan(before);
  await dialog.getByLabel('Decision for relationship r-arrival-boarding').selectOption({ label: 'Convert to Triggering' });
  await expect(status).toContainText('Destination validation: 0 errors');
  await commit.click();

  await expect(page).toHaveURL(/#\/modeler$/);
  await expect(page.getByRole('button', { name: /^0 errors/ })).toBeVisible();
  await page.goto(`${STUDIO}#/projects`);
  await expect(page.getByText(/Imported from ferry-cooperative\.xml .*: 2 proposed mappings overridden/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('export for Archi: the Inspector names the 3.2 type, and the model downloads as an Archi model file or 3.2 exchange XML with every type change listed', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: 'Campus service outage' }).getByRole('button', { name: /Open/ }).first().click();
  await expect(page).toHaveURL(/#\/modeler$/);

  // The Inspector shows how the selected element appears in Archi (ArchiMate 3.2).
  await page.locator('.am-rf-node[aria-label^="Submit coursework,"]').click();
  await expect(page.getByTestId('archi-type')).toHaveText('Business Process');

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: /Whole model for Archi/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Export for Archi' });
  await expect(dialog).toContainText('File → Import → Model From Open Exchange File…');
  await expect(dialog).toContainText('Package with uri … not found');
  await expect(dialog.getByRole('status')).toContainText(/\d+ elements, \d+ relationships, 1 view\./);
  await dialog.getByLabel(/Show the \d+ layer types too/).check();
  await expect(dialog.getByRole('table', { name: /Type changes/ })).toContainText('Business Process');

  // Main download: Archi's own model file, opened with File → Open….
  await expect(dialog).toContainText('File → Open…');
  const archiDownload = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /^Download .*\.archimate$/ }).click();
  const archiFile = await archiDownload;
  expect(archiFile.suggestedFilename()).toMatch(/^campus-service-outage.*\.archimate$/);
  await expect(dialog).toContainText(/Downloaded .*\.archimate\. Open it in Archi with File → Open…/);
  const archimate = readFileSync((await archiFile.path())!, 'utf8');
  expect(archimate).toMatch(/<archimate:model xmlns:xsi="http:\/\/www\.w3\.org\/2001\/XMLSchema-instance" xmlns:archimate="http:\/\/www\.archimatetool\.com\/archimate" name="Campus service outage[^"]*" id="[^"]+" version="5\.0\.0">/);
  expect(archimate).toContain('<folder name="Relations"');
  expect(archimate).toContain('xsi:type="archimate:BusinessProcess"');
  expect(archimate).toContain('xsi:type="archimate:ArchimateDiagramModel"');
  expect(archimate).not.toMatch(/ (x|y|width|height|startX|startY|endX|endY)="-?\d+\.\d+"/);

  // Secondary download: Open Group exchange XML, imported through File → Import.
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Exchange XML' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.exchange\.xml$/);
  await expect(dialog).toContainText(/Downloaded .*\.exchange\.xml\. In Archi, import it with File → Import → Model From Open Exchange File/);
  const xml = readFileSync((await file.path())!, 'utf8');
  expect(xml.split('\n')[1]).toMatch(/^<!-- .*File > Import > Model From Open Exchange File/);
  expect(xml).toContain('xmlns="http://www.opengroup.org/xsd/archimate/3.0/"');
  expect(xml).toContain('xsi:type="BusinessProcess"');
  expect(xml).not.toMatch(/xsi:type="(Process|Service|Role|Event|Function|Collaboration)"/);
  expect(xml).not.toMatch(/ (x|y|w|h)="-?\d+\.\d+"/);
  expect(errors).toEqual([]);
});
