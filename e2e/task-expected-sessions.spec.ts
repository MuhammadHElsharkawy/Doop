import {
  advanceNativeGeneration,
  commitInlineDate,
  readNativeTasks,
} from './task-native';
import { readFocus } from './focus-native';
import { taskRowAction } from './shell-actions';
import { expect, test, type Page } from '@playwright/test';
import type { Task } from '../src/app/core/domain/workspace-records';

type EditValues = Pick<Task, 'dueDate' | 'priority' | 'expectedSessions'>;
type WriteControl = { hold: boolean; fail: boolean; writes: EditValues[] };

declare global {
  interface Window {
    estimateWrites: WriteControl;
  }
}

const title = 'Estimate rehearsal';
const details = (page: Page) => page.locator('app-task-details');
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const estimate = (page: Page) =>
  details(page).getByRole('textbox', {
    name: 'Expected focus sessions',
    exact: true,
  });
const trigger = (page: Page) =>
  details(page).getByRole('button', { name: 'Edit expected focus sessions' });
const row = (page: Page) => trigger(page).locator('..');

async function createTask(page: Page, arabic = false) {
  await page.goto('/tasks');
  const add = arabic ? 'إضافة مهمة' : 'Add task';
  await button(page, add).click();
  const form = page.getByRole('dialog', { name: add });
  await form.getByLabel(arabic ? 'عنوان المهمة' : 'Task title').fill(title);
  const save = arabic ? 'حفظ المهمة' : 'Save task';
  await form.getByRole('button', { name: add }).click();
  await (await taskRowAction(page, arabic ? 'تعديل' : 'Edit', title)).click();
  const editor = page.getByRole('dialog', {
    name: arabic ? 'تعديل المهمة' : 'Edit task',
  });
  await editor
    .getByLabel(arabic ? 'جلسات التركيز المتوقعة' : 'Expected focus sessions')
    .fill('3');
  await editor.getByRole('button', { name: save }).click();
  await expect(editor).toBeHidden();
  const link = page.getByRole('link', { name: title, exact: true });
  const url = await link.getAttribute('href');
  await link.click();
  await expect(
    details(page).getByRole('heading', { name: title }),
  ).toBeVisible();
  return url!;
}

async function selectEditor(page: Page) {
  await trigger(page).press('Enter');
  await expect(estimate(page)).toBeFocused();
}

async function confirm(page: Page, value: string) {
  await estimate(page).fill(value);
  await estimate(page).press('Enter');
}

async function readWorkspace(page: Page) {
  const [tasks, { sessions, cycle, active }] = await Promise.all([
    readNativeTasks(page),
    readFocus(page),
  ]);
  return { tasks, focus: { sessions, cycle, active } };
}

