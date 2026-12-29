import { taskRowAction } from './shell-actions';
import { expect, test, type Page } from '@playwright/test';
import { overviewActions } from './shell-actions';

async function createFromTasks(page: Page, title: string) {
  await page.getByRole('button', { name: 'Add task' }).click();
  const form = page.getByRole('dialog', { name: 'Add task' });
  await form.getByLabel('Task title').fill(title);
  await form.getByRole('button', { name: 'Add task' }).click();
  await expect(form).toBeHidden();
  return page.getByRole('link', { name: title, exact: true });
}

test('creates one task with supported optional fields after validation and duplicate submit', async ({
  page,
}) => {
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Add task' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add task' });
  const title = dialog.getByLabel('Task title');
  await dialog.getByLabel('Due date').fill('2030-02-03');
  await dialog.getByRole('radio', { name: 'High' }).check();
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(title).toBeFocused();
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByLabel('Due date')).toHaveValue('2030-02-03');
  await expect(dialog.getByRole('radio', { name: 'High' })).toBeChecked();
  await title.fill('One committed task');
  await dialog.locator('form').evaluate((form: HTMLFormElement) => {
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').getByText('Task saved.')).toBeVisible();
  await page.reload();
  const link = page.getByRole('link', {
    name: 'One committed task',
    exact: true,
  });
  await expect(link).toHaveCount(1);
  await link.click();
  const details = page.locator('app-task-details');
  await expect(details.getByText('High', { exact: true })).toBeVisible();
  await expect(details.locator('time')).toHaveAttribute(
    'datetime',
    '2030-02-03',
  );
});

