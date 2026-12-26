import { advanceNativeGeneration } from './task-native';
import { taskRowAction } from './shell-actions';
import { expect, test, type Page } from '@playwright/test';
import type {
  Task,
  WorkspaceRecords,
} from '../src/app/core/domain/workspace-records';

type EditValues = Pick<
  Task,
  'title' | 'priority' | 'dueDate' | 'expectedSessions'
>;
declare global {
  interface Window {
    titleWrites: { hold: boolean; fail: boolean; writes: EditValues[] };
  }
}

const original = 'Title rehearsal';
const details = (page: Page) => page.locator('app-task-details');
const field = (page: Page) =>
  details(page).getByRole('textbox', { name: 'Task title' });
const heading = (page: Page) => details(page).locator('.detail-title');
const pencil = (page: Page) =>
  details(page).getByRole('button', { name: 'Edit task title' });
const close = (page: Page, mobile: boolean) =>
  details(page)
    .getByRole('button', {
      name: mobile ? 'Back to Tasks' : 'Close',
      exact: true,
    })
    .click();

async function createTask(page: Page, arabic = false) {
  await page.goto('/tasks');
  const add = arabic ? 'إضافة مهمة' : 'Add task';
  await page.getByRole('button', { name: add, exact: true }).click();
  const form = page.getByRole('dialog', { name: add });
  await form.getByLabel(arabic ? 'عنوان المهمة' : 'Task title').fill(original);
  await form.getByRole('button', { name: add }).click();
  const link = page.getByRole('link', { name: original, exact: true });
  const url = await link.getAttribute('href');
  await link.click();
  await expect(heading(page)).toHaveText(original);
  return url!;
}

async function openTitle(page: Page) {
  await pencil(page).press('Enter');
  await expect(field(page)).toBeFocused();
}

async function enterTitle(page: Page, title: string) {
  await field(page).fill(title);
  await field(page).press('Enter');
}

async function readWorkspace(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('doop-development-v6', 6);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const tx = db.transaction(['tasks', 'sessions']);
      function all<K extends 'tasks' | 'sessions'>(name: K) {
        return new Promise<WorkspaceRecords[K][]>((resolve, reject) => {
          const read = tx.objectStore(name).getAll();
          read.onsuccess = () => resolve(read.result.map((row) => row.value));
          read.onerror = () => reject(read.error);
        });
      }
      const [tasks, sessions] = await Promise.all([
        all('tasks'),
        all('sessions'),
      ]);
      return { task: tasks[0], sessions };
    } finally {
      db.close();
    }
  });
}

async function controlWrites(page: Page, mode: 'hold' | 'fail') {
  await page.addInitScript((mode) => {
    const control = {
      hold: mode === 'hold',
      fail: mode === 'fail',
      writes: [] as EditValues[],
    };
    window.titleWrites = control;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name !== 'tasks') return put.call(this, value, key);
      control.writes.push({
        title: value.value.title,
        priority: value.value.priority,
        dueDate: value.value.dueDate,
        expectedSessions: value.value.expectedSessions,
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

test('rapid typing debounces, Enter and normal blur commit, and committed title synchronizes', async ({
  page,
  isMobile,
}) => {
  const url = await createTask(page);
  const id = (await readWorkspace(page)).task.id;
  await openTitle(page);
  await expect(field(page)).toHaveValue(original);
  const time = new Date('2026-12-11T10:00:00Z');
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  await field(page).evaluate((node) => {
    const input = node as HTMLInputElement;
    input.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true }),
    );
    input.value = 'قيد الكتابة';
    input.dispatchEvent(
      new InputEvent('input', { bubbles: true, isComposing: true }),
    );
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        bubbles: true,
      }),
    );
  });
  await page.clock.runFor(500);
  expect((await readWorkspace(page)).task.title).toBe(original);
  await field(page).dispatchEvent('compositionend');
  await field(page).fill('First draft');
  await page.clock.runFor(200);
  await expect(heading(page)).toHaveText(original);
  await field(page).fill('  Debounced title  ');
  await page.clock.runFor(349);
  expect((await readWorkspace(page)).task.title).toBe(original);
  await page.clock.runFor(1);
  await page.clock.resume();
  await expect(
    details(page).getByRole('status').filter({ hasText: 'Title saved.' }),
  ).toBeVisible();
  await expect(heading(page)).toHaveText('Debounced title');
  await enterTitle(page, 'Enter title');
  await expect(heading(page)).toHaveText('Enter title');
  await field(page).fill('Blur title');
  await field(page).press('Tab');
  await expect(heading(page)).toHaveText('Blur title');
  expect((await readWorkspace(page)).task).toMatchObject({
    id,
    title: 'Blur title',
  });
  await close(page, isMobile);
  const link = page.getByRole('link', { name: 'Blur title', exact: true });
  await expect(link).toBeFocused();
  await expect(link).toHaveAttribute('href', url);
  await page
    .getByRole('navigation')
    .getByRole('link', { name: 'Overview' })
    .click();
  await expect(page.getByText('Blur title', { exact: true })).toBeVisible();
});