async function controlWrites(page: Page) {
  await page.addInitScript(() => {
    const control: WriteControl = { hold: false, fail: false, writes: [] };
    window.estimateWrites = control;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (
        this.name !== 'tasks' ||
        (!control.hold && !control.fail && control.writes.length === 0)
      )
        return put.call(this, value, key);
      control.writes.push({
        expectedSessions: value.value.expectedSessions,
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
  });
}

const close = (page: Page, mobile: boolean) =>
  button(page, mobile ? 'Back to Tasks' : 'Close').click();

test('estimate is explicit, keyboard editable, validates the v5 range and can be cleared', async ({
  page,
  isMobile,
}) => {
  const url = await createTask(page);
  await expect(row(page)).toContainText('3');
  await selectEditor(page);
  await expect(estimate(page)).toHaveAccessibleDescription(
    'Enter a positive whole number, or leave blank to clear.',
  );
  await estimate(page).fill('4');
  await close(page, isMobile);
  await expect(page).toHaveURL(new RegExp(url + '$'));
  await expect(
    details(page).getByText('Apply or discard this change before leaving.'),
  ).toBeVisible();
  expect((await readWorkspace(page)).tasks[0].expectedSessions).toBe(3);
  for (const invalid of ['-', '0', '-1', '1.5', '1e3', '9007199254740992']) {
    await confirm(page, invalid);
    await expect(estimate(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(estimate(page)).toBeFocused();
    await expect(details(page).getByRole('alert')).toBeVisible();
    expect((await readWorkspace(page)).tasks[0].expectedSessions).toBe(3);
  }
  await confirm(page, '9007199254740991');
  await expect(
    details(page)
      .getByRole('status')
      .filter({ hasText: 'Expected focus sessions saved.' }),
  ).toBeVisible();
  expect((await readWorkspace(page)).tasks[0].expectedSessions).toBe(
    Number.MAX_SAFE_INTEGER,
  );
  await confirm(page, '');
  await expect(row(page)).toContainText('Not set');
  expect((await readWorkspace(page)).tasks[0].expectedSessions).toBeNull();
  await trigger(page).click();
  await expect(trigger(page)).toBeFocused();
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
});

test('all three fields serialize while navigation waits and the latest confirmed estimate wins', async ({
  page,
}) => {
  await controlWrites(page);
  const url = await createTask(page);
  await page.evaluate(() => {
    window.estimateWrites.hold = true;
  });
  await selectEditor(page);
  await confirm(page, '4');
  await expect
    .poll(() => page.evaluate(() => window.estimateWrites.writes.length))
    .toBe(1);
  await expect(
    details(page)
      .getByRole('status')
      .filter({ hasText: 'Saving expected focus sessions' }),
  ).toBeVisible();
  await expect(
    details(page).getByText('Expected focus sessions saved.'),
  ).toHaveCount(0);
  await confirm(page, '5');
  await confirm(page, '6');
  await button(page, 'Edit priority').click();
  await details(page)
    .getByRole('combobox', { name: 'Priority' })
    .selectOption('high');
  await button(page, 'Edit due date').click();
  await commitInlineDate(
    details(page).getByLabel('Due date', { exact: true }),
    '2030-04-09',
  );
  await expect(details(page).getByText('Newer estimate queued.')).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(button(page, 'Leave without waiting')).toBeVisible();
  await page.evaluate(() => {
    window.estimateWrites.hold = false;
  });
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.getByRole('link', { name: title })).toBeFocused();
  expect(await page.evaluate(() => window.estimateWrites.writes)).toEqual([
    { expectedSessions: 4, priority: 'medium', dueDate: null },
    { expectedSessions: 4, priority: 'medium', dueDate: '2030-04-09' },
    { expectedSessions: 4, priority: 'high', dueDate: '2030-04-09' },
    { expectedSessions: 6, priority: 'high', dueDate: '2030-04-09' },
  ]);
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(url + '$'));
  await expect(row(page)).toContainText('6');
});

test('failed estimate keeps intent, requires confirmation before retry, and supports discard', async ({
  page,
}) => {
  await controlWrites(page);
  await createTask(page);
  await page.evaluate(() => {
    window.estimateWrites.fail = true;
  });
  await selectEditor(page);
  await confirm(page, '4');
  await expect(details(page).getByRole('alert')).toContainText(
    'Couldn’t save the estimate',
  );
  await estimate(page).fill('7');
  await expect(button(page, 'Retry estimate')).toBeDisabled();
  await estimate(page).press('Enter');
  await expect(details(page).getByText('Your selection · 7')).toBeVisible();
  expect((await readWorkspace(page)).tasks[0].expectedSessions).toBe(3);
  await page.evaluate(() => {
    window.estimateWrites.fail = false;
  });
  await button(page, 'Retry estimate').click();
  await expect(row(page)).toContainText('7');
  await estimate(page).fill('8');
  await button(page, 'Discard estimate change').click();
  await expect(trigger(page)).toBeFocused();
  expect((await readWorkspace(page)).tasks[0].expectedSessions).toBe(7);
});

test('a peer priority and estimate commit independently but a stale estimate conflicts', async ({
  page,
  context,
}) => {
  const url = await createTask(page);
  const peer = await context.newPage();
  await peer.goto(url);
  await selectEditor(page);
  await selectEditor(peer);
  await button(page, 'Edit priority').click();
  await Promise.all([
    details(page)
      .getByRole('combobox', { name: 'Priority' })
      .selectOption('high'),
    confirm(peer, '8'),
  ]);
  await expect(
    details(peer).getByText('Expected focus sessions saved.'),
  ).toBeVisible();
  await expect(details(page).getByText('Priority saved.')).toBeVisible();
  await estimate(page).fill('9');
  await expect(details(page).getByRole('alert')).toContainText(
    'estimate changed elsewhere',
  );
  await expect(details(page).getByText('Your selection · 9')).toBeVisible();
  expect((await readWorkspace(page)).tasks[0]).toMatchObject({
    expectedSessions: 8,
    priority: 'high',
  });
});

test('deletion preserves even an unconfirmed estimate without resurrecting the task', async ({
  page,
  context,
}) => {
  await createTask(page);
  await selectEditor(page);
  await estimate(page).fill('10');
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
  await expect(details(page).getByText('Your selection · 10')).toBeVisible();
  await button(page, 'Discard estimate change').click();
  await expect(
    details(page).getByRole('heading', { name: 'Task details' }),
  ).toBeFocused();
  expect((await readWorkspace(page)).tasks[0]).toMatchObject({
    expectedSessions: 3,
    deletedAt: expect.any(String),
  });
});

test('an unannounced generation change rejects the confirmed estimate', async ({
  page,
}) => {
  await createTask(page);
  await selectEditor(page);
  await advanceNativeGeneration(page);
  await confirm(page, '8');
  await expect(details(page).getByRole('alert')).toContainText(
    'workspace changed',
  );
  expect((await readWorkspace(page)).tasks[0].expectedSessions).toBe(3);
});

test('explicit leave stops queued saves and a later peer estimate stays committed', async ({
  page,
  context,
  isMobile,
}) => {
  await controlWrites(page);
  const url = await createTask(page);
  await page.evaluate(() => {
    window.estimateWrites.hold = true;
  });
  await selectEditor(page);
  await confirm(page, '7');
  await expect
    .poll(() => page.evaluate(() => window.estimateWrites.writes.length))
    .toBe(1);
  await confirm(page, '8');
  await close(page, isMobile);
  await button(page, 'Leave without waiting').click();
  await expect(page).toHaveURL(/\/tasks$/);
  await page.evaluate(() => {
    window.estimateWrites.hold = false;
  });
  expect((await readWorkspace(page)).tasks[0].expectedSessions).toBe(7);
  const peer = await context.newPage();
  await peer.goto(url);
  await selectEditor(peer);
  await confirm(peer, '9');
  await expect(row(peer)).toContainText('9');
  expect((await readWorkspace(page)).tasks[0].expectedSessions).toBe(9);
  expect(await page.evaluate(() => window.estimateWrites.writes.length)).toBe(
    1,
  );
});

test('changing the task estimate preserves linked history, cycle, active state and actual count', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-11-22T12:00:00Z') });
  const url = await createTask(page);
  await details(page).getByRole('link', { name: 'Focus on this task' }).click();
  await expect(button(page, 'Start')).toBeVisible();
  await expect(
    page.getByLabel('Task (optional)').locator('option:checked'),
  ).toHaveText(title);
  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.clock.fastForward(25 * 60_000 + 1000);
  await expect(button(page, 'Start break')).toBeVisible();
  await button(page, 'Skip break').click();
  await expect(button(page, 'Start')).toBeVisible();
  const before = (await readWorkspace(page)).focus;
  expect(before).toMatchObject({
    sessions: [{ status: 'completed', type: 'timer' }],
    cycle: [{ completedFocusSessions: 1 }],
  });
  await page.goto(url);
  const linked = details(page)
    .getByText('Linked focus sessions', { exact: true })
    .locator('..')
    .locator('dd');
  await expect(linked).toHaveText('1');
  await selectEditor(page);
  await confirm(page, '8');
  await expect(row(page)).toContainText('8');
  await expect(linked).toHaveText('1');
  expect((await readWorkspace(page)).focus).toEqual(before);
});

for (const [width, appearance] of [
  [390, 'light'],
  [320, 'dark'],
] as const) {
  test(
    'Arabic estimate accepts localized digits at ' +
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
      await button(page, 'تعديل جلسات التركيز المتوقعة').press('Enter');
      const field = details(page).getByRole('textbox', {
        name: 'جلسات التركيز المتوقعة',
      });
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('inputmode', 'numeric');
      await field.fill('١٢');
      await button(page, 'تطبيق التقدير').click();
      await expect(
        details(page)
          .getByRole('status')
          .filter({ hasText: 'حُفظت جلسات التركيز المتوقعة.' }),
      ).toBeInViewport();
      expect((await readWorkspace(page)).tasks[0].expectedSessions).toBe(12);
      await expect(field).toBeFocused();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath('estimate.png') });
    },
  );
}
