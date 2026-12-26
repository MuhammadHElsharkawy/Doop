import {
  advanceNativeGeneration,
  commitInlineDate,
  readNativeTasks,
} from './task-native';
import { taskRowAction } from './shell-actions';
import { expect, test, type Page } from '@playwright/test';

type TaskValues = { priority: string; dueDate: string | null };

declare global {
  interface Window {
    priorityTest: { hold: boolean; fail: boolean; writes: TaskValues[] };
  }
}

const title = 'Priority rehearsal';
const details = (page: Page) => page.locator('app-task-details');
const priority = (page: Page) =>
  details(page).getByRole('combobox', { name: 'Priority', exact: true });
const date = (page: Page) =>
  details(page).getByLabel('Due date', { exact: true });

async function createTask(page: Page, arabic = false) {
  const add = arabic ? 'إضافة مهمة' : 'Add task';
  await page.goto('/tasks');
  await page.getByRole('button', { name: add, exact: true }).click();
  const form = page.getByRole('dialog', { name: add });
  await form.getByLabel(arabic ? 'عنوان المهمة' : 'Task title').fill(title);
  await form.getByRole('button', { name: add }).click();
  const link = page.getByRole('link', { name: title, exact: true });
  const url = await link.getAttribute('href');
  await link.click();
  await expect(
    details(page).getByRole('heading', { name: title }),
  ).toBeVisible();
  return url!;
}

async function openPriority(page: Page) {
  await details(page)
    .getByRole('button', { name: 'Edit priority' })
    .press('Enter');
  await expect(priority(page)).toBeFocused();
}

const readTask = async (page: Page) => (await readNativeTasks(page))[0];

async function controlWrites(page: Page, mode: 'hold' | 'fail') {
  await page.addInitScript((mode) => {
    const control = {
      hold: mode === 'hold',
      fail: mode === 'fail',
      writes: [] as TaskValues[],
    };
    window.priorityTest = control;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name !== 'tasks') return put.call(this, value, key);
      control.writes.push({
        priority: value.value.priority,
        dueDate: value.value.dueDate,
      });
      if (control.fail)
        throw new DOMException('Injected quota failure', 'QuotaExceededError');
      const request = put.call(this, value, key);
      if (control.hold) {
        const metadata = this.transaction.objectStore('control');
        const keepAlive = () => {
          if (control.hold) metadata.get('head').onsuccess = keepAlive;
        };
        keepAlive();
      }
      return request;
    };
  }, mode);
}

async function requestClose(page: Page, isMobile: boolean) {
  await details(page)
    .getByRole('button', { name: isMobile ? 'Back to Tasks' : 'Close' })
    .click();
}

test('priority selector shows the committed value and saves supported choices', async ({
  page,
}) => {
  const url = await createTask(page);
  const trigger = details(page).getByRole('button', { name: 'Edit priority' });
  await expect(trigger.locator('..')).toContainText('Medium');
  await openPriority(page);
  await expect(priority(page)).toHaveValue('medium');
  await expect(priority(page).getByRole('option')).toHaveText([
    'Low',
    'Medium',
    'High',
  ]);
  await priority(page).press('End');
  await expect(priority(page)).toHaveValue('high');
  await expect(details(page).getByText('Priority saved.')).toBeVisible();
  await expect(trigger.locator('..')).toContainText('High');
  await priority(page).selectOption('low');
  await expect(trigger.locator('..')).toContainText('Low');
  await trigger.click();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(await readTask(page)).toMatchObject({ priority: 'low', title });
  await page.goto(url);
  await expect(trigger.locator('..')).toContainText('Low');
});