test('details supports deep links, Back and Forward, missing and deleted rows, and Focus preselection', async ({
  page,
  isMobile,
}) => {
  await page.goto('/tasks');
  const link = await createFromTasks(page, 'Follow the task');
  const url = await link.getAttribute('href');
  expect(url).toMatch(/^\/tasks\/[^/]+$/);
  await page.locator('#tasks-filter').click();
  await page
    .getByRole('menuitemradio', { name: 'Pending', exact: true })
    .click();
  await page.locator('#tasks-sort').click();
  await page.getByRole('menuitemradio', { name: /^Priority/ }).click();
  await link.press('Enter');
  const details = page.locator('app-task-details');
  const heading = details.getByRole('heading', {
    name: 'Task details',
    exact: true,
  });
  await expect(heading).toBeFocused();
  await expect(
    details.getByRole('heading', { name: 'Follow the task' }),
  ).toBeVisible();
  if (isMobile) {
    await expect(
      details.getByRole('region', { name: 'Task details' }),
    ).toBeVisible();
    await expect(page.locator('#tasks-filter')).toBeHidden();
  } else {
    await expect(
      page.getByRole('dialog', { name: 'Task details' }),
    ).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(details.getByRole('button', { name: 'Close' })).toBeFocused();
  }
  await page.goBack();
  await expect(link).toBeFocused();
  await expect(page.locator('#tasks-filter')).toHaveAccessibleName(
    /^Filter: Pending/,
  );
  await expect(page.locator('#tasks-sort')).toHaveAccessibleName(
    'Sort: Priority',
  );
  await page.goForward();
  await expect(heading).toBeFocused();
  if (isMobile)
    await details.getByRole('button', { name: 'Back to Tasks' }).click();
  else await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(link).toBeFocused();

  await page.goto(url!);
  await expect(
    details.getByRole('heading', { name: 'Follow the task' }),
  ).toBeVisible();
  await details.getByRole('link', { name: 'Focus on this task' }).click();
  await expect(
    page.getByLabel('Task (optional)').locator('option:checked'),
  ).toHaveText('Follow the task');
  await expect(
    page.getByRole('button', { name: 'Start', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Pause', exact: true }),
  ).toHaveCount(0);

  await page.goto('/tasks/unknown-task');
  await expect(
    details.getByText('This task is unavailable. It may have been deleted.'),
  ).toBeVisible();
  await details
    .getByRole('button', { name: isMobile ? 'Back to Tasks' : 'Close' })
    .click();
  await expect(page).toHaveURL(/\/tasks$/);
  await (await taskRowAction(page, 'Delete', 'Follow the task')).click();
  await page
    .getByRole('dialog', { name: 'Delete task' })
    .getByRole('button', { name: 'Delete task' })
    .click();
  await expect(page.getByText('Task deleted.')).toBeVisible();
  await page.goto(url!);
  await expect(
    details.getByText('This task is unavailable. It may have been deleted.'),
  ).toBeVisible();
});

test('restores a scrolled list after closing addressable details', async ({
  page,
  isMobile,
}) => {
  await page.goto('/tasks');
  await expect(page.getByRole('button', { name: 'Add task' })).toBeEnabled();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('doop-development-v6', 6);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const tx = db.transaction('tasks', 'readwrite');
      const at = '2026-12-11T12:00:00.000Z';
      for (let i = 0; i < 32; i++) {
        const suffix = String(i).padStart(2, '0');
        const value = {
          id: 'scroll-' + suffix,
          title: 'Scroll ' + suffix,
          priority: 'medium',
          status: 'pending',
          dueDate: null,
          expectedSessions: null,
          completedAt: null,
          deletedAt: null,
          createdAt: at,
          updatedAt: at,
        };
        tx.objectStore('tasks').add({ ids: [value.id], value }, value.id);
      }
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
  await page.reload();
  const link = page.getByRole('link', { name: 'Scroll 25', exact: true });
  await link.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const scroll = await page.evaluate(() => window.scrollY);
  expect(scroll).toBeGreaterThan(0);
  await link.press('Enter');
  const details = page.locator('app-task-details');
  await expect(
    details.getByRole('heading', { name: 'Scroll 25' }),
  ).toBeVisible();
  await details
    .getByRole('button', { name: isMobile ? 'Back to Tasks' : 'Close' })
    .click();
  await expect(link).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
});

for (const [lang, appearance, width] of [
  ['en', 'light', 1280],
  ['ar', 'dark', 1280],
  ['en', 'dark', 390],
  ['ar', 'light', 390],
  ['ar', 'dark', 320],
] as const) {
  test(
    'visual Tasks foundation ' + lang + ' ' + appearance + ' ' + width,
    async ({ page, isMobile }, testInfo) => {
      test.skip(
        isMobile,
        'The visual matrix sets its own viewports in a desktop engine context',
      );
      await page.setViewportSize({ width, height: 840 });
      await page.addInitScript(
        ({ lang, appearance }) => {
          localStorage.setItem(
            'doop.preferences',
            JSON.stringify({ appearance, language: lang }),
          );
        },
        { lang, appearance },
      );
      await page.goto('/overview');
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        lang === 'ar' ? 'rtl' : 'ltr',
      );
      await expect(page.locator('html')).toHaveAttribute(
        'data-appearance',
        appearance,
      );
      await overviewActions(page).click();
      const addName = lang === 'ar' ? 'إضافة مهمة' : 'Add task';
      await page
        .getByRole('button', {
          name: lang === 'ar' ? 'مهمة جديدة' : 'New Task',
        })
        .click();
      const form = page.getByRole('dialog', { name: addName });
      await expect(form.locator('app-task-form')).toHaveCount(1);
      const date = await form.locator('#task-due-date').boundingBox();
      const sessions = await form.locator('#task-expected').boundingBox();
      expect(date).not.toBeNull();
      expect(sessions).not.toBeNull();
      expect(Math.abs(sessions!.y - date!.y)).toBeLessThan(1);
      expect(
        lang === 'ar' ? sessions!.x > date!.x : sessions!.x < date!.x,
      ).toBe(true);
      await expect(form.getByRole('radio')).toHaveCount(3);
      await expect(form.locator('details')).toHaveJSProperty('open', false);
      const titleBox = await form.locator('#task-title').boundingBox();
      const addBox = await form
        .getByRole('button', { name: addName })
        .boundingBox();
      expect(titleBox?.y).toBe(addBox?.y);
      expect(addBox?.height).toBeGreaterThanOrEqual(44);
      await form
        .locator('#task-title')
        .fill(lang === 'ar' ? 'مراجعة خطة المشروع' : 'Review the project plan');
      await form.locator('#task-due-date').fill('2027-01-03');
      await page.screenshot({ path: testInfo.outputPath('create-task.png') });
      await form.locator('button[type=submit]').click();
      await expect(form).toBeHidden();
      await page.goto('/tasks');
      const title =
        lang === 'ar' ? 'مراجعة خطة المشروع' : 'Review the project plan';
      await page.getByRole('link', { name: title, exact: true }).click();
      await expect(
        page.locator('app-task-details').getByRole('heading', { name: title }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath('task-details.png') });
    },
  );
}
