import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { expect, test, type Page } from '@playwright/test';
import { decodeRecoveryPortable } from '../src/app/core/workspace-v6/codec';
import { countDistinctCompletedTasks } from '../src/app/core/workspace-v6/task-activity';
import type {} from './portable-v3/entry';
import { openSettings, overviewActions, taskRowAction } from './shell-actions';

async function create(page: Page, name: string, details = false) {
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Add task' });
  await form.getByLabel('Task title').fill(name);
  if (details) {
    await form.locator('summary').click();
    await form.getByLabel('Description').fill('Project notes');
    await form.getByLabel('Tags').fill('Work\nPlanning');
    await form.getByLabel('Focus sessions').fill('4');
    await form.getByRole('radio', { name: 'High' }).check();
    await form.getByLabel('Due date').fill('2030-03-14');
  }
  await form.getByRole('button', { name: 'Add task' }).click();
  await expect(form).toBeHidden();
}

test('legacy task preferences retain visible choices and discard hidden constraints', async ({
  page,
}) => {
  await page.goto('/tasks');
  await create(page, 'Alpha', true);
  await create(page, 'Beta');
  const legacy = {
    filter: 'pending',
    sort: 'updated',
    due: 'undated',
    priority: 'low',
    tag: 'missing',
    search: 'Alpha',
    pending: true,
    completed: false,
  };
  await page.evaluate((view) => {
    localStorage.setItem('doop.tasks.view', JSON.stringify(view));
  }, legacy);
  await page.reload();
  await expect(page.locator('#tasks-filter')).toHaveAccessibleName(
    'Filter: Pending',
  );
  await expect(page.locator('#tasks-sort')).toHaveAccessibleName(
    'Sort: Due date',
  );
  await expect(page.locator('a[data-task-id]')).toHaveText(['Alpha']);
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem('doop.tasks.view') ?? 'null'),
    ),
  ).toEqual({
    filter: 'pending',
    sort: 'dueDate',
    search: 'Alpha',
    pending: true,
    completed: false,
    overdue: true,
    today: true,
    upcoming: true,
    undated: true,
  });
  await page.getByRole('searchbox').fill('');
  await expect(page.locator('a[data-task-id]')).toHaveCount(2);
});

