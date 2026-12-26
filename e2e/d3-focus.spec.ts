import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { expect, test, type Page } from '@playwright/test';
import { decodeRecoveryPortable } from '../src/app/core/workspace-v6/codec';
import type {} from './portable-v3/entry';
import { openSettings } from './shell-actions';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const history = (page: Page) =>
  page.getByRole('region', { name: 'Focus history' });

async function backup(page: Page) {
  await openSettings(page);
  const file = page.waitForEvent('download');
  await button(page, 'Export backup').click();
  const bytes = await readFile(await (await file).path());
  return {
    bytes,
    model: await decodeRecoveryPortable(new Blob([new Uint8Array(bytes)])),
  };
}

test.use({ timezoneId: 'UTC' });

async function controlTime(page: Page, start: string) {
  await page.clock.setFixedTime(new Date(start));
  await page.addInitScript(() => {
    const origin = Date.now();
    performance.now = () => Date.now() - origin;
  });
}

test('Interrupted Focus splits around midnight, excludes a pause, and survives portable deletion and Undo', async ({
  page,
  context,
}) => {
  await controlTime(page, '2026-12-19T23:40:00Z');
  await page.goto('/focus');
  await button(page, '60 min').click();
  await expect(page.getByRole('timer')).toHaveText('01:00:00');
  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-20T00:00:00Z'));
  await button(page, 'Pause').click();
  await expect(button(page, 'Resume')).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-20T00:10:00Z'));
  await button(page, 'Resume').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-20T00:40:00Z'));
  await expect(button(page, 'Stop')).toBeEnabled();
  await button(page, 'Stop').press('Enter');
  await expect(page.getByText('Interrupted session saved.')).toBeVisible();
  await expect(page.getByText('Pomodoros in this cycle: 0 of 4')).toBeVisible();
  await expect(page.getByText('30 min', { exact: true })).toBeVisible();
  await history(page)
    .getByRole('button', { name: /Delete session/ })
    .press('Enter');
  const confirmation = page.getByRole('dialog', {
    name: 'Delete this focus session?',
  });
  await expect(
    confirmation.getByRole('button', { name: 'Cancel' }),
  ).toBeFocused();
  await confirmation
    .getByRole('button', { name: 'Delete session' })
    .press('Enter');
  await expect(history(page).getByText('Session deleted.')).toBeVisible();
  await expect(history(page).getByRole('listitem')).toHaveCount(0);
  await expect(page.getByText('0 sec', { exact: true })).toBeVisible();

  const { bytes, model } = await backup(page);
  expect(model.base.sessions).toMatchObject([
    { type: 'timer', status: 'partial', actualDurationSeconds: 3000 },
  ]);
  const sessionId = model.base.sessions[0].id;
  expect(model.extensions.focusEvidence).toMatchObject([
    {
      sessionId,
      segments: [
        { date: '2026-12-19', focusedMs: 1_200_000 },
        {
          date: '2026-12-20',
          focusedMs: 1_800_000,
          from: '2026-12-20T00:10:00.000Z',
        },
      ],
    },
  ]);
  expect(model.extensions.focusTombstones).toMatchObject([
    { sessionId, deletedAt: '2026-12-20T00:40:00.000Z' },
  ]);
  expect(model.extensions.focusCycle).toBeNull();
  await page.keyboard.press('Escape');
  await history(page)
    .getByRole('button', { name: 'Undo', exact: true })
    .press('Enter');
  await expect(history(page).getByText('Session restored.')).toBeVisible();
  await expect(history(page).getByRole('listitem')).toHaveCount(1);
  await page.reload();
  await expect(
    history(page).getByText('Interrupted', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('30 min', { exact: true })).toBeVisible();

  const [artifact] = (
    await build({
      bundle: true,
      platform: 'browser',
      write: false,
      entryPoints: ['e2e/portable-v3/entry.ts'],
    })
  ).outputFiles;
  const peer = await context.newPage();
  const fixture = 'http://127.0.0.1:4399/fixture';
  await peer.route(fixture, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<meta name="doop-h8a" content="http://127.0.0.1:4399"><input type="file">',
    }),
  );
  await peer.goto(fixture);
  await peer.addScriptTag({ content: artifact.text });
  await peer.locator('input').setInputFiles({
    name: 'd3.json',
    mimeType: 'application/json',
    buffer: bytes,
  });
  expect(
    await peer.evaluate(async () => {
      const file = document.querySelector('input')?.files?.[0];
      if (!file) throw new Error('Missing backup fixture');
      const db = await window.doopH8a.openFixture(
        'doop-h8a-' + crypto.randomUUID(),
      );
      try {
        await db.recover(file, null, undefined, undefined, 'recovery');
        return (
          (await (await db.export(undefined, undefined, 'recovery')).text()) ===
          (await file.text())
        );
      } finally {
        db.close();
      }
    }),
  ).toBe(true);
});

test('a failed early-stop write blocks progression; retry keeps the original result', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add;
    let fail = true;
    IDBObjectStore.prototype.add = function (value, key) {
      if (this.name === 'sessions' && fail) {
        fail = false;
        throw new DOMException(
          'Injected session write failure',
          'QuotaExceededError',
        );
      }
      return add.call(this, value, key);
    };
  });
  await controlTime(page, '2026-12-19T12:00:00Z');
  await page.goto('/focus');
  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-19T12:00:42Z'));
  await button(page, 'Stop').click();
  await expect(button(page, 'Retry timer action')).toBeVisible();
  await expect(button(page, 'Pause')).toHaveAttribute('aria-disabled', 'true');
  await expect(history(page).getByRole('listitem')).toHaveCount(0);
  await page.clock.setFixedTime(new Date('2026-12-19T12:01:42Z'));
  await button(page, 'Retry timer action').click();
  await expect(page.getByText('Interrupted session saved.')).toBeVisible();
  const peer = await context.newPage();
  await peer.goto('/focus');
  await expect(history(peer).getByRole('listitem')).toHaveCount(1);
  expect((await backup(page)).model.base.sessions).toMatchObject([
    { status: 'partial', actualDurationSeconds: 42 },
  ]);
});

