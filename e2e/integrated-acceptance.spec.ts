import { expect, test, type Page } from '@playwright/test';
import { taskRowAction } from './shell-actions';

const fixedTime = new Date('2026-03-09T09:00:00Z');

function destination(page: Page, name: string) {
  return page.getByRole('link', { name, exact: true }).first();
}

async function createTask(page: Page, title: string) {
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add task' });
  await dialog.getByLabel('Task title').fill(title);
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toBeHidden();
}

test('task preselection, active deletion and reassignment lead to one saved Progress session', async ({
  page,
}) => {
  await page.clock.install({ time: fixedTime });
  await page.goto('/tasks');
  await createTask(page, 'Original assignment');
  await createTask(page, 'Final assignment');
  await page.getByRole('link', { name: 'Original assignment' }).click();
  await page.getByRole('link', { name: 'Focus on this task' }).click();
  await expect(
    page
      .getByLabel('Task (optional)', { exact: true })
      .locator('option:checked'),
  ).toHaveText('Original assignment');
  const start = page.getByRole('button', { name: 'Start', exact: true });
  await expect(start).toBeVisible();
  await start.press('Enter');
  const pause = page.getByRole('button', { name: 'Pause', exact: true });
  await expect(pause).toBeVisible();

  await destination(page, 'Tasks').click();
  await (await taskRowAction(page, 'Delete', 'Original assignment')).click();
  await page
    .getByRole('dialog', { name: 'Delete task' })
    .getByRole('button', { name: 'Delete task' })
    .click();
  await expect(
    page.getByRole('link', { name: 'Original assignment' }),
  ).toHaveCount(0);
  await destination(page, 'Focus').click();
  await expect(pause).toBeVisible();
  const currentTask = page.getByLabel('Current task (optional)', {
    exact: true,
  });
  await expect(currentTask.locator('option:checked')).toHaveText('No task');
  await currentTask.selectOption({ label: 'Final assignment' });
  await expect(currentTask.locator('option:checked')).toHaveText(
    'Final assignment',
  );
  await page.clock.fastForward(26 * 60_000);
  await expect(
    page.getByText('Focus session completed and saved.'),
  ).toBeVisible();
  const history = page.getByRole('region', { name: 'Focus history' });
  await expect(history.getByRole('listitem')).toHaveCount(1);
  await expect(
    history.getByText('Final assignment', { exact: true }),
  ).toBeVisible();
  await destination(page, 'Overview').click();
  await page
    .getByRole('button', {
      name: 'Mark complete · Final assignment',
      exact: true,
    })
    .click();
  await destination(page, 'Progress').click();
  const summary = page.getByRole('region', { name: 'Productivity overview' });
  await expect(summary.getByText('25 min', { exact: true })).toBeVisible();
  await expect(
    summary
      .locator('dt')
      .filter({ hasText: 'Completed Pomodoros' })
      .locator('..')
      .locator('dd'),
  ).toHaveText('1');
  await expect(
    summary
      .locator('dt')
      .filter({ hasText: 'Tasks completed' })
      .locator('..')
      .locator('dd'),
  ).toHaveText('1');
});

test('Overview habit completion, Habits Undo and a historical correction update Progress', async ({
  page,
  context,
}) => {
  await page.clock.setFixedTime(fixedTime);
  await page.goto('/habits');
  await page.getByRole('button', { name: 'Add habit' }).click();
  const form = page.getByRole('dialog', { name: 'Create habit' });
  await form.getByLabel('Habit name').fill('Daily review');
  await form.locator('summary').click();
  await form.getByLabel('Start date').fill('2026-03-08');
  await form.getByRole('button', { name: 'Create Habit' }).click();
  await expect(form).toBeHidden();

  const progress = await context.newPage();
  await progress.clock.setFixedTime(fixedTime);
  await progress.goto('/progress');
  await progress.getByRole('radio', { name: 'Month', exact: true }).check();
  const completed = progress
    .locator('dt')
    .filter({ hasText: 'Completed scheduled occurrences' })
    .locator('..')
    .locator('dd');
  await expect(completed).toHaveText('0');
  await destination(page, 'Overview').click();
  await page.getByRole('button', { name: /^Complete.*Daily review$/ }).click();
  await expect(completed).toHaveText('1');

  await destination(page, 'Habits').click();
  await page
    .getByRole('button', { name: /^Undo completion.*Daily review$/ })
    .click();
  await expect(completed).toHaveText('0');
  await page.getByLabel('Choose date').fill('2026-03-08');
  await page
    .getByRole('button', { name: /^Complete.*Daily review$/ })
    .press('Enter');
  await expect(completed).toHaveText('1');

  await progress.getByText('View chart data', { exact: true }).press('Enter');
  const table = progress.getByRole('table', { name: 'Daily activity' });
  await expect(
    table.getByRole('row').filter({ hasText: 'Mar 8, 2026' }),
  ).toContainText('100%');
  await expect(
    table
      .getByRole('row')
      .filter({ hasText: 'Mar 9, 2026' })
      .getByRole('cell')
      .nth(2),
  ).toHaveText('—');
});
