import { taskRowAction } from './shell-actions';
import { expect, test, type Page } from '@playwright/test';

const original = 'Draft recovery rehearsal';
const panel = (page: Page) => page.locator('app-task-details');
const title = (page: Page) =>
  panel(page).getByRole('textbox', { name: 'Task title', exact: true });
const action = (page: Page, name: string) =>
  panel(page).getByRole('button', { name, exact: true });

async function createTask(page: Page, arabic = false) {
  await page.goto('/tasks');
  const add = arabic ? 'إضافة مهمة' : 'Add task';
  await page.getByRole('button', { name: add, exact: true }).click();
  const form = page.getByRole('dialog', { name: add });
  await form.getByLabel(arabic ? 'عنوان المهمة' : 'Task title').fill(original);
  await form.getByRole('button', { name: add }).click();
  const link = page.getByRole('link', { name: original });
  const url = await link.getAttribute('href');
  await link.click();
  await expect(panel(page).locator('.detail-title')).toHaveText(original);
  return url!;
}

async function holdDebounce(page: Page) {
  await page.evaluate(() => {
    window.setTimeout = new Proxy(window.setTimeout, {
      apply(target, receiver, args) {
        if (args[1] === 350) args[1] = 60_000;
        return Reflect.apply(target, receiver, args);
      },
    });
  });
}

async function keepDraft(page: Page, text: string) {
  await action(page, 'Edit task title').click();
  await title(page).fill(text);
  await expect(
    panel(page).getByText('Title draft kept on this device.'),
  ).toBeVisible();
}

async function failDraftOperations(page: Page) {
  await page.addInitScript(() => {
    const blocked = { checkpoint: false, deletion: false, holdTask: false };
    Object.assign(window, { draftFailure: blocked });
    const put = IDBObjectStore.prototype.put;
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.put = function (value, key) {
      if (
        blocked.checkpoint &&
        this.name === 'deviceLocal' &&
        value?.kind === 'title-draft'
      )
        throw new DOMException(
          'Injected checkpoint failure',
          'QuotaExceededError',
        );
      const request = put.call(this, value, key);
      if (blocked.holdTask && this.name === 'tasks') {
        const metadata = this.transaction.objectStore('control');
        const keepAlive = () => {
          if (blocked.holdTask) metadata.get('head').onsuccess = keepAlive;
        };
        keepAlive();
      }
      return request;
    };
    IDBObjectStore.prototype.delete = function (key) {
      if (
        blocked.deletion &&
        this.name === 'deviceLocal' &&
        typeof key === 'string' &&
        key.startsWith('draft:task:title:')
      )
        throw new DOMException(
          'Injected discard failure',
          'QuotaExceededError',
        );
      return remove.call(this, key);
    };
  });
}

declare global {
  interface Window {
    draftFailure: { checkpoint: boolean; deletion: boolean; holdTask: boolean };
  }
}

test('refresh recovers a checkpoint before debounce, and Restore waits for confirmation', async ({
  page,
}) => {
  await createTask(page);
  await holdDebounce(page);
  await keepDraft(page, 'Recovered after refresh');
  await expect(
    panel(page).getByText('Title saved.', { exact: true }),
  ).toHaveCount(0);
  await expect(panel(page).locator('.detail-title')).toHaveText(original);
  page.on('dialog', async (dialog) => await dialog.accept());
  await page.reload();
  await expect(
    panel(page).getByRole('heading', { name: 'Recover title draft' }),
  ).toBeVisible();
  await action(page, 'Restore draft').press('Enter');
  await expect(title(page)).toBeFocused();
  await expect(title(page)).toHaveValue('Recovered after refresh');
  await title(page).press('Tab');
  await expect(action(page, 'Apply title')).toBeVisible();
  await expect(panel(page).locator('.detail-title')).toHaveText(original);
  await action(page, 'Apply title').click();
  await expect(
    panel(page).getByText('Title saved.', { exact: true }),
  ).toBeVisible();
  await expect(panel(page).locator('.detail-title')).toHaveText(
    'Recovered after refresh',
  );
  await page.reload();
  await expect(
    panel(page).getByRole('heading', { name: 'Recover title draft' }),
  ).toHaveCount(0);
  await expect(panel(page).locator('.detail-title')).toHaveText(
    'Recovered after refresh',
  );
});

test('a closed tab leaves a draft which only a confirmed Discard removes', async ({
  page,
  context,
}) => {
  const url = await createTask(page);
  await holdDebounce(page);
  await keepDraft(page, 'Recovered after tab close');
  await page.close();
  const next = await context.newPage();
  await failDraftOperations(next);
  await next.goto(url);
  await expect(
    panel(next).getByText(/Recovered after tab close/),
  ).toBeVisible();
  await next.evaluate(() => {
    window.draftFailure.deletion = true;
  });
  await action(next, 'Discard draft').click();
  await expect(
    panel(next)
      .getByRole('alert')
      .filter({ hasText: 'Couldn’t complete title draft recovery' }),
  ).toBeVisible();
  await expect(panel(next).getByText('Title draft discarded.')).toHaveCount(0);
  await next.evaluate(() => {
    window.draftFailure.deletion = false;
  });
  await action(next, 'Discard draft').click();
  await expect(panel(next).getByText('Title draft discarded.')).toBeVisible();
  await expect(action(next, 'Edit task title')).toBeFocused();
  await next.reload();
  await expect(action(next, 'Restore draft')).toHaveCount(0);
  await expect(panel(next).locator('.detail-title')).toHaveText(original);
});