test('blank and whitespace-only input stays invalid, and Escape returns focus without leaving', async ({
  page,
  isMobile,
}) => {
  const url = await createTask(page);
  await openTitle(page);
  await field(page).fill('');
  await field(page).press('Enter');
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(field(page)).toHaveAccessibleDescription(
    'Enter a title that contains at least one non-space character.',
  );
  await field(page).fill('   ');
  await close(page, isMobile);
  await expect(page).toHaveURL(new RegExp(url + '$'));
  await expect(field(page)).toHaveValue('   ');
  await expect(heading(page)).toHaveText(original);
  await field(page).press('Escape');
  await expect(pencil(page)).toBeFocused();
  await expect(field(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(url + '$'));
  expect((await readWorkspace(page)).task.title).toBe(original);
});

test('browser Back before the debounce flushes the valid draft and Forward reopens the same task', async ({
  page,
}) => {
  const url = await createTask(page);
  await openTitle(page);
  await field(page).evaluate((node) => {
    window.setTimeout = new Proxy(window.setTimeout, {
      apply(target, receiver, args) {
        if (args[1] === 350) args[1] = 60_000;
        return Reflect.apply(target, receiver, args);
      },
    });
    const input = node as HTMLInputElement;
    input.value = 'Saved during Back';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    history.back();
  });
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(
    page.getByRole('link', { name: 'Saved during Back' }),
  ).toBeFocused();
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(url + '$'));
  await expect(heading(page)).toHaveText('Saved during Back');
});

test('four-field queue waits for close, replacing only queued values and retaining a pending write after Escape', async ({
  page,
  isMobile,
}) => {
  await controlWrites(page, 'hold');
  await createTask(page);
  await openTitle(page);
  await enterTitle(page, 'Writing first');
  await expect
    .poll(() => page.evaluate(() => window.titleWrites.writes.length))
    .toBe(1);
  await expect(details(page).getByText('Saving title…')).toBeVisible();
  await expect(details(page).getByText('Title saved.')).toHaveCount(0);
  await enterTitle(page, 'Queued intermediate');
  await enterTitle(page, 'Queued newest');
  // Keep this edit unconfirmed so the Escape contract does not race host scheduling.
  // The separate debounce test advances the real 350 ms boundary.
  await field(page).evaluate(() => {
    const schedule = window.setTimeout;
    window.setTimeout = new Proxy(schedule, {
      apply(target, receiver, args) {
        if (args[1] === 350) args[1] = 60_000;
        return Reflect.apply(target, receiver, args);
      },
    });
  });
  await field(page).fill('Cancel this draft');
  await field(page).press('Escape');
  await expect(field(page)).toHaveValue('Queued newest');
  await expect(heading(page)).toHaveText(original);
  await details(page).getByRole('button', { name: 'Edit priority' }).click();
  await details(page)
    .getByRole('combobox', { name: 'Priority' })
    .selectOption('high');
  await details(page).getByRole('button', { name: 'Edit due date' }).click();
  await details(page)
    .getByLabel('Due date', { exact: true })
    .fill('2030-04-09');
  await details(page)
    .getByRole('button', { name: 'Edit expected focus sessions' })
    .click();
  await details(page)
    .getByRole('textbox', { name: 'Expected focus sessions' })
    .fill('4');
  await details(page).getByRole('button', { name: 'Apply estimate' }).click();
  await close(page, isMobile);
  await expect(
    details(page).getByRole('button', { name: 'Leave without waiting' }),
  ).toBeVisible();
  await page.evaluate(() => {
    window.titleWrites.hold = false;
  });
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.getByRole('link', { name: 'Queued newest' })).toBeFocused();
  expect((await readWorkspace(page)).task).toMatchObject({
    title: 'Queued newest',
    priority: 'high',
    dueDate: '2030-04-09',
    expectedSessions: 4,
  });
  expect(await page.evaluate(() => window.titleWrites.writes)).toEqual([
    {
      title: 'Writing first',
      priority: 'medium',
      dueDate: null,
      expectedSessions: null,
    },
    {
      title: 'Writing first',
      priority: 'medium',
      dueDate: '2030-04-09',
      expectedSessions: null,
    },
    {
      title: 'Writing first',
      priority: 'high',
      dueDate: '2030-04-09',
      expectedSessions: null,
    },
    {
      title: 'Writing first',
      priority: 'high',
      dueDate: '2030-04-09',
      expectedSessions: 4,
    },
    {
      title: 'Queued newest',
      priority: 'high',
      dueDate: '2030-04-09',
      expectedSessions: 4,
    },
  ]);
});

