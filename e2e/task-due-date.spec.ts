import {
  advanceNativeGeneration,
  commitInlineDate,
  readNativeTasks,
} from './task-native';
import { taskRowAction } from './shell-actions';
import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'America/Los_Angeles' });

function details(page: Page) {
  return page.locator('app-task-details');
}
function picker(page: Page) {
  return details(page).getByLabel('Due date', { exact: true });
}

async function createTask(page: Page, language: 'en' | 'ar' = 'en') {
  const arabic = language === 'ar';
  const add = arabic ? 'إضافة مهمة' : 'Add task';
  await page.goto('/tasks');
  await page.getByRole('button', { name: add }).click();
  const form = page.getByRole('dialog', { name: add });
  await form
    .getByLabel(arabic ? 'عنوان المهمة' : 'Task title')
    .fill('Review the plan');
  await form
    .getByLabel(arabic ? 'تاريخ الاستحقاق' : 'Due date')
    .fill('2030-01-02');
  await form.getByRole('button', { name: add }).click();
  await expect(form).toBeHidden();
  const link = page.getByRole('link', { name: 'Review the plan', exact: true });
  const url = await link.getAttribute('href');
  await link.click();
  await expect(
    details(page).getByRole('heading', { name: 'Review the plan' }),
  ).toBeVisible();
  return url!;
}

async function openDate(page: Page) {
  await details(page)
    .getByRole('button', { name: 'Edit due date' })
    .press('Enter');
  await expect(picker(page)).toBeFocused();
}

const readTasks = readNativeTasks;

