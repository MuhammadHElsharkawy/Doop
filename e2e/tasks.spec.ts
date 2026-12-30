import { expect, test } from '@playwright/test';
import { readNativeTasks } from './task-native';
import {
  overviewActions,
  taskRowAction,
  taskRowInvoker,
} from './shell-actions';

test('creates from Overview, completes and undoes, and manages the same task from Tasks', async ({
  page,
}) => {
  await page.goto('/');
  const add = overviewActions(page);
  await add.press('Enter');
  const newTask = page.getByRole('button', { name: 'New Task' });
  await expect(newTask).toBeEnabled();
  await newTask.press('Enter');
  const create = page.getByRole('dialog', { name: 'Add task' });
  const title = create.getByLabel('Task title');
  await expect(title).toBeFocused();
  await expect(create.getByRole('radio', { name: 'Medium' })).toBeChecked();
  await title.fill('   ');
  await create.getByRole('button', { name: 'Add task' }).click();
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(title).toBeFocused();
  await title.fill('Read project notes');
  await create.getByLabel('Due date').fill('2000-01-02');
  await create.getByRole('button', { name: 'Add task' }).click();
  await expect(create).toBeHidden();
  await expect(add).toBeFocused();
  await expect(page).toHaveURL(/\/overview$/);
  const preview = page.getByRole('region', { name: 'Today’s Tasks' });
  await expect(
    preview.getByRole('heading', { name: 'Read project notes' }),
  ).toBeVisible();
  await expect(
    preview.getByRole('button', { name: /^(Edit|Delete)/ }),
  ).toHaveCount(0);

  await preview.getByRole('button', { name: /Mark complete/ }).press('Space');
  await expect(
    preview.getByRole('heading', { name: 'Read project notes' }),
  ).toBeHidden();
  const undo = preview.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeFocused();
  await undo.press('Enter');
  await expect(
    preview.getByRole('heading', { name: 'Read project notes' }),
  ).toBeVisible();
  const summary = page.getByRole('region', { name: 'Daily Summary' });
  await expect(summary.locator('dd').first()).toHaveText('0 of 1');

  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Tasks', exact: true })
    .click();
  await expect(page).toHaveURL(/\/tasks$/);
  const editTrigger = await taskRowAction(page, 'Edit', 'Read project notes');
  await editTrigger.click();
  const edit = page.getByRole('dialog', { name: 'Edit task' });
  await expect(edit.getByLabel('Due date')).toHaveValue('2000-01-02');
  await edit.getByLabel('Priority').selectOption('high');
  await edit.getByLabel('Expected focus sessions').fill('3');
  await edit.getByLabel('Task title').fill('Read project brief');
  await edit.getByRole('button', { name: 'Save task' }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByText('0 of 3 focus sessions')).toBeVisible();
  await expect(
    await taskRowInvoker(page, 'Edit', 'Read project brief'),
  ).toBeFocused();

  await page.locator('#tasks-filter').click();
  await page
    .getByRole('menuitemradio', { name: 'Overdue', exact: true })
    .click();
  await page.locator('#tasks-sort').click();
  await page.getByRole('menuitemradio', { name: /^Priority/ }).click();
  await page.reload();
  await expect(page.locator('#tasks-filter')).toHaveAccessibleName(
    /^Filter: Overdue/,
  );
  await expect(page.locator('#tasks-sort')).toHaveAccessibleName(
    'Sort: Priority',
  );
  await expect(page.locator('time')).toHaveAttribute('datetime', '2000-01-02');
  await page
    .getByRole('button', { name: 'Mark complete · Read project brief' })
    .click();
  await expect(page.getByText('No tasks match this filter.')).toBeVisible();
  await page.locator('#tasks-filter').click();
  await page
    .getByRole('menuitemradio', { name: 'Completed', exact: true })
    .click();
  await page.locator('[data-group="completed"] summary').click();
  await page
    .getByRole('button', { name: 'Reopen · Read project brief' })
    .click();
  await page.locator('#tasks-filter').click();
  await page.getByRole('menuitemradio', { name: 'All', exact: true }).click();

  const remove = await taskRowAction(page, 'Delete', 'Read project brief');
  await remove.click();
  const confirmation = page.getByRole('dialog', { name: 'Delete task' });
  await expect(
    confirmation.getByRole('button', { name: 'Cancel' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeHidden();
  await expect(
    await taskRowInvoker(page, 'Delete', 'Read project brief'),
  ).toBeFocused();
  await (await taskRowAction(page, 'Delete', 'Read project brief')).click();
  await confirmation.getByRole('button', { name: 'Delete task' }).click();
  await expect(page.getByText('Task deleted.')).toBeVisible();
  await page.reload();
  await expect(
    page.getByText('Add a task to start planning your work.'),
  ).toBeVisible();

  const storedTasks = await readNativeTasks(page);
  expect(storedTasks).toHaveLength(1);
  expect(storedTasks[0].deletedAt).toEqual(expect.any(String));
});

test('keeps a draft after a failed write and saves it on retry', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add;
    let failed = false;
    IDBObjectStore.prototype.add = function (value, key) {
      if (this.name === 'tasks' && !failed) {
        failed = true;
        throw new DOMException('Storage full', 'QuotaExceededError');
      }
      return add.call(this, value, key);
    };
  });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Add task' }).click();
  const form = page.getByRole('dialog', { name: 'Add task' });
  await form.getByLabel('Task title').fill('Keep the draft');
  await form.getByRole('button', { name: 'Add task' }).click();
  await expect(form.getByRole('alert')).toContainText(
    'Your changes are still here',
  );
  await expect(form.getByLabel('Task title')).toHaveValue('Keep the draft');
  await form.getByRole('button', { name: 'Add task' }).click();
  await expect(form).toBeHidden();
  await expect(
    page.getByRole('heading', { name: 'Keep the draft' }),
  ).toBeVisible();
});