test('write failure retains the newest title and offers Retry and Discard', async ({
  page,
}) => {
  await controlWrites(page, 'fail');
  await createTask(page);
  await openTitle(page);
  await enterTitle(page, 'Failed title');
  await expect(details(page).getByRole('alert')).toContainText(
    'Couldn’t save the title',
  );
  await enterTitle(page, 'Retry newest');
  await expect(heading(page)).toHaveText(original);
  await page.evaluate(() => {
    window.titleWrites.fail = false;
  });
  await details(page).getByRole('button', { name: 'Retry title' }).click();
  await expect(heading(page)).toHaveText('Retry newest');
  await page.evaluate(() => {
    window.titleWrites.fail = true;
  });
  await enterTitle(page, 'Discard this title');
  await expect(details(page).getByRole('alert')).toContainText(
    'Couldn’t save the title',
  );
  await details(page)
    .getByRole('button', { name: 'Discard title change' })
    .click();
  await expect(pencil(page)).toBeFocused();
  expect((await readWorkspace(page)).task.title).toBe('Retry newest');
});

test('peer title and local priority commit independently, while same-field edit conflicts', async ({
  page,
  context,
}) => {
  const url = await createTask(page);
  const peer = await context.newPage();
  await peer.goto(url);
  await openTitle(page);
  await openTitle(peer);
  await details(page).getByRole('button', { name: 'Edit priority' }).click();
  await Promise.all([
    details(page)
      .getByRole('combobox', { name: 'Priority' })
      .selectOption('high'),
    enterTitle(peer, 'Peer title'),
  ]);
  await expect(heading(page)).toHaveText('Peer title');
  await expect(details(page).getByText('Priority saved.')).toBeVisible();
  await field(page).fill('Stale local title');
  await expect(details(page).getByRole('alert')).toContainText(
    'The title changed elsewhere',
  );
  await expect(
    details(page).getByText('Your selection · Stale local title'),
  ).toBeVisible();
  expect((await readWorkspace(page)).task).toMatchObject({
    title: 'Peer title',
    priority: 'high',
  });
});

test('peer deletion preserves a staged title but never restores the deleted task', async ({
  page,
  context,
}) => {
  await createTask(page);
  await openTitle(page);
  await field(page).evaluate((node) => {
    const input = node as HTMLInputElement;
    input.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true }),
    );
    input.value = 'Still typing';
    input.dispatchEvent(
      new InputEvent('input', { bubbles: true, isComposing: true }),
    );
  });
  const peer = await context.newPage();
  await peer.goto('/tasks');
  await (await taskRowAction(peer, 'Delete', original)).click();
  await peer
    .getByRole('dialog', { name: 'Delete task' })
    .getByRole('button', { name: 'Delete task' })
    .click();
  await expect(details(page).getByRole('alert')).toContainText(
    'task was removed',
  );
  await expect(
    details(page).getByText('Your selection · Still typing'),
  ).toBeVisible();
  await details(page)
    .getByRole('button', { name: 'Discard title change' })
    .click();
  await expect(
    details(page).getByRole('heading', { name: 'Task details' }),
  ).toBeFocused();
  expect((await readWorkspace(page)).task).toMatchObject({
    title: original,
    deletedAt: expect.any(String),
  });
});

test('workspace generation rejects a title save without cross-tab notification', async ({
  page,
}) => {
  await createTask(page);
  await openTitle(page);
  await advanceNativeGeneration(page);
  await enterTitle(page, 'Old generation title');
  await expect(details(page).getByRole('alert')).toContainText(
    'workspace changed',
  );
  expect((await readWorkspace(page)).task.title).toBe(original);
});

