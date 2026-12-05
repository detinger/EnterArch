import { expect, test, type Locator, type Page } from '@playwright/test';

/** Double-clicking a connection edits its label inline; Alt+double-click still adds a bendpoint. */
const STUDIO = 'http://localhost:5181/';

function nodeNamed(page: Page, name: string): Locator {
  return page.locator('.react-flow__node').filter({ has: page.locator(`.am-rf-node[aria-label^="${name},"]`) });
}
async function centre(l: Locator) {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

async function openCampusView(page: Page) {
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: 'Campus service outage' }).getByRole('button', { name: 'View completed' }).click();
  await expect(nodeNamed(page, 'Student')).toBeVisible();
}

test('double-click a connection edits its label inline', async ({ page }) => {
  await openCampusView(page);
  // Student → Learner runs horizontally; the midpoint between their centres sits on the line.
  const s = await centre(nodeNamed(page, 'Student'));
  const l = await centre(nodeNamed(page, 'Learner'));
  const mid = { x: (s.x + l.x) / 2, y: (s.y + l.y) / 2 };
  const edge = page.locator('.am-rf-edge[data-relationship="r-student-learner"]');

  await page.mouse.dblclick(mid.x, mid.y);
  const input = page.getByRole('textbox', { name: 'Connection label' });
  await expect(input).toBeVisible();
  await input.fill('enrols as');
  await input.press('Enter');

  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect(edge).toContainText('enrols as');

  // Escape cancels without committing.
  await page.mouse.dblclick(mid.x, mid.y);
  const again = page.getByRole('textbox', { name: 'Connection label' });
  await again.fill('scratch');
  await again.press('Escape');
  await expect(edge).toContainText('enrols as');
  await expect(edge).not.toContainText('scratch');
});
