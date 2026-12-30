import { taskRowAction } from './shell-actions';
import { expect, test, type Page } from '@playwright/test';
async function addTask(page: Page, title: string, date?: string) {
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add task' });
  await dialog.getByLabel('Task title').fill(title);
  if (date) await dialog.getByLabel('Due date').fill(date);
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('link', { name: title, exact: true }),
  ).toBeVisible();
}

test('search composes with status and automatic ordering, and group state survives Details', async ({
  page,
}) => {
  await page.goto('/tasks');
  await addTask(page, 'Review undated');
  await addTask(page, 'Review past', '2020-01-02');
  await addTask(page, 'Other later', '2035-01-02');
  await page
    .getByRole('button', { name: 'Mark complete · Review past', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Undo', exact: true }),
  ).toBeFocused();
  const completed = page.locator('details').filter({
    has: page.locator('summary').getByText('Completed', { exact: false }),
  });
  await expect(completed).not.toHaveAttribute('open');
  await completed.locator('summary').press('Enter');
  await expect(completed).toHaveAttribute('open', '');
  await completed.locator('summary').press('Enter');
  await expect(completed).not.toHaveAttribute('open');
  await page.getByRole('searchbox', { name: 'Search tasks' }).fill('REVIEW');
  await expect(page.getByRole('link', { name: 'Other later' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Review undated' }).click();
  await expect(
    page.getByRole('heading', { name: 'Task details' }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole('link', { name: 'Review undated' }),
  ).toBeFocused();
  await expect(completed).not.toHaveAttribute('open');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('Completion undone.')).toBeVisible();
  expect(
    await page.locator('app-task-list a[data-task-id]').allTextContents(),
  ).toEqual(['Review past', 'Review undated']);
  await page.locator('#tasks-filter').click();
  await page
    .getByRole('menuitemradio', { name: 'Overdue', exact: true })
    .click();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(
    page.getByRole('searchbox', { name: 'Search tasks' }),
  ).toBeFocused();
  await expect(page.locator('#tasks-filter')).toHaveAccessibleName(
    /^Filter: Overdue/,
  );
  await expect(page.getByRole('link', { name: 'Review past' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Review undated' })).toHaveCount(
    0,
  );
  await page.getByRole('searchbox', { name: 'Search tasks' }).fill('unmatched');
  await expect(
    page.getByText('No tasks match your search and filter.'),
  ).toBeVisible();
});

test('confirmed deletion offers one Undo and restoration preserves the task route after reload', async ({
  page,
}) => {
  await page.goto('/tasks');
  await addTask(page, 'Keep identity');
  const title = page.getByRole('link', { name: 'Keep identity' });
  const href = await title.getAttribute('href');
  await (await taskRowAction(page, 'Delete', 'Keep identity')).click();
  const dialog = page.getByRole('dialog', { name: 'Delete task' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Delete task' }).click();
  await expect(title).toHaveCount(0);
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeFocused();
  await undo.press('Enter');
  await expect(page.getByText('Task restored.')).toBeVisible();
  await expect(title).toBeFocused();
  await expect(undo).toHaveCount(0);
  await page.reload();
  await expect(title).toHaveAttribute('href', href!);
});

test('a minimal property draft can be recovered without relying on native date controls', async ({
  page,
}) => {
  await page.goto('/tasks');
  await expect(
    page.getByText('Add a task to start planning your work.'),
  ).toBeVisible();
  await addTask(page, 'Seeded recovery task');
  const task = page.getByRole('link', {
    name: 'Seeded recovery task',
    exact: true,
  });
  const href = await task.getAttribute('href');
  if (!href) throw new Error('Task details URL is unavailable');
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'tasks')
        throw new DOMException(
          'Synthetic task write failure',
          'QuotaExceededError',
        );
      return put.call(this, value, key);
    };
  });
  await page.goto(href);
  await page
    .getByRole('button', { name: 'Edit priority', exact: true })
    .click();
  await page
    .getByRole('combobox', { name: 'Priority', exact: true })
    .selectOption('high');
  await expect(
    page.getByText('Draft kept on this device.', { exact: true }),
  ).toBeVisible();
  await page.reload();
  const recovery = page.getByRole('region', {
    name: /Recover draft.*Priority/,
  });
  await expect(recovery.getByText(/Uncommitted value.*High/)).toBeVisible();
  await recovery.getByRole('button', { name: 'Restore draft' }).click();
  await expect(
    page.getByRole('combobox', { name: 'Priority', exact: true }),
  ).toHaveValue('high');
  await expect(page.getByText('Priority saved.', { exact: true })).toHaveCount(
    0,
  );
});
test('Overview opens future Tasks Details and returns keyboard focus to the originating row', async ({
  page,
  isMobile,
}) => {
  await page.goto('/tasks');
  await addTask(page, 'Future review', '2035-04-23');
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Overview' })
    .click();
  const title = page.getByRole('link', { name: 'Future review', exact: true });
  const href = await title.getAttribute('href');
  await title.click();
  await expect(page).toHaveURL(new RegExp(href + '$'));
  if (isMobile)
    await page.getByRole('button', { name: 'Back to Overview' }).click();
  else await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/overview$/);
  await expect(title).toBeFocused();
});
test('deletion in a peer tab detaches a running Focus session and Undo does not reattach it', async ({
  page,
  context,
}) => {
  await page.goto('/tasks');
  await addTask(page, 'Task with running Focus');
  await page.getByRole('link', { name: 'Task with running Focus' }).click();
  await page.getByRole('link', { name: 'Focus on this task' }).click();
  const taskPicker = page.getByLabel('Task (optional)');
  await expect(taskPicker.locator('option:checked')).toHaveText(
    'Task with running Focus',
  );
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Pause', exact: true }),
  ).toBeVisible();

  const peer = await context.newPage();
  await peer.goto('/tasks');
  await (
    await taskRowAction(peer, 'Delete', 'Task with running Focus')
  ).click();
  await peer
    .getByRole('dialog', { name: 'Delete task' })
    .getByRole('button', { name: 'Delete task' })
    .click();
  await expect(peer.getByText('Task deleted.')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Pause', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel('Current task (optional)').locator('option:checked'),
  ).toHaveText('No task');
  await peer.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(peer.getByText('Task restored.')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Pause', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel('Current task (optional)').locator('option:checked'),
  ).toHaveText('No task');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Resume', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Resume', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel('Current task (optional)').locator('option:checked'),
  ).toHaveText('No task');
});

test('Arabic Tasks search and groups fit the narrow viewport', async ({
  page,
  isMobile,
}, testInfo) => {
  const width = isMobile ? 320 : 390;
  await page.setViewportSize({ width, height: 810 });
  await page.addInitScript(
    (appearance) => {
      localStorage.setItem(
        'doop.preferences',
        JSON.stringify({ language: 'ar', appearance }),
      );
    },
    isMobile ? 'dark' : 'light',
  );
  await page.goto('/tasks');
  const add = 'إضافة مهمة';
  await page.getByRole('button', { name: add, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: add });
  await dialog.getByLabel('عنوان المهمة').fill('مراجعة Sprint');
  await dialog.getByRole('button', { name: 'إضافة مهمة' }).click();
  await expect(dialog).toBeHidden();
  const search = page.getByRole('searchbox', { name: 'البحث في المهام' });
  await search.pressSequentially('sprint');
  await expect(search).toHaveValue('sprint');
  await expect(page.getByRole('link', { name: 'مراجعة Sprint' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page
    .locator('summary')
    .filter({ hasText: 'بدون تاريخ استحقاق' })
    .press('Enter');
  await expect(page.getByRole('link', { name: 'مراجعة Sprint' })).toBeHidden();
  await page
    .locator('summary')
    .filter({ hasText: 'بدون تاريخ استحقاق' })
    .press('Enter');
  const clear = page.getByRole('button', { name: 'مسح البحث' });
  await clear.press('Enter');
  await expect(search).toBeFocused();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(width);
  await page.screenshot({ path: testInfo.outputPath('workflow-rtl.png') });
});

test('manual and automatic sorts are available in the development Tasks route', async ({
  page,
}) => {
  await page.goto('/tasks');
  const sort = page.locator('#tasks-sort');
  await expect(sort).toBeVisible();
  await sort.press('ArrowDown');
  const choices = page.getByRole('menuitemradio');
  await expect(choices).toHaveText([
    'Due date',
    'Priority',
    'Recently created',
    'Manual',
  ]);
  await expect(choices.first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(choices.last()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sort).toBeFocused();
  await sort.click();
  await page.getByRole('menuitemradio', { name: /^Manual/ }).click();
  await page.reload();
  await expect(sort).toHaveAccessibleName('Sort: Manual');
});