test('pending close waits for priority and date and only the latest queued priority commits', async ({
  page,
  isMobile,
}) => {
  await controlWrites(page, 'hold');
  await createTask(page);
  await openPriority(page);
  await priority(page).selectOption('high');
  await expect
    .poll(() => page.evaluate(() => window.priorityTest.writes))
    .toEqual([{ priority: 'high', dueDate: null }]);
  await expect(details(page).getByText('Saving priority…')).toBeVisible();
  await expect(details(page).getByText('Priority saved.')).toHaveCount(0);
  await priority(page).selectOption('medium');
  await priority(page).selectOption('low');
  await details(page).getByRole('button', { name: 'Edit due date' }).click();
  await commitInlineDate(date(page), '2030-04-05');
  await expect(details(page).getByText('Newer priority queued.')).toBeVisible();
  await expect(details(page).getByText('Newer due date queued.')).toBeVisible();
  await requestClose(page, isMobile);
  await expect(
    details(page).getByRole('button', { name: 'Leave without waiting' }),
  ).toBeVisible();
  await page.evaluate(() => {
    window.priorityTest.hold = false;
  });
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.getByRole('link', { name: title })).toBeFocused();
  expect(await page.evaluate(() => window.priorityTest.writes)).toEqual([
    { priority: 'high', dueDate: null },
    { priority: 'high', dueDate: '2030-04-05' },
    { priority: 'low', dueDate: '2030-04-05' },
  ]);
  expect(await readTask(page)).toMatchObject({
    priority: 'low',
    dueDate: '2030-04-05',
  });
  await page.goForward();
  await expect(
    details(page).getByRole('button', { name: 'Edit priority' }).locator('..'),
  ).toContainText('Low');
});

test('failed priority retains the newest intent while date saves and supports Retry and Discard', async ({
  page,
}) => {
  await controlWrites(page, 'fail');
  await createTask(page);
  await openPriority(page);
  await priority(page).selectOption('high');
  await expect(details(page).getByRole('alert')).toContainText(
    'Couldn’t save the priority',
  );
  await priority(page).selectOption('low');
  await expect(details(page).getByText('Your selection · Low')).toBeVisible();
  expect(await page.evaluate(() => window.priorityTest.writes)).toHaveLength(1);
  await page.evaluate(() => {
    window.priorityTest.fail = false;
  });
  await details(page).getByRole('button', { name: 'Edit due date' }).click();
  await commitInlineDate(date(page), '2030-03-06');
  await expect(details(page).getByText('Due date saved.')).toBeVisible();
  expect(await readTask(page)).toMatchObject({
    priority: 'medium',
    dueDate: '2030-03-06',
  });
  await details(page).getByRole('button', { name: 'Retry priority' }).click();
  await expect(details(page).getByText('Priority saved.')).toBeVisible();
  expect(await readTask(page)).toMatchObject({
    priority: 'low',
    dueDate: '2030-03-06',
  });
  await page.evaluate(() => {
    window.priorityTest.fail = true;
  });
  await priority(page).selectOption('high');
  await expect(details(page).getByRole('alert')).toContainText(
    'Couldn’t save the priority',
  );
  await details(page)
    .getByRole('button', { name: 'Discard priority change' })
    .click();
  await expect(
    details(page).getByRole('button', { name: 'Edit priority' }),
  ).toBeFocused();
  expect(await readTask(page)).toMatchObject({ priority: 'low' });
});

test('two tabs can save independent fields while a stale priority conflicts', async ({
  page,
  context,
}) => {
  const url = await createTask(page);
  const peer = await context.newPage();
  await peer.goto(url);
  await openPriority(page);
  await openPriority(peer);
  await details(page).getByRole('button', { name: 'Edit due date' }).click();
  await Promise.all([
    priority(peer).selectOption('high'),
    commitInlineDate(date(page), '2030-07-09'),
  ]);
  await expect(details(peer).getByText('Priority saved.')).toBeVisible();
  await expect(details(page).getByText('Due date saved.')).toBeVisible();
  await priority(page).selectOption('low');
  await expect(details(page).getByRole('alert')).toContainText(
    'priority changed elsewhere',
  );
  await expect(details(page).getByText('Your selection · Low')).toBeVisible();
  expect(await readTask(page)).toMatchObject({
    priority: 'high',
    dueDate: '2030-07-09',
  });
});

test('a deleted task cannot be recreated by an unsaved priority', async ({
  page,
  context,
}) => {
  await controlWrites(page, 'fail');
  await createTask(page);
  await openPriority(page);
  await priority(page).selectOption('high');
  await expect(details(page).getByRole('alert')).toContainText(
    'Couldn’t save the priority',
  );
  const peer = await context.newPage();
  await peer.goto('/tasks');
  await (await taskRowAction(peer, 'Delete', title)).click();
  await peer
    .getByRole('dialog', { name: 'Delete task' })
    .getByRole('button', { name: 'Delete task' })
    .click();
  await expect(details(page).getByRole('alert')).toContainText(
    'task was removed',
  );
  await expect(details(page).getByText('Your selection · High')).toBeVisible();
  await expect(
    details(page).getByRole('button', { name: 'Retry priority' }),
  ).toHaveCount(0);
  expect(await readTask(page)).toMatchObject({
    priority: 'medium',
    deletedAt: expect.any(String),
  });
});