test('Task metadata, manual order, and completion history survive a native portable round trip', async ({
  page,
  context,
}) => {
  await page.goto('/tasks');
  await create(page, 'Alpha', true);
  await create(page, 'Beta');
  await create(page, 'Gamma');
  const sort = page.locator('#tasks-sort');
  await sort.click();
  await page.getByRole('menuitemradio', { name: /^Manual/ }).click();
  const links = page.locator('a[data-task-id]');
  const before = await links.allTextContents();
  const first = before[0];
  const second = before[1];
  const move = page.getByRole('button', { name: 'Reorder · ' + first });
  await move.press('ArrowDown');
  const ordered = [second, first, before[2]];
  await expect(links).toHaveText(ordered);
  await page.reload();
  await expect(links).toHaveText(ordered);

  const peer = await context.newPage();
  await peer.goto('/tasks');
  await expect(peer.locator('a[data-task-id]')).toHaveText(ordered);
  await peer.close();
  const search = page.getByRole('searchbox', { name: 'Search tasks' });
  await search.fill('Alpha');
  await expect(links).toHaveText(['Alpha']);
  await expect(move).toHaveCount(0);
  await search.fill('');
  await expect(links).toHaveText(ordered);

  await page.locator('#tasks-filter').click();
  const options = page.getByRole('menuitemradio');
  await expect(options).toHaveText(['All', 'Pending', 'Completed', 'Overdue']);
  await options.nth(1).click();
  await expect(links).toHaveText(ordered);
  await page.locator('#tasks-filter').click();
  await options.first().click();

  await page
    .getByRole('button', { name: 'Mark complete · Alpha', exact: true })
    .click();
  const completedGroup = page.locator('[data-group="completed"]');
  await expect(completedGroup).not.toHaveAttribute('open');
  await completedGroup.locator('summary').click();
  await expect(
    page.getByRole('button', { name: 'Reopen · Alpha' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Reopen · Alpha', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Mark complete · Alpha' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Mark complete · Alpha', exact: true })
    .click();
  await expect(completedGroup).toHaveAttribute('open', '');
  await expect(
    page.getByRole('button', { name: 'Reopen · Alpha' }),
  ).toBeVisible();
  await (await taskRowAction(page, 'Delete', 'Alpha')).click();
  await page
    .getByRole('dialog', { name: 'Delete task' })
    .getByRole('button', { name: 'Delete task', exact: true })
    .click();
  await expect(
    page.getByRole('link', { name: 'Alpha', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Reopen · Alpha' }),
  ).toBeVisible();

  await page.goto('/overview');
  await expect(overviewActions(page)).toBeEnabled();
  await openSettings(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const bytes = await readFile(await (await download).path());
  const model = await decodeRecoveryPortable(new Blob([new Uint8Array(bytes)]));
  const task = model.base.tasks.find((row) => row.title === 'Alpha')!;
  expect(task.expectedSessions).toBe(4);
  expect(
    model.extensions.taskDetails.find(({ taskId }) => taskId === task.id),
  ).toMatchObject({ description: 'Project notes', tags: ['Work', 'Planning'] });
  const events = model.extensions.taskCompletionEvents.sort(
    (a, b) => a.sequence - b.sequence,
  );
  expect(events.map(({ transition }) => transition)).toEqual([
    'completed',
    'reopened',
    'completed',
  ]);
  expect(
    countDistinctCompletedTasks(events, events[0].date, events[2].date),
  ).toBe(1);
  expect(
    model.extensions.taskOrders.find(({ group }) => group === 'pending')?.ids,
  ).toHaveLength(2);

  const [artifact] = (
    await build({
      bundle: true,
      platform: 'browser',
      write: false,
      entryPoints: ['e2e/portable-v3/entry.ts'],
    })
  ).outputFiles;
  await page.close();
  const isolated = await context.newPage();
  const fixture = 'http://127.0.0.1:4399/fixture';
  await isolated.route(fixture, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<meta name="doop-h8a" content="http://127.0.0.1:4399"><input type="file">',
    }),
  );
  await isolated.goto(fixture);
  await isolated.addScriptTag({ content: artifact.text });
  await isolated.locator('input').setInputFiles({
    name: 'd1-backup.json',
    mimeType: 'application/json',
    buffer: bytes,
  });
  const name =
    await test.step('Recover the downloaded backup in native IndexedDB', () =>
      isolated.evaluate(async () => {
        const file = document.querySelector('input')!.files![0];
        const name = 'doop-h8a-' + crypto.randomUUID();
        const target = await window.doopH8a.openFixture(name);
        try {
          await target.recover(file, null, undefined, undefined, 'recovery');
        } finally {
          target.close();
        }
        return name;
      }));
  const equivalent =
    await test.step('Reopen the recovered workspace and compare canonical bytes', () =>
      isolated.evaluate(async (name) => {
        const file = document.querySelector('input')!.files![0];
        const target = await window.doopH8a.openFixture(name);
        try {
          return (
            (await (
              await target.export(undefined, undefined, 'recovery')
            ).text()) === (await file.text())
          );
        } finally {
          target.close();
        }
      }, name));
  expect(equivalent).toBe(true);
});

test('manual handles cancel previews and support direct moves without moving filtered tasks', async ({
  page,
}) => {
  await page.goto('/tasks');
  for (const title of ['North', 'East', 'West']) await create(page, title);
  await page.locator('#tasks-sort').click();
  await page.getByRole('menuitemradio', { name: 'Manual' }).click();
  const handles = page.locator('[data-reorder]');
  const links = page.locator('a[data-task-id]');
  await expect(handles).toHaveCount(3);
  const original = await links.allTextContents();
  const start = await handles.first().boundingBox();
  const end = await handles.last().boundingBox();
  if (!start || !end) throw new Error('Missing reorder target');
  await page.mouse.move(start.x + 20, start.y + 20);
  await page.mouse.down();
  await page.mouse.move(start.x + 20, end.y + 20, { steps: 5 });
  await expect(page.locator('.dragging')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(links).toHaveText(original);
  await expect(page.locator('.order-picker')).toBeHidden();
  await handles.first().press('Enter');
  const position = page.locator('.order-picker select');
  await expect(position).toBeFocused();
  await position.selectOption({ index: 2 });
  await page.locator('.order-picker button').first().click();
  await expect(handles.last()).toBeFocused();
  const moved = [original[1], original[2], original[0]];
  await expect(links).toHaveText(moved);
  await page.getByRole('searchbox').fill('East');
  await expect(handles).toHaveCount(0);
  await page.getByRole('searchbox').fill('');
  await page.reload();
  await expect(links).toHaveText(moved);
});

test('a silent peer order commit rejects a stale move and the refreshed order can be edited', async ({
  page,
  context,
}) => {
  await page.goto('/tasks');
  await create(page, 'One');
  await create(page, 'Two');
  await create(page, 'Three');
  await page.locator('#tasks-sort').click();
  await page.getByRole('menuitemradio', { name: /^Manual/ }).click();
  const rows = page.locator('a[data-task-id]');
  const [top, middle, bottom] = await rows.allTextContents();
  const moveDown = async (name: string) => {
    await page
      .getByRole('button', { name: 'Reorder · ' + name })
      .press('ArrowDown');
  };
  await moveDown(top);
  await expect(rows).toHaveText([middle, top, bottom]);

  const peer = await context.newPage();
  await peer.goto('/tasks');
  await peer.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('doop-development-v6');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['control', 'taskOrders'], 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        const head = tx.objectStore('control');
        const orders = tx.objectStore('taskOrders');
        const read = head.get('head');
        read.onsuccess = () => {
          const marker = read.result;
          const order = orders.get('pending');
          order.onsuccess = () => {
            marker.revision++;
            marker.data.workspace.sourceRevision++;
            marker.data.workspace.snapshotId = crypto.randomUUID();
            head.put(marker, 'head');
            orders.put(
              {
                value: {
                  group: 'pending',
                  revision: marker.data.workspace.sourceRevision,
                  ids: [...order.result.value.ids].reverse(),
                },
              },
              'pending',
            );
          };
        };
      });
    } finally {
      db.close();
    }
  });
  await expect(rows).toHaveText([middle, top, bottom]);
  await moveDown(middle);
  await expect(page.getByRole('alert')).toContainText('The task order changed');
  await expect(rows).toHaveText([bottom, top, middle]);
  await moveDown(bottom);
  await expect(rows).toHaveText([top, bottom, middle]);
});

