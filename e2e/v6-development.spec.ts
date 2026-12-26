import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  decodeRecoveryPortable,
  encodeRecoveryPortable,
} from '../src/app/core/workspace-v6/codec';
import { openSettings } from './shell-actions';

test('development v6 copies legacy workspace without altering it and exports portable v3', async ({
  page,
  context,
}) => {
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Add task', exact: true }).waitFor();
  await page.evaluate(async () => {
    const now = '2026-02-04T12:00:00.000Z';
    const names = [
      'tasks',
      'habits',
      'schedules',
      'completions',
      'sessions',
      'activeSession',
      'cycle',
      'settings',
      'metadata',
    ];
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('doop-workspace', 5);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of names) db.createObjectStore(name, { keyPath: 'id' });
        request
          .transaction!.objectStore('completions')
          .createIndex('byOccurrence', ['habitId', 'scheduledDate'], {
            unique: true,
          });
        request
          .transaction!.objectStore('schedules')
          .createIndex('byHabit', 'habitId');
        request.transaction!.objectStore('metadata').add({
          id: 'workspace',
          generation: 4,
          revision: 9,
          preferences: null,
        });
        request.transaction!.objectStore('tasks').add({
          id: 'legacy-check',
          title: 'Copy this legacy task',
          priority: 'medium',
          dueDate: null,
          expectedSessions: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          completedAt: null,
          status: 'pending',
        });
        request.transaction!.objectStore('cycle').add({
          id: 'cycle',
          completedFocusSessions: 3,
          pendingBreak: null,
          revision: 'legacy-cycle',
        });
      };
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  });

  await page.goto('/tasks?developmentWorkspace=legacy-copy');
  await page
    .getByRole('link', { name: 'Copy this legacy task', exact: true })
    .click();
  await page.getByRole('button', { name: 'Edit task title' }).click();
  const title = page.getByRole('textbox', { name: 'Task title' });
  await title.fill('Edited in development v6');
  await title.press('Enter');
  await expect(page.getByText('Title saved.')).toBeVisible();
  await page.reload();
  await page.goto('/tasks');
  await expect(
    page.getByRole('link', { name: 'Edited in development v6' }),
  ).toBeVisible();

  const peer = await context.newPage();
  await peer.goto('/tasks');
  await expect(
    peer.getByRole('link', { name: 'Edited in development v6' }),
  ).toHaveCount(0);
  const versions = await page.evaluate(async () => {
    const root = 'doop-development-v6-legacy-copy';
    async function read(name: string, store: string, key: string) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(name);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const value = await new Promise((resolve, reject) => {
          const request = db.transaction(store).objectStore(store).get(key);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        return { version: db.version, value };
      } finally {
        db.close();
      }
    }
    return Promise.all([
      read('doop-workspace', 'tasks', 'legacy-check'),
      read(root, 'control', 'head'),
    ]);
  });
  expect(versions[0]).toMatchObject({
    version: 5,
    value: { title: 'Copy this legacy task' },
  });
  expect(versions[1]).toMatchObject({
    version: 6,
    value: { protocol: 'doop-h8b-portable-2', generation: 5 },
  });

  await openSettings(page);
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const path = await (await file).path();
  const bytes = await readFile(path);
  const model = await decodeRecoveryPortable(new Blob([new Uint8Array(bytes)]));
  expect(model.base.tasks).toMatchObject([
    { id: 'legacy-check', title: 'Edited in development v6' },
  ]);
  expect(model.extensions.focusCycle).toEqual({
    completedFocusSessions: 3,
    pendingBreak: null,
  });
  expect(await (await encodeRecoveryPortable(model)).text()).toBe(
    bytes.toString(),
  );
  await page.getByLabel('JSON backup file').setInputFiles({
    name: 'v6-test.json',
    mimeType: 'application/json',
    buffer: bytes,
  });
  await expect(
    page.getByRole('heading', { name: 'Backup validated' }),
  ).toBeVisible();
});

test('the five destinations and persistent Focus use the disposable v6 workspace', async ({
  page,
}) => {
  for (const route of ['overview', 'tasks', 'habits', 'progress', 'focus']) {
    await page.goto('/' + route);
    await expect(page.getByRole('main')).toBeVisible();
    await expect(
      page
        .getByRole('link', { name: new RegExp('^' + route + '$', 'i') })
        .first(),
    ).toHaveAttribute('aria-current', 'page');
  }
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Resume', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Resume', exact: true }),
  ).toBeVisible();
});
