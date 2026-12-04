import { expect, test, type Page } from '@playwright/test';

/** Phase 6 (PLAN.md 2.11): lessons with a verified example, an activity checked by the engines, and a debrief. */
const STUDIO = 'http://localhost:5181/';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

async function answer(page: Page, n: number, labels: string[]) {
  const group = page.getByLabel(`Answers to question ${n}`, { exact: true });
  for (const l of labels) await group.getByLabel(l, { exact: true }).check();
  await page.locator('fieldset.learn-question').nth(n - 1).getByRole('button', { name: 'Check answer' }).click();
}

test('lesson 1: wrong answer, retry, complete the activity, debrief and progress', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${STUDIO}#/learn`);
  await expect(page.getByRole('heading', { name: 'Notation and concepts', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Example:/ })).toBeVisible();
  await expect(page.getByText('Preparing the activity…')).toHaveCount(0);

  // A wrong answer explains nothing away and offers a retry.
  await answer(page, 1, ['Behaviour']);
  const q1 = page.locator('fieldset.learn-question').first();
  await expect(q1.getByRole('status')).toContainText('Not yet.');
  await q1.getByRole('button', { name: 'Try again' }).click();
  await answer(page, 1, ['Passive structure']);
  await expect(q1.getByRole('status')).toContainText('Right.');

  // Multiple answers: a partial selection says how many are missing.
  await answer(page, 2, ['Lend a book']);
  const q2 = page.locator('fieldset.learn-question').nth(1);
  await expect(q2.getByRole('status')).toContainText('1 right answer is missing');
  await q2.getByRole('button', { name: 'Try again' }).click();
  await answer(page, 2, ['Lend a book', 'Book lending']);
  await expect(q2.getByRole('status')).toContainText('Right.');

  await answer(page, 3, ['Book lending']);
  await answer(page, 4, ['Common']);
  await expect(page.getByText('4 of 4 correct')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Debrief' })).toContainText('Read any element by its aspect first');
  await expect(page.getByRole('navigation', { name: 'Lessons' })).toContainText('1 of 6 completed');

  // The next lesson is one click away; its engine-computed activity loads.
  await page.getByRole('link', { name: /Relationships and viewpoints/ }).last().click();
  await expect(page).toHaveURL(/#\/learn\/relationships-views$/);
  await expect(page.getByText('Question 5.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('lesson 5 runs the simulation engine for its activity; lesson examples open as the learner’s own copy', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${STUDIO}#/learn/simulation`);
  await answer(page, 2, ['Exactly the same times and order']);
  await expect(page.locator('fieldset.learn-question').nth(1).getByRole('status')).toContainText('Same seed, same trace');

  await page.getByRole('button', { name: 'Open as my copy' }).click();
  await expect(page).toHaveURL(/#\/modeler$/);
  await expect(page.locator('.react-flow__node')).toHaveCount(11);
  await expect(page.getByText('Lesson: coursework submission')).toBeVisible();
  expect(errors).toEqual([]);
});