test('description and tag drafts recover independently after refresh', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    const store = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (
        this.name === 'taskDetails' &&
        sessionStorage.getItem('fail-task-details')
      )
        throw new DOMException(
          'Injected Task Details failure',
          'QuotaExceededError',
        );
      return store.call(this, value, key);
    };
  });
  await page.goto('/tasks');
  await create(page, 'Drafts');
  const link = page.getByRole('link', { name: 'Drafts', exact: true });
  const url = (await link.getAttribute('href'))!;
  await link.click();
  const detail = page.locator('app-task-details');
  await page.evaluate(() => sessionStorage.setItem('fail-task-details', 'yes'));
  await detail.getByRole('button', { name: 'Edit description' }).click();
  await detail
    .getByRole('textbox', { name: 'Description' })
    .fill('Keep these notes');
  await expect(
    detail.getByRole('alert').filter({ hasText: 'Changes couldn’t be saved.' }),
  ).toBeVisible();
  await detail.getByRole('button', { name: 'Edit tags' }).click();
  await detail.getByRole('textbox', { name: 'Tags' }).fill('Draft tag');
  await expect(
    detail.getByRole('alert').filter({ hasText: 'Changes couldn’t be saved.' }),
  ).toHaveCount(2);
  await page.evaluate(() => sessionStorage.removeItem('fail-task-details'));
  await page.reload();
  for (const [field, value] of [
    ['Description', 'Keep these notes'],
    ['Tags', 'Draft tag'],
  ]) {
    const recovery = detail.getByRole('region', {
      name: 'Recover draft · ' + field,
    });
    await expect(recovery).toContainText(value);
    await recovery.getByRole('button', { name: 'Restore draft' }).click();
    await expect(detail.getByRole('textbox', { name: field })).toBeFocused();
    await detail.getByRole('button', { name: 'Apply draft' }).click();
    await expect(recovery).toHaveCount(0);
  }
  const peer = await context.newPage();
  await peer.goto(url);
  await expect(
    peer.getByText('Keep these notes', { exact: true }),
  ).toBeVisible();
  await expect(
    peer.locator('app-task-details').getByText('Draft tag', { exact: true }),
  ).toBeVisible();
});