test('cold restart can save only the last verified Stopwatch checkpoint', async ({
  page,
  context,
}) => {
  await controlTime(page, '2026-12-19T23:58:01Z');
  await page.goto('/focus');
  await button(page, 'Stopwatch').click();
  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-20T00:01:01Z'));
  await expect(page.getByRole('timer')).toHaveText('03:00');
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const result = await new Promise<IDBDatabase>((resolve, reject) => {
          const open = indexedDB.open('doop-development-v6');
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        try {
          return await new Promise<number>((resolve, reject) => {
            const get = result
              .transaction('deviceLocal')
              .objectStore('deviceLocal')
              .get('focus-runtime:1');
            get.onsuccess = () =>
              resolve(get.result?.active?.timing?.elapsedAtAnchorMs ?? 0);
            get.onerror = () => reject(get.error);
          });
        } finally {
          result.close();
        }
      }),
    )
    .toBe(180_000);
  await page.close();
  const reopened = await context.newPage();
  await reopened.clock.setFixedTime(new Date('2026-12-21T12:00Z'));
  await reopened.goto('/focus');
  await expect(reopened.getByText('Session timing is uncertain')).toBeVisible();
  await button(reopened, 'Save verified time').press('Enter');
  await expect(reopened.getByText('Stopwatch session saved.')).toBeVisible();
  const { model } = await backup(reopened);
  expect(model.base.sessions).toMatchObject([
    { type: 'stopwatch', actualDurationSeconds: 180 },
  ]);
  expect(model.extensions.focusEvidence[0].segments).toMatchObject([
    { date: '2026-12-19', focusedMs: 119_000 },
    { date: '2026-12-20', focusedMs: 61_000 },
  ]);
  expect(model.extensions.focusCycle).toBeNull();
});

test('automatic breaks deliver one committed cue per phase and settings synchronize', async ({
  page,
  context,
}) => {
  await controlTime(page, '2026-12-19T12:00:00Z');
  await context.addInitScript(() => {
    class TestNotification {
      static permission = 'default';
      static async requestPermission() {
        TestNotification.permission = 'granted';
        return 'granted';
      }
      constructor(title: string) {
        const previous = JSON.parse(
          localStorage.getItem('test-notifications') ?? '[]',
        );
        localStorage.setItem(
          'test-notifications',
          JSON.stringify([...previous, title]),
        );
      }
    }
    Object.defineProperty(globalThis, 'Notification', {
      value: TestNotification,
    });
  });
  await page.goto('/focus');
  const peer = await context.newPage();
  await controlTime(peer, '2026-12-19T12:00:00Z');
  await peer.goto('/focus');
  await button(page, 'Custom duration').click();
  const duration = page.getByRole('dialog', { name: 'Custom duration' });
  await duration.getByLabel('Hours').fill('0');
  await duration.getByLabel('Minutes', { exact: true }).fill('5');
  await duration.getByRole('button', { name: 'Apply' }).click();
  await expect(duration).toBeHidden();

  await button(page, 'Break settings').click();
  const settings = page.getByRole('dialog', { name: 'Break settings' });
  await settings.getByLabel('Break transition').selectOption('automatic');
  await settings.getByLabel('Short break minutes').fill('1');
  await settings.getByLabel('Focus notification').check();
  await settings.getByLabel('Break notification').check();
  await settings.getByLabel('Break alert sound').selectOption('bell');
  await settings.getByLabel('Alert volume (%)').fill('0');
  await settings
    .getByRole('button', { name: 'Allow browser notifications' })
    .click();
  await expect(
    settings.getByText('Browser notifications are allowed.'),
  ).toBeVisible();
  await settings.getByRole('button', { name: 'Apply' }).click();
  await expect(settings).toBeHidden();
  await button(peer, 'Break settings').click();
  const peerSettings = peer.getByRole('dialog', { name: 'Break settings' });
  await expect(peerSettings.getByLabel('Break alert sound')).toHaveValue(
    'bell',
  );
  await expect(peerSettings.getByLabel('Focus alert sound')).toHaveValue('');
  await expect(peerSettings.getByLabel('Alert volume (%)')).toHaveValue('0');
  await expect(peerSettings.getByLabel('Focus notification')).toBeChecked();
  await expect(peerSettings.getByLabel('Break notification')).toBeChecked();
  await peer.keyboard.press('Escape');

  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-19T12:05:10Z'));
  await expect(
    page.getByRole('heading', { name: 'Short break' }),
  ).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText('00:50');
  await page.clock.setFixedTime(new Date('2026-12-19T12:06:00Z'));
  await expect(button(page, 'Start')).toBeVisible();
  await expect(history(page).getByRole('listitem')).toHaveCount(1);
  await page.reload();
  await expect(button(page, 'Start')).toBeVisible();
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem('test-notifications') ?? '[]'),
    ),
  ).toEqual(['Focus session complete', 'Break complete']);
  const { model } = await backup(page);
  expect(model.extensions.focusCueSettings).toMatchObject({
    focusEnabled: true,
    breakEnabled: true,
    focusSound: null,
    breakSound: 'bell',
    volume: 0,
  });
});
