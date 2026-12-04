import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Moving and resizing elements keeps their connections drawn. React Flow hides a node's edges
 * while it has no measured size; Safari did not re-measure an unchanged node, so connections
 * vanished after a drag. The config also runs this file in WebKit for that reason.
 */
const STUDIO = 'http://localhost:5181/';
const CONNECTIONS = 21;

async function openCampusView(page: Page) {
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: 'Campus service outage' }).getByRole('button', { name: 'View completed' }).click();
  await expect(page.locator('.am-rf-edge')).toHaveCount(CONNECTIONS);
}

function nodeNamed(page: Page, name: string): Locator {
  return page.locator('.react-flow__node').filter({ has: page.locator(`.am-rf-node[aria-label^="${name},"]`) });
}

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) await page.mouse.move(from.x + (by.x * i) / 8, from.y + (by.y * i) / 8);
  await page.mouse.up();
}

async function centre(locator: Locator) {
  const b = (await locator.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

test('connections stay drawn while and after an element is dragged', async ({ page }) => {
  await openCampusView(page);
  const student = nodeNamed(page, 'Student');
  const assignment = page.locator('.am-rf-edge[data-relationship="r-student-learner"]');
  await expect(assignment).toHaveCount(1);

  const start = await centre(student);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) {
    await page.mouse.move(start.x + i * 6, start.y + i * 10);
    await expect(assignment).toHaveCount(1);
  }
  await page.mouse.up();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect(page.locator('.am-rf-edge')).toHaveCount(CONNECTIONS);

  // A second move of the same element, and a keyboard move.
  await drag(page, await centre(student), { x: -60, y: 0 });
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.am-rf-edge')).toHaveCount(CONNECTIONS);
  await expect(assignment).toHaveCount(1);
  await expect(assignment.locator('path').first()).toHaveAttribute('d', /^M[\d.-]+ [\d.-]+ L/);
});

test('connections stay drawn after a multi-element drag and a resize', async ({ page }) => {
  await openCampusView(page);
  await nodeNamed(page, 'Learner').click();
  await nodeNamed(page, 'Student').click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
  await drag(page, await centre(nodeNamed(page, 'Student')), { x: 30, y: 40 });
  await expect(page.locator('.am-rf-edge')).toHaveCount(CONNECTIONS);

  // Clear the two-element selection, then select Learner alone so its resize handles show.
  await page.locator('.react-flow__pane').click({ position: { x: 10, y: 10 } });
  const learner = nodeNamed(page, 'Learner');
  await learner.click();
  const handle = learner.locator('.react-flow__resize-control.handle.bottom.right');
  await drag(page, await centre(handle), { x: 40, y: 30 });
  await expect(page.locator('.am-rf-edge')).toHaveCount(CONNECTIONS);
  const box = (await learner.boundingBox())!;
  const zoom = Number((await page.getByLabel('Zoom level').textContent())!.replace('%', '')) / 100;
  expect(box.width / zoom).toBeGreaterThan(140);
});