test('explicit leave drops queued edits while a started write can commit', async ({
  page,
  context,
  isMobile,
}) => {
  await controlWrites(page, 'hold');
  const url = await createTask(page);
  await openPriority(page);
  await priority(page).selectOption('high');
  await expect(details(page).getByText('Saving priority…')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.priorityTest.writes.length))
    .toBe(1);
  await priority(page).selectOption('medium');
  await details(page).getByRole('button', { name: 'Edit due date' }).click();
  await commitInlineDate(date(page), '2030-10-01');
  await requestClose(page, isMobile);
  await details(page)
    .getByRole('button', { name: 'Leave without waiting' })
    .click();
  await expect(page).toHaveURL(/\/tasks$/);
  await page.evaluate(() => {
    window.priorityTest.hold = false;
  });
  expect(await readTask(page)).toMatchObject({
    priority: 'high',
    dueDate: null,
  });
  const peer = await context.newPage();
  await peer.goto(url);
  await openPriority(peer);
  await priority(peer).selectOption('low');
  await expect(details(peer).getByText('Priority saved.')).toBeVisible();
  expect(await readTask(page)).toMatchObject({
    priority: 'low',
    dueDate: null,
  });
  expect(await page.evaluate(() => window.priorityTest.writes)).toHaveLength(1);
});

test('an unannounced generation change blocks priority on the transaction boundary', async ({
  page,
}) => {
  await createTask(page);
  await openPriority(page);
  await advanceNativeGeneration(page);
  await priority(page).selectOption('high');
  await expect(details(page).getByRole('alert')).toContainText(
    'workspace changed',
  );
  expect(await readTask(page)).toMatchObject({ priority: 'medium' });
});

test('a frozen Chromium editor cannot overwrite a committed priority after resuming', async ({
  page,
  context,
  browserName,
  isMobile,
}) => {
  test.skip(
    browserName !== 'chromium' || isMobile,
    'Chromium desktop lifecycle fixture',
  );
  await page.addInitScript(() => {
    const Channel = window.BroadcastChannel;
    window.BroadcastChannel = class extends Channel {
      constructor(name: string) {
        super(name);
        if (name === 'doop-development-v6:tasks') {
          this.addEventListener('message', (event) =>
            event.stopImmediatePropagation(),
          );
        }
      }
    };
  });
  const url = await createTask(page);
  await openPriority(page);
  const lifecycle = await context.newCDPSession(page);
  await lifecycle.send('Page.setWebLifecycleState', { state: 'frozen' });
  try {
    const peer = await context.newPage();
    await peer.goto(url);
    await openPriority(peer);
    await priority(peer).selectOption('high');
    await expect(details(peer).getByText('Priority saved.')).toBeVisible();
  } finally {
    await lifecycle.send('Page.setWebLifecycleState', { state: 'active' });
    await lifecycle.detach();
  }
  await priority(page).selectOption('low');
  await expect(details(page).getByRole('alert')).toContainText(
    'priority changed elsewhere',
  );
  expect(await readTask(page)).toMatchObject({ priority: 'high' });
});

for (const [width, appearance] of [
  [390, 'light'],
  [320, 'dark'],
] as const) {
  test(
    'Arabic priority remains usable at ' + width + 'px in ' + appearance,
    async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 820 });
      await page.addInitScript((appearance) => {
        localStorage.setItem(
          'doop.preferences',
          JSON.stringify({ language: 'ar', appearance }),
        );
      }, appearance);
      await createTask(page, true);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('html')).toHaveAttribute(
        'data-appearance',
        appearance,
      );
      await details(page)
        .getByRole('button', { name: 'تعديل الأولوية' })
        .press('Enter');
      const select = details(page).getByRole('combobox', {
        name: 'الأولوية',
        exact: true,
      });
      await expect(select).toBeFocused();
      await select.selectOption('high');
      await expect(details(page).getByText('حُفظت الأولوية.')).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath('priority.png') });
    },
  );
}
