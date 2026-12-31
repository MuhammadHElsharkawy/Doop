import { expect, test } from '@playwright/test';

// The engines return CSS geometry as floating point (for example 43.999996px).
const minimumTarget = 44 - 0.001;

for (const [width, appearance, language] of [
  [320, 'light', 'en'],
  [320, 'dark', 'ar'],
  [390, 'light', 'ar'],
  [390, 'dark', 'en'],
] as const) {
  test(
    'mobile row and Details actions ' + [width, appearance, language].join(' '),
    async ({ page, hasTouch }, testInfo) => {
      await page.setViewportSize({ width, height: 820 });
      await page.addInitScript(
        (preferences) => {
          localStorage.setItem('doop.preferences', JSON.stringify(preferences));
        },
        { appearance, language },
      );
      const ar = language === 'ar';
      const title = (ar ? 'مراجعة ' : 'Review ') + 'UnbrokenSprint'.repeat(6);
      const add = ar ? 'إضافة مهمة' : 'Add task';
      await page.goto('/tasks');
      await page.getByRole('button', { name: add, exact: true }).click();
      const form = page.getByRole('dialog', { name: add });
      await form.getByLabel(ar ? 'عنوان المهمة' : 'Task title').fill(title);
      await form.getByRole('button', { name: add }).click();

      const link = page.getByRole('link', { name: title, exact: true });
      await expect(page.locator('.task-row-actions,.task-more')).toHaveCount(0);
      const panel = page.locator('app-task-details');
      const complete = page.getByRole('button', {
        name: (ar ? 'وضع علامة مكتملة' : 'Mark complete') + ' · ' + title,
        exact: true,
      });
      const edit = panel.getByRole('button', {
        name: ar ? 'تعديل' : 'Edit',
        exact: true,
      });
      const remove = panel.getByRole('button', {
        name: ar ? 'حذف' : 'Delete',
        exact: true,
      });
      await expect(link).toBeVisible();
      await expect(edit).toBeHidden();
      await expect(remove).toBeHidden();
      for (const target of [link, complete]) {
        const bounds = await target.boundingBox();
        expect(bounds?.width).toBeGreaterThanOrEqual(minimumTarget);
        expect(bounds?.height).toBeGreaterThanOrEqual(minimumTarget);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await expect(page.locator('html')).toHaveAttribute(
        'dir',
        ar ? 'rtl' : 'ltr',
      );
      await expect(page.locator('html')).toHaveAttribute(
        'data-appearance',
        appearance,
      );

      await page.screenshot({
        path: testInfo.outputPath('mobile-task-row.png'),
      });

      await link.press('Enter');
      await expect(
        panel.getByRole('heading', { name: title, exact: true }),
      ).toBeVisible();
      await edit.focus();
      await expect(edit).toBeFocused();
      await edit.press('Tab');
      await expect(remove).toBeFocused();
      await remove.evaluate((element) =>
        element.scrollIntoView({ block: 'center', behavior: 'instant' }),
      );
      const bounds = await remove.boundingBox();
      expect(bounds?.height).toBeGreaterThanOrEqual(minimumTarget);
      expect(bounds?.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      const dock = await page.locator('#primary-navigation').boundingBox();
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(dock!.y);
      for (const action of [edit, remove]) {
        const contrast = await action.evaluate((button) => {
          const luminance = (color: string) => {
            const channels = color
              .match(/[\d.]+/g)!
              .slice(0, 3)
              .map((raw) => {
                const value = Number(raw) / 255;
                return value <= 0.04045
                  ? value / 12.92
                  : ((value + 0.055) / 1.055) ** 2.4;
              });
            return (
              0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
            );
          };
          const foreground = luminance(getComputedStyle(button).color);
          const background = luminance(
            getComputedStyle(button).backgroundColor,
          );
          return (
            (Math.max(foreground, background) + 0.05) /
            (Math.min(foreground, background) + 0.05)
          );
        });
        expect(contrast).toBeGreaterThanOrEqual(4.5);
      }
      await page.screenshot({
        path: testInfo.outputPath('mobile-task-actions.png'),
      });
      const back = panel.getByRole('button', {
        name: ar ? 'العودة إلى المهام' : 'Back to Tasks',
        exact: true,
      });
      await back.click();
      await expect(link).toBeFocused();
      const chevron = page.locator('.details-chevron');
      const icon = await chevron.boundingBox();
      if (!icon) throw new Error('Missing details arrow');
      if (hasTouch) await page.touchscreen.tap(icon.x + 8, icon.y + 8);
      else await page.mouse.click(icon.x + 8, icon.y + 8);
      await expect(edit).toBeVisible();
      await edit.press('Enter');
      const editor = page.getByRole('dialog', {
        name: ar ? 'تعديل المهمة' : 'Edit task',
      });
      await expect(
        editor.getByLabel(ar ? 'عنوان المهمة' : 'Task title'),
      ).toBeFocused();
      await editor
        .getByRole('button', { name: ar ? 'إلغاء' : 'Cancel', exact: true })
        .click();
      await expect(link).toBeFocused();
      await link.press('Enter');
      await remove.press('Enter');
      const confirm = page.getByRole('dialog', {
        name: ar ? 'حذف المهمة' : 'Delete task',
      });
      await expect(
        confirm.getByRole('button', {
          name: ar ? 'إلغاء' : 'Cancel',
          exact: true,
        }),
      ).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(link).toBeFocused();
      await expect(link).toBeVisible();

      await link.press('Enter');
      await expect(page).toHaveURL(/\/tasks\/[^/]+$/);
      await page
        .getByRole('button', {
          name: ar ? 'العودة إلى المهام' : 'Back to Tasks',
          exact: true,
        })
        .click();
      await expect(link).toBeFocused();
      await expect(complete).toBeVisible();
      await complete.press('Enter');
      await expect(page).toHaveURL(/\/tasks$/);
      const undo = page.getByRole('button', {
        name: ar ? 'تراجع' : 'Undo',
        exact: true,
      });
      await expect(undo).toBeFocused();
      await expect(
        page
          .getByRole('status')
          .filter({ hasText: ar ? 'اكتملت المهمة.' : 'Task completed.' }),
      ).toBeVisible();
      await undo.press('Enter');
      await expect(link).toBeFocused();
      await expect(complete).toBeVisible();
    },
  );
}
test('a short task title still has a full-size mobile Details target', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 820 });
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Add task' });
  await form.getByLabel('Task title').fill('A');
  await form.getByRole('button', { name: 'Add task' }).click();
  const title = page.getByRole('link', { name: 'A', exact: true });
  await expect(title).toBeVisible();
  const bounds = await title.boundingBox();
  expect(bounds?.width).toBeGreaterThanOrEqual(minimumTarget);
  expect(bounds?.height).toBeGreaterThanOrEqual(minimumTarget);
});