async function mockTaskWrites(page: Page, mode: 'fail' | 'hold') {
  await page.addInitScript((mode) => {
    const control = {
      fail: mode === 'fail',
      hold: mode === 'hold',
      writes: [] as (string | null)[],
    };
    Object.assign(window, { dueDateTest: control });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name !== 'tasks') return put.call(this, value, key);
      control.writes.push(value.value.dueDate);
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

declare global {
  interface Window {
    dueDateTest: { fail: boolean; hold: boolean; writes: (string | null)[] };
  }
}

test('due date displays the stored day and autosaves set, change and clear', async ({
  page,
}) => {
  const url = await createTask(page);
  await expect(details(page).locator('time')).toHaveAttribute(
    'datetime',
    '2030-01-02',
  );
  await expect(details(page).locator('time')).toHaveText('Jan 2, 2030');
  await openDate(page);
  await expect(picker(page)).toHaveValue('2030-01-02');
  await commitInlineDate(picker(page), '2030-03-10');
  await expect(details(page).getByText('Due date saved.')).toBeVisible();
  await expect(details(page).locator('time')).toHaveAttribute(
    'datetime',
    '2030-03-10',
  );
  expect((await readTasks(page))[0].dueDate).toBe('2030-03-10');
  await commitInlineDate(picker(page), '2030-03-11');
  await expect(details(page).locator('time')).toHaveAttribute(
    'datetime',
    '2030-03-11',
  );
  await details(page).getByRole('button', { name: 'Clear due date' }).click();
  await expect(details(page).locator('time')).toHaveCount(0);
  await expect(details(page).getByText('Due date saved.')).toBeVisible();
  expect((await readTasks(page))[0].dueDate).toBeNull();
  await page.goto(url);
  await expect(details(page).locator('time')).toHaveCount(0);
  await expect(
    details(page).getByRole('button', { name: 'Edit due date' }),
  ).toHaveAttribute('aria-expanded', 'false');
});

test('failed save stays on Details through Back, then Retry or explicit Discard resolves it', async ({
  page,
}) => {
  await mockTaskWrites(page, 'fail');
  const url = await createTask(page);
  await openDate(page);
  await commitInlineDate(picker(page), '2030-02-14');
  await expect(details(page).getByRole('alert')).toContainText('Couldn’t save');
  await expect(details(page).getByText('Due date saved.')).toHaveCount(0);
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(new RegExp(url + '$'));
  await expect(picker(page)).toHaveValue('2030-02-14');
  await expect(details(page).locator('time')).toHaveAttribute(
    'datetime',
    '2030-01-02',
  );

  await page.evaluate(() => {
    window.dueDateTest.fail = false;
  });
  await details(page).getByRole('button', { name: 'Retry due date' }).click();
  await expect(details(page).getByText('Due date saved.')).toBeVisible();
  expect((await readTasks(page))[0].dueDate).toBe('2030-02-14');
  await page.evaluate(() => {
    window.dueDateTest.fail = true;
  });
  await commitInlineDate(picker(page), '2030-02-20');
  await expect(details(page).getByRole('alert')).toContainText('Couldn’t save');
  await details(page)
    .getByRole('button', { name: 'Discard date change' })
    .click();
  await expect(
    details(page).getByRole('button', { name: 'Edit due date' }),
  ).toBeFocused();
  expect((await readTasks(page))[0].dueDate).toBe('2030-02-14');
  await page.goBack();
  await expect(page).toHaveURL(/\/tasks$/);
  await page.goForward();
  await expect(details(page).locator('time')).toHaveAttribute(
    'datetime',
    '2030-02-14',
  );
});

test('pending close waits and only the newest queued value is saved', async ({
  page,
  isMobile,
}) => {
  await mockTaskWrites(page, 'hold');
  await createTask(page);
  await openDate(page);
  await commitInlineDate(picker(page), '2030-02-01');
  await expect
    .poll(() => page.evaluate(() => window.dueDateTest.writes))
    .toEqual(['2030-02-01']);
  await expect(details(page).getByText('Saving due date…')).toBeVisible();
  await expect(details(page).getByText('Due date saved.')).toHaveCount(0);
  await commitInlineDate(picker(page), '2030-02-02');
  await commitInlineDate(picker(page), '2030-02-03');
  await expect(details(page).getByText('Newer due date queued.')).toBeVisible();
  await expect(details(page).locator('time')).toHaveAttribute(
    'datetime',
    '2030-01-02',
  );
  if (isMobile)
    await details(page).getByRole('button', { name: 'Back to Tasks' }).click();
  else {
    await details(page).getByRole('button', { name: 'Close' }).focus();
    await page.keyboard.press('Escape');
  }
  await expect(
    details(page).getByRole('button', { name: 'Leave without waiting' }),
  ).toBeVisible();
  await page.evaluate(() => {
    window.dueDateTest.hold = false;
  });
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(
    page.getByRole('link', { name: 'Review the plan' }),
  ).toBeFocused();
  expect(await page.evaluate(() => window.dueDateTest.writes)).toEqual([
    '2030-02-01',
    '2030-02-03',
  ]);
  expect((await readTasks(page))[0].dueDate).toBe('2030-02-03');
});

test('explicit leave while saving drops the queued choice only', async ({
  page,
  isMobile,
}) => {
  await mockTaskWrites(page, 'hold');
  await createTask(page);
  await openDate(page);
  await picker(page).dispatchEvent('change');
  expect(await page.evaluate(() => window.dueDateTest.writes)).toEqual([]);
  await commitInlineDate(picker(page), '2030-06-01');
  await expect
    .poll(() => page.evaluate(() => window.dueDateTest.writes))
    .toEqual(['2030-06-01']);
  await commitInlineDate(picker(page), '2030-06-02');
  await details(page)
    .getByRole('button', { name: isMobile ? 'Back to Tasks' : 'Close' })
    .click();
  await details(page)
    .getByRole('button', { name: 'Leave without waiting' })
    .click();
  await expect(page).toHaveURL(/\/tasks$/);
  await page.evaluate(() => {
    window.dueDateTest.hold = false;
  });
  expect((await readTasks(page))[0].dueDate).toBe('2030-06-01');
  expect(await page.evaluate(() => window.dueDateTest.writes)).toEqual([
    '2030-06-01',
  ]);
});

test('peer title edits are preserved and a competing due date requires review', async ({
  page,
  context,
}) => {
  const url = await createTask(page);
  await openDate(page);
  const peer = await context.newPage();
  await peer.goto('/tasks');
  await (await taskRowAction(peer, 'Edit', 'Review the plan')).click();
  const form = peer.getByRole('dialog', { name: 'Edit task' });
  await form.getByLabel('Task title').fill('Edited in the other tab');
  await form.getByRole('button', { name: 'Save task' }).click();
  await expect(
    details(page).getByRole('heading', { name: 'Edited in the other tab' }),
  ).toBeVisible();
  await commitInlineDate(picker(page), '2030-02-15');
  await expect(details(page).getByText('Due date saved.')).toBeVisible();
  expect((await readTasks(page))[0]).toMatchObject({
    title: 'Edited in the other tab',
    dueDate: '2030-02-15',
  });
  await peer.goto(url);
  await openDate(peer);
  await commitInlineDate(picker(peer), '2030-02-16');
  await expect(details(peer).getByText('Due date saved.')).toBeVisible();
  await commitInlineDate(picker(page), '2030-02-17');
  await expect(details(page).getByRole('alert')).toContainText(
    'changed elsewhere',
  );
  await expect(picker(page)).toHaveValue('2030-02-17');
  await expect(details(page).locator('time')).toHaveAttribute(
    'datetime',
    '2030-02-16',
  );
  expect((await readTasks(page))[0].dueDate).toBe('2030-02-16');
});

test('a peer deletion remains authoritative while the unsaved date stays available', async ({
  page,
  context,
}) => {
  await mockTaskWrites(page, 'fail');
  await createTask(page);
  await openDate(page);
  await commitInlineDate(picker(page), '2030-02-14');
  await expect(details(page).getByRole('alert')).toContainText('Couldn’t save');
  const peer = await context.newPage();
  await peer.goto('/tasks');
  await (await taskRowAction(peer, 'Delete', 'Review the plan')).click();
  await peer
    .getByRole('dialog', { name: 'Delete task' })
    .getByRole('button', { name: 'Delete task' })
    .click();
  await expect(details(page).getByRole('alert')).toContainText(
    'task was removed',
  );
  await expect(
    details(page).getByText('Your selection · Feb 14, 2030'),
  ).toBeVisible();
  await expect(
    details(page).getByRole('button', { name: 'Retry due date' }),
  ).toHaveCount(0);
  await details(page)
    .getByRole('button', { name: 'Discard date change' })
    .click();
  await expect(
    details(page).getByRole('heading', { name: 'Task details' }),
  ).toBeFocused();
  const task = (await readTasks(page))[0];
  expect(task.deletedAt).not.toBeNull();
  expect(task.dueDate).toBe('2030-01-02');
});

test('the existing full editor cannot overwrite a due-date change with the same timestamp', async ({
  page,
  context,
}) => {
  await createTask(page);
  const peer = await context.newPage();
  await peer.goto('/tasks');
  await (await taskRowAction(peer, 'Edit', 'Review the plan')).click();
  const form = peer.getByRole('dialog', { name: 'Edit task' });
  await form.getByLabel('Task title').fill('Earlier local form');
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('doop-development-v6', 6);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('tasks', 'readwrite');
        const store = tx.objectStore('tasks');
        const all = store.getAll();
        all.onsuccess = () =>
          store.put(
            {
              ...all.result[0],
              value: { ...all.result[0].value, dueDate: '2030-06-08' },
            },
            all.result[0].value.id,
          );
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
  await form.getByRole('button', { name: 'Save task' }).click();
  await expect(form.getByRole('alert')).toContainText('changes are still here');
  expect((await readTasks(page))[0]).toMatchObject({
    dueDate: '2030-06-08',
    title: 'Review the plan',
  });
});

test('generation fence rejects a stale selection even without a peer notification', async ({
  page,
}) => {
  await createTask(page);
  await openDate(page);
  await advanceNativeGeneration(page);
  await commitInlineDate(picker(page), '2030-04-01');
  await expect(details(page).getByRole('alert')).toContainText(
    'workspace changed',
  );
  expect((await readTasks(page))[0].dueDate).toBe('2030-01-02');
});

test('resumed Chromium tab cannot apply a stale date even without task broadcasts', async ({
  page,
  context,
  browserName,
  isMobile,
}) => {
  test.skip(
    browserName !== 'chromium' || isMobile,
    'Chromium CDP lifecycle fixture',
  );
  await page.addInitScript(() => {
    const Channel = window.BroadcastChannel;
    class SilentTasks extends Channel {
      override postMessage(message: unknown) {
        if (this.name !== 'doop-development-v6:tasks')
          super.postMessage(message);
      }
      constructor(name: string) {
        super(name);
        if (name === 'doop-development-v6:tasks')
          this.addEventListener('message', (event) =>
            event.stopImmediatePropagation(),
          );
      }
    }
    window.BroadcastChannel = SilentTasks;
  });
  const url = await createTask(page);
  await openDate(page);
  const lifecycle = await context.newCDPSession(page);
  await lifecycle.send('Page.setWebLifecycleState', { state: 'frozen' });
  const peer = await context.newPage();
  try {
    await peer.goto(url);
    await openDate(peer);
    await commitInlineDate(picker(peer), '2030-05-01');
    await expect(details(peer).getByText('Due date saved.')).toBeVisible();
  } finally {
    await lifecycle.send('Page.setWebLifecycleState', { state: 'active' });
    await lifecycle.detach();
  }
  await commitInlineDate(picker(page), '2030-05-02');
  await expect(details(page).getByRole('alert')).toContainText(
    'changed elsewhere',
  );
  expect((await readTasks(page))[0].dueDate).toBe('2030-05-01');
});

for (const [width, appearance] of [
  [390, 'light'],
  [320, 'dark'],
] as const) {
  test(
    'Arabic due date remains keyboard-accessible at ' +
      width +
      ' ' +
      appearance,
    async ({ page, isMobile }, testInfo) => {
      test.skip(isMobile, 'Responsive matrix sets its own viewports');
      await page.setViewportSize({ width, height: 820 });
      await page.addInitScript(
        ({ appearance }) => {
          localStorage.setItem(
            'doop.preferences',
            JSON.stringify({ language: 'ar', appearance }),
          );
        },
        { appearance },
      );
      await createTask(page, 'ar');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('html')).toHaveAttribute(
        'data-appearance',
        appearance,
      );
      await details(page)
        .getByRole('button', { name: 'تعديل تاريخ الاستحقاق' })
        .press('Enter');
      const field = details(page).getByLabel('تاريخ الاستحقاق', {
        exact: true,
      });
      await expect(field).toBeFocused();
      await commitInlineDate(field, '2030-08-09');
      await expect(details(page).locator('.date-property time')).toHaveCSS(
        'white-space',
        'nowrap',
      );
      await expect(
        details(page).getByText('حُفظ تاريخ الاستحقاق.'),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath('due-date.png') });
    },
  );
}
