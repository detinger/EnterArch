import { expect, test, type Page } from '@playwright/test';

/**
 * Connections never hide behind elements: they are drawn on top (as in Archi), and "Route
 * connections around elements" bends the ones that run through another element.
 */
const STUDIO = 'http://localhost:5181/';

async function openCampusView(page: Page) {
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: 'Campus service outage' }).getByRole('button', { name: 'View completed' }).click();
  await expect(page.locator('.am-rf-edge')).toHaveCount(21);
}

const pathOf = (page: Page, relationshipId: string) => page.locator(`.am-rf-edge[data-relationship="${relationshipId}"] path`).first().getAttribute('d');
const points = (d: string | null) => (d ?? '').split(/[ML]/).filter((s) => s.trim()).length;

test('an element moved into a connection is routed around on request', async ({ page }) => {
  await openCampusView(page);
  // The example layout leaves no connection running through an element.
  expect(points(await pathOf(page, 'r-learner-submit'))).toBe(2);

  // Student moves into the empty slot between Learner and Submit coursework.
  const node = (name: string) => page.locator('.react-flow__node').filter({ has: page.locator(`.am-rf-node[aria-label^="${name},"]`) });
  const box = (await node('Student').boundingBox())!;
  const learner = (await node('Learner').boundingBox())!;
  const submit = (await node('Submit coursework').boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const to = (learner.x + learner.width + submit.x) / 2;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i += 1) await page.mouse.move(from.x + ((to - from.x) * i) / 10, from.y);
  await page.mouse.up();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  expect(points(await pathOf(page, 'r-learner-submit'))).toBe(2);

  await page.getByRole('button', { name: 'More arrange options' }).click();
  await page.getByRole('button', { name: /Route connections around elements/ }).click();
  await expect(page.getByText(/Routed \d+ connections? around elements/)).toBeVisible();
  expect(points(await pathOf(page, 'r-learner-submit'))).toBeGreaterThanOrEqual(4);

  // Undo restores the straight line.
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect.poll(async () => points(await pathOf(page, 'r-learner-submit'))).toBe(2);
});

test('connections are drawn above elements', async ({ page }) => {
  await openCampusView(page);
  const z = async (selector: string) => Number(await page.locator(selector).first().evaluate((el) => getComputedStyle(el).zIndex));
  expect(await z('.react-flow__edges svg')).toBeGreaterThan(await z('.react-flow__node:not(.am-grouping)'));
});