test('a quota failure distinguishes a memory-only title and supports checkpoint retry', async ({
  page,
}) => {
  await failDraftOperations(page);
  await createTask(page);
  await holdDebounce(page);
  await page.evaluate(() => {
    window.draftFailure.checkpoint = true;
  });
  await action(page, 'Edit task title').click();
  await title(page).fill('A title with no checkpoint');
  await expect(
    panel(page)
      .getByRole('alert')
      .filter({ hasText: 'latest title could not be kept' }),
  ).toBeVisible();
  await expect(
    panel(page).getByText('Title draft kept on this device.'),
  ).toHaveCount(0);
  await title(page).press('Enter');
  await expect(
    panel(page).getByText('Title saved.', { exact: true }),
  ).toHaveCount(0);
  await expect(panel(page).locator('.detail-title')).toHaveText(original);
  await page.evaluate(() => {
    window.draftFailure.checkpoint = false;
  });
  await action(page, 'Retry keeping draft').click();
  await expect(
    panel(page).getByText('Title draft kept on this device.'),
  ).toBeVisible();
  await expect(panel(page).locator('.detail-title')).toHaveText(original);
  await action(page, 'Retry title').click();
  await expect(panel(page).locator('.detail-title')).toHaveText(
    'A title with no checkpoint',
  );
});

test('a peer title is preserved until the conflicting draft is explicitly reviewed and applied', async ({
  page,
  context,
}) => {
  const url = await createTask(page);
  await holdDebounce(page);
  await keepDraft(page, 'Local conflicting title');
  await page.close();
  const peer = await context.newPage();
  await peer.goto('/tasks');
  await (await taskRowAction(peer, 'Edit', original)).click();
  const form = peer.getByRole('dialog', { name: 'Edit task' });
  await form.getByLabel('Task title').fill('Newer committed title');
  await form.getByRole('button', { name: 'Save task' }).click();
  await expect(form).toBeHidden();
  await peer.goto(url);
  await expect(
    panel(peer).getByText(/saved title changed since this draft/),
  ).toBeVisible();
  await expect(panel(peer).getByText(/Local conflicting title/)).toBeVisible();
  await action(peer, 'Restore for review').click();
  await expect(title(peer)).toHaveValue('Local conflicting title');
  await expect(panel(peer).locator('.detail-title')).toHaveText(
    'Newer committed title',
  );
  await action(peer, 'Apply title').click();
  await expect(panel(peer).locator('.detail-title')).toHaveText(
    'Local conflicting title',
  );
});

test('renderer crash retains the verified checkpoint', async ({
  page,
  context,
  browserName,
  isMobile,
}) => {
  test.skip(
    browserName !== 'chromium' || isMobile,
    'Chromium desktop renderer crash fixture',
  );
  const url = await createTask(page);
  await holdDebounce(page);
  await keepDraft(page, 'Checkpoint before renderer crash');
  const session = await context.newCDPSession(page);
  const crashed = page.waitForEvent('crash');
  void session.send('Page.crash').catch(() => undefined);
  await crashed;
  const replacement = await context.newPage();
  await replacement.goto(url);
  await expect(
    panel(replacement).getByText(/Checkpoint before renderer crash/),
  ).toBeVisible();
  await expect(panel(replacement).locator('.detail-title')).toHaveText(
    original,
  );
});

test('newer unconfirmed title survives cleanup of an earlier successful save', async ({
  page,
}) => {
  await failDraftOperations(page);
  await createTask(page);
  await holdDebounce(page);
  await page.evaluate(() => {
    window.draftFailure.holdTask = true;
  });
  await keepDraft(page, 'Earlier title in flight');
  await title(page).press('Enter');
  await expect(panel(page).getByText('Saving title…')).toBeVisible();
  await title(page).fill('Newer unconfirmed title');
  await page.evaluate(() => {
    window.draftFailure.holdTask = false;
  });
  await expect(panel(page).locator('.detail-title')).toHaveText(
    'Earlier title in flight',
  );
  await expect(
    panel(page).getByText('Title draft kept on this device.'),
  ).toBeVisible();
  page.on('dialog', async (dialog) => await dialog.accept());
  await page.reload();
  await expect(panel(page).getByText(/Newer unconfirmed title/)).toBeVisible();
  await expect(panel(page).locator('.detail-title')).toHaveText(
    'Earlier title in flight',
  );
});

for (const [width, appearance] of [
  [390, 'light'],
  [320, 'dark'],
] as const) {
  test(
    'Arabic title draft review fits ' + width + 'px in ' + appearance,
    async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 820 });
      await page.addInitScript((appearance) => {
        localStorage.setItem(
          'doop.preferences',
          JSON.stringify({ appearance, language: 'ar' }),
        );
      }, appearance);
      await createTask(page, true);
      await holdDebounce(page);
      await action(page, 'تعديل عنوان المهمة').press('Enter');
      const input = panel(page).getByRole('textbox', { name: 'عنوان المهمة' });
      const mixed = 'مسودة Sprint ' + 'long-title'.repeat(9);
      await input.fill(mixed);
      await expect(
        panel(page).getByText('حُفظت مسودة العنوان على هذا الجهاز.'),
      ).toBeVisible();
      page.on('dialog', async (dialog) => await dialog.accept());
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('html')).toHaveAttribute(
        'data-appearance',
        appearance,
      );
      await expect(
        panel(page).getByRole('heading', { name: 'استعادة مسودة العنوان' }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath('recovery.png') });
      await action(page, 'استعادة المسودة').press('Enter');
      await expect(input).toBeFocused();
      await expect(input).toHaveValue(mixed);
    },
  );
}