test('Leave without waiting discards queued titles and a later edit survives the delayed transaction', async ({
  page,
  context,
  isMobile,
}) => {
  await controlWrites(page, 'hold');
  const url = await createTask(page);
  await openTitle(page);
  await enterTitle(page, 'Started write');
  await expect
    .poll(() => page.evaluate(() => window.titleWrites.writes.length))
    .toBe(1);
  await enterTitle(page, 'Drop queued title');
  await close(page, isMobile);
  await details(page)
    .getByRole('button', { name: 'Leave without waiting' })
    .click();
  await expect(page).toHaveURL(/\/tasks$/);
  await page.evaluate(() => {
    window.titleWrites.hold = false;
  });
  expect((await readWorkspace(page)).task.title).toBe('Started write');
  const peer = await context.newPage();
  await peer.goto(url);
  await openTitle(peer);
  await enterTitle(peer, 'Later committed title');
  await expect(heading(peer)).toHaveText('Later committed title');
  expect((await readWorkspace(page)).task.title).toBe('Later committed title');
  expect(await page.evaluate(() => window.titleWrites.writes.length)).toBe(1);
});

test('frozen Chromium tab cannot overwrite a committed title when it resumes without a broadcast', async ({
  page,
  context,
  isMobile,
  browserName,
}) => {
  test.skip(
    isMobile || browserName !== 'chromium',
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
  await openTitle(page);
  const lifecycle = await context.newCDPSession(page);
  await lifecycle.send('Page.setWebLifecycleState', { state: 'frozen' });
  try {
    const peer = await context.newPage();
    await peer.goto(url);
    await openTitle(peer);
    await enterTitle(peer, 'Newer suspended-case title');
    await expect(heading(peer)).toHaveText('Newer suspended-case title');
  } finally {
    await lifecycle.send('Page.setWebLifecycleState', { state: 'active' });
    await lifecycle.detach();
  }
  await field(page).evaluate((node) => {
    const input = node as HTMLInputElement;
    input.value = 'Suspended draft';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(details(page).getByRole('alert')).toContainText(
    'title changed elsewhere',
  );
  expect((await readWorkspace(page)).task.title).toBe(
    'Newer suspended-case title',
  );
});

test('title autosave leaves linked history and the original task attribution snapshot intact', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-12-11T10:00:00Z') });
  const url = await createTask(page);
  await details(page).getByRole('link', { name: 'Focus on this task' }).click();
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  await button('Stopwatch').click();
  await expect(
    page.getByLabel('Task (optional)').locator('option:checked'),
  ).toHaveText(original);
  await button('Start').click();
  await expect(button('Pause')).toBeVisible();
  await page.clock.fastForward(64_000);
  await button('Stop').click();
  await button('Save session').click();
  await expect(
    page.getByRole('region', { name: 'Focus history' }).getByRole('listitem'),
  ).toHaveCount(1);
  const before = await readWorkspace(page);
  expect(before.sessions).toMatchObject([
    { taskId: before.task.id, taskTitleSnapshot: original },
  ]);
  await page.goto(url);
  await openTitle(page);
  await enterTitle(page, 'Renamed after Focus');
  await expect(heading(page)).toHaveText('Renamed after Focus');
  expect((await readWorkspace(page)).sessions).toEqual(before.sessions);
});

for (const [width, appearance] of [
  [390, 'light'],
  [320, 'dark'],
] as const) {
  test(
    'Arabic title permits mixed text without clipping at ' +
      width +
      'px in ' +
      appearance,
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
        .getByRole('button', { name: 'تعديل عنوان المهمة' })
        .press('Enter');
      const input = details(page).getByRole('textbox', {
        name: 'عنوان المهمة',
      });
      await expect(input).toBeFocused();
      await expect(input).toHaveAttribute('dir', 'auto');
      const mixed = 'مراجعة Sprint ' + 'long-title-without-spaces'.repeat(4);
      await input.fill(mixed);
      await input.press('Enter');
      await expect(heading(page)).toHaveText(mixed);
      await expect(
        details(page).getByRole('status').filter({ hasText: 'حُفظ العنوان.' }),
      ).toBeInViewport();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath('title.png') });
    },
  );
}
