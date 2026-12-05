import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Dropping one element inside another nests it (visual containment) and records a composition
 * relationship in the model. Dragging it back out un-nests it. Nesting is the book's "box in box".
 */
const STUDIO = 'http://localhost:5181/';

async function openCampusView(page: Page) {
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: 'Campus service outage' }).getByRole('button', { name: 'View completed' }).click();
  await expect(page.locator('.am-rf-edge')).not.toHaveCount(0);
  await expect(nodeNamed(page, 'Student')).toBeVisible();
}

function nodeNamed(page: Page, name: string): Locator {
  return page.locator('.react-flow__node').filter({ has: page.locator(`.am-rf-node[aria-label^="${name},"]`) });
}

async function centre(locator: Locator) {
  const b = (await locator.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

async function dragTo(page: Page, node: Locator, to: { x: number; y: number }) {
  const from = await centre(node);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i += 1) await page.mouse.move(from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10);
  await page.mouse.up();
}

test('nest creates a composition; un-nest keeps it but draws it as a connection', async ({ page }) => {
  await openCampusView(page);
  // Two application components, so composition is allowed between them.
  const lms = nodeNamed(page, 'Learning management system');
  const sso = nodeNamed(page, 'Campus single sign-on');
  const edges = page.locator('.am-rf-edge');
  const edgesBefore = await edges.count();

  // Drop the SSO component onto the centre of the LMS component.
  await dragTo(page, sso, await centre(lms));
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

  // The LMS is now drawn as a container holding the nested SSO. Nesting draws no line.
  await expect(lms.locator('.am-rf-node--container')).toHaveCount(1);
  expect(await edges.count()).toBe(edgesBefore);

  // The composition exists in the model: it shows on the nested element's Relationships tab.
  await sso.click();
  await page.getByRole('tab', { name: 'Relationships' }).click();
  await expect(page.getByText('Composition', { exact: true }).first()).toBeVisible();

  // Drag the SSO out onto empty canvas → un-nest. The composition is kept, now drawn as a line.
  await dragTo(page, sso, { x: 140, y: 140 });
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect(lms.locator('.am-rf-node--container')).toHaveCount(0);
  expect(await edges.count()).toBe(edgesBefore + 1);
});

test('nesting a process into a component creates an assignment, not a composition', async ({ page }) => {
  await openCampusView(page);
  const lms = nodeNamed(page, 'Learning management system'); // application component
  const submit = nodeNamed(page, 'Submit coursework'); // process

  // The old rules only nested composition/aggregation, so a process could not nest into a
  // component at all. Standard ArchiMate nests it as an assignment, so a container should form.
  await dragTo(page, submit, await centre(lms));
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect(lms.locator('.am-rf-node--container')).toHaveCount(1);

  // The component now carries an Assignment to the process (and no Composition).
  const palette = page.getByRole('complementary', { name: 'Construct palette' });
  await palette.getByRole('tab', { name: /Model/ }).click();
  await palette.getByRole('button', { name: /Learning management system/ }).click();
  await page.getByRole('tab', { name: 'Relationships' }).click();
  await expect(page.getByText('Assignment', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Composition', { exact: true })).toHaveCount(0);
});

test('multi-select drop nests the whole group and the container wraps them', async ({ page }) => {
  // The admissions view has many processes, and composition is allowed process → process.
  await page.goto(`${STUDIO}#/examples`);
  await page.getByRole('article', { name: 'Admissions workflow' }).getByRole('button', { name: 'View completed' }).click();
  await expect(nodeNamed(page, 'Assess application')).toBeVisible();

  const assess = nodeNamed(page, 'Assess application');
  const references = nodeNamed(page, 'Check references');
  const score = nodeNamed(page, 'Score academic record');
  const edges = page.locator('.am-rf-edge');
  const before = await edges.count();
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

  // Select two processes, then drag the grabbed one onto a third: both nest into it.
  await references.click();
  await score.click({ modifiers: [mod] });
  await dragTo(page, score, await centre(assess));
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

  // Both nested into the one container; nesting adds no lines.
  await expect(assess.locator('.am-rf-node--container')).toHaveCount(1);
  expect(await edges.count()).toBe(before);

  // The container carries a composition to each of the two dropped processes. Select it from the
  // Model list (robust against canvas overlap), then read its relationships.
  const palette = page.getByRole('complementary', { name: 'Construct palette' });
  await palette.getByRole('tab', { name: /Model/ }).click();
  await palette.getByRole('button', { name: /Assess application/ }).click();
  await page.getByRole('tab', { name: 'Relationships' }).click();
  await expect(page.getByText('Composition', { exact: true })).toHaveCount(2);
});