test('uses the Arabic RTL form and displays the same saved calendar day', async ({
  page,
  isMobile,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'doop.preferences',
      JSON.stringify({
        appearance: 'system',
        theme: 'emerald',
        language: 'ar',
      }),
    );
  });
  await page.goto('/overview');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await overviewActions(page).click();
  await page.getByRole('button', { name: 'مهمة جديدة' }).click();
  const dialog = page.getByRole('dialog', { name: 'إضافة مهمة' });
  await expect(dialog.getByLabel('عنوان المهمة')).toBeFocused();
  if (isMobile) {
    await expect
      .poll(async () => {
        const box = await dialog.boundingBox();
        return box && Math.round(box.y + box.height);
      })
      .toBe(page.viewportSize()?.height);
  }
  await dialog.getByLabel('عنوان المهمة').fill('مراجعة الدرس');
  await dialog.getByLabel('تاريخ الاستحقاق').fill('2000-01-02');
  await dialog.getByRole('button', { name: 'إضافة مهمة' }).click();
  await expect(page.getByText('مراجعة الدرس', { exact: true })).toBeVisible();
  const today = page.getByRole('region', { name: 'مهام اليوم' });
  await expect(today.locator('time')).toHaveAttribute('datetime', '2000-01-02');
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.goto('/tasks');
  await (await taskRowAction(page, 'تعديل', 'مراجعة الدرس')).click();
  const edit = page.getByRole('dialog', { name: 'تعديل المهمة' });
  await edit.getByLabel('جلسات التركيز المتوقعة').fill('٢');
  await edit.getByRole('button', { name: 'حفظ المهمة' }).click();
  await expect(edit).toBeHidden();
  await (await taskRowAction(page, 'تعديل', 'مراجعة الدرس')).click();
  await expect(edit.getByLabel('جلسات التركيز المتوقعة')).toHaveValue('2');
});
