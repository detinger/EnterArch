import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Phase 6 challenges (PLAN.md 2.12): six formative challenge types. Each is answered wrongly,
 * the feedback is read, "Try again" resets only that task, and the right answer passes.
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

const task = (page: Page, id: string) => page.locator(`[data-task="${id}"]`);
const status = (t: Locator) => t.getByRole('status');
const check = (t: Locator) => t.getByRole('button', { name: 'Check answer' }).click();
const retry = (t: Locator) => t.getByRole('button', { name: /^Try again/ }).click();

test('every challenge type: wrong answer, feedback, retry, right answer', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${STUDIO}#/challenges`);
  await expect(page.getByRole('heading', { level: 1, name: 'Challenges' })).toBeVisible();
  await expect(page.getByText(/Answers are checked against EnterArch’s provisional rules/)).toBeVisible();
  const index = page.getByRole('navigation', { name: 'Challenge types' });
  for (const name of ['Selection', 'Connect from and to', 'Model repair', 'View filtering', 'Impact interpretation', 'Scenario comparison']) {
    await expect(index.getByRole('link', { name: new RegExp(`^${name}`) })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
  }

  // 1. Selection.
  const sel = task(page, 'sel-portal');
  await sel.getByRole('radio', { name: 'Application Component', exact: true }).check();
  await check(sel);
  await expect(sel.locator('.callout--error')).toBeVisible();
  await expect(status(sel)).toContainText('Not the best fit');
  await expect(status(sel)).toContainText('What to do next');
  await retry(sel);
  await expect(status(sel)).toHaveText('');
  await expect(sel.getByRole('radio', { name: 'Application Component', exact: true })).not.toBeChecked();
  await expect(sel.getByRole('radio').first()).toBeFocused();
  await sel.getByRole('radio', { name: 'Application Interface', exact: true }).check();
  await check(sel);
  await expect(sel.locator('.callout--success')).toBeVisible();
  await expect(status(sel)).toContainText('In Archi (ArchiMate 3.2): Application Interface');
  await expect(page.getByTestId('progress-selection')).toHaveText('1 of 5 correct');

  // 2. Connect from and to (multi-select, legality from the rule engine).
  const serve = task(page, 'connect-cm-serve');
  await serve.getByRole('checkbox', { name: 'Process', exact: true }).check();
  await serve.getByRole('checkbox', { name: 'Goal', exact: true }).check();
  await check(serve);
  await expect(status(serve)).toContainText('Some choices are not permitted');
  await expect(status(serve)).toContainText('Goal: not permitted');
  await retry(serve);
  for (const name of ['Process', 'Business Actor', 'Application Component']) await serve.getByRole('checkbox', { name, exact: true }).check();
  await check(serve);
  await expect(status(serve)).toContainText('Correct');
  await expect(page.getByTestId('progress-connect')).toHaveText('1 of 10 correct');

  // 3. Model repair: legal but losing the intent, then a legal fix that keeps it.
  const rep = task(page, 'rep-enrolment');
  const problem = (n: number) => rep.locator('.ch-problem').nth(n);
  await problem(0).getByLabel('Reverse direction').check();
  await problem(1).getByLabel('Remove relationship').check();
  await problem(2).getByLabel('Relationship type').selectOption('realization');
  await check(rep);
  await expect(rep.locator('.callout--warning')).toBeVisible();
  await expect(status(rep)).toContainText('Valid, but the model no longer says what it should');
  await expect(status(rep)).toContainText('Problem 2');
  await retry(rep);
  await expect(problem(1).getByLabel('Remove relationship')).not.toBeChecked();
  await problem(0).getByLabel('Reverse direction').check();
  await problem(1).getByLabel('Relationship type').selectOption('assignment');
  await problem(2).getByLabel('Relationship type').selectOption('influence');
  await check(rep);
  await expect(status(rep)).toContainText('Repaired');
  await expect(status(rep)).toContainText('Also accepted: Change to Realization');
  await expect(page.getByTestId('progress-repair')).toHaveText('1 of 2 correct');

  // 4. View filtering against the generated view.
  const tech = task(page, 'vf-technology');
  for (const name of ['Library server, Node', 'Catalogue database, System Software', 'Library catalogue system, Application Component']) await tech.getByRole('checkbox', { name }).check();
  await check(tech);
  await expect(status(tech)).toContainText('2 of 3 found, 1 that do not belong');
  await expect(status(tech)).toContainText('“catalogue.war”');
  await expect(status(tech)).toContainText('“Library catalogue system” is not in the view');
  await retry(tech);
  for (const name of ['Library server, Node', 'Catalogue database, System Software', 'catalogue.war, Artifact']) await tech.getByRole('checkbox', { name }).check();
  await check(tech);
  await expect(status(tech)).toContainText('Correct');
  await expect(status(tech).getByRole('group', { name: /Diagram: Technology landscape/ })).toBeVisible();
  await expect(page.getByTestId('progress-viewpoint')).toHaveText('1 of 4 correct');

  // 5. Impact interpretation against the engine run.
  const early = task(page, 'imp-1h');
  for (const name of ['timetable.jar, Artifact', 'Timetabling system, Application Component', 'Publish timetable, Function', 'Timetable service, Service', 'Plan my week, Process']) {
    await early.getByRole('checkbox', { name }).check();
  }
  await check(early);
  await expect(status(early)).toContainText('only at 1.5 h');
  await retry(early);
  for (const name of ['timetable.jar, Artifact', 'Timetabling system, Application Component', 'Publish timetable, Function', 'Timetable service, Service']) {
    await early.getByRole('checkbox', { name }).check();
  }
  await check(early);
  await expect(status(early)).toContainText('Correct');
  await expect(status(early)).toContainText('reached at 1 h from “Publish timetable” over Realization');
  await expect(page.getByTestId('progress-impact')).toHaveText('1 of 4 correct');

  // 6. Scenario comparison, by keyboard.
  const wait = task(page, 'cmp-wait');
  await wait.getByRole('radio', { name: 'It falls by less than 5 minutes.' }).check();
  await check(wait);
  await expect(status(wait)).toContainText('Not what the runs show');
  await expect(status(wait)).toContainText('10.6 min in run A');
  await page.keyboard.press('Enter'); // focus is on "Try again"
  await expect(status(wait)).toHaveText('');
  await expect(wait.getByRole('radio').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(wait.getByRole('radio', { name: 'It falls by roughly 5 to 15 minutes.' })).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(wait.getByRole('button', { name: 'Check answer' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(status(wait)).toContainText('Correct');
  await expect(page.getByTestId('progress-comparison')).toHaveText('1 of 4 correct');

  // Progress: six right answers, and retrying one task resets only that task.
  await expect(index).toContainText('6 of 29 correct');
  await sel.getByRole('button', { name: /^Reset/ }).click();
  await expect(page.getByTestId('progress-selection')).toHaveText('0 of 5 correct');
  await expect(status(serve)).toContainText('Correct');
  await expect(index).toContainText('5 of 29 correct');
  expect(errors).toEqual([]);
});

test('a challenge model opens as an independent project copy', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${STUDIO}#/challenges`);
  await page.getByRole('button', { name: 'Open the model and scenario as a project copy' }).click();
  await expect(page).toHaveURL(/#\/modeler$/);
  await expect(page.getByText(/Opened “Challenge — timetable publishing” as a new project/)).toBeVisible();
  await page.goto(`${STUDIO}#/challenges`);
  // The challenge itself is unchanged.
  await expect(task(page, 'imp-all').getByRole('checkbox')).toHaveCount(11);
  expect(errors).toEqual([]);
});
