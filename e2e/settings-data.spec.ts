import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import {
  decodeRecoveryPortable,
  encodeRecoveryPortable,
} from '../src/app/core/workspace-v6/codec';
import { mixedWorkspace, metrics } from './portable-v3/fixture';
import { openSettings, overviewActions } from './shell-actions';

async function settings(page: Page) {
  await openSettings(page);
  return page.getByRole('dialog', { name: 'Settings', exact: true });
}

async function task(page: Page, title: string) {
  await overviewActions(page).click();
  await page.getByRole('button', { name: 'New Task', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Add task' });
  await editor.getByLabel('Task title').fill(title);
  await editor.getByRole('button', { name: 'Add task' }).click();
  await expect(editor).toBeHidden();
}

function importFile(page: Page, buffer: Buffer | string) {
  return page.getByLabel('JSON backup file').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(buffer),
  });
}

async function exportFile(
  page: Page,
  scope: Page | ReturnType<Page['getByRole']> = page,
) {
  const response = page.waitForEvent('download');
  await scope
    .getByRole('button', { name: 'Export backup', exact: true })
    .click();
  return readFile(await (await response).path());
}

async function allowSimulatedExternalFile(page: Page, corrupt = false) {
  await page.addInitScript((corrupt) => {
    let closed: Blob | undefined;
    let pending: Blob | undefined;
    Object.assign(window, {
      showSaveFilePicker: async () => ({
        async createWritable() {
          return {
            async write(file: Blob) {
              pending = file;
            },
            async close() {
              closed = pending;
            },
            async abort() {
              pending = undefined;
            },
          };
        },
        async getFile() {
          if (!closed) throw new Error('Safety file is not closed');
          return new File(
            [corrupt ? new Blob(['modified']) : closed],
            'external.json',
          );
        },
      }),
    });
  }, corrupt);
}

async function confirmReset(
  page: Page,
  name: 'Clear Productivity Data' | 'Factory Reset',
) {
  await page.getByRole('button', { name, exact: true }).click();
  const dialog = page.getByRole('dialog', { name, exact: true });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  const confirm = dialog.getByRole('button', { name: 'Confirm', exact: true });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Type DELETE to confirm').fill('DELETE');
  await confirm.click();
  return dialog;
}

test('Settings commits preferences across tabs and preserves a paused timer', async ({
  page,
  context,
}) => {
  await page.goto('/focus');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const paused = await page.getByRole('timer').innerText();
  const peer = await context.newPage();
  await peer.goto('/overview');
  const panel = await settings(page);
  await panel.getByRole('radio', { name: 'Dark', exact: true }).check();
  await expect(peer.locator('html')).toHaveAttribute('data-appearance', 'dark');
  const duration = panel.getByLabel('Default focus minutes');
  await duration.fill('45');
  await duration.press('Tab');
  await expect(panel.getByText('Settings saved.')).toBeVisible();
  await panel.getByLabel('Focus alert sound').selectOption('chime');
  await expect(panel.getByLabel('Focus alert sound')).toBeEnabled();
  await panel.getByLabel('Break alert sound').selectOption('soft-tone');
  await expect(panel.getByLabel('Break alert sound')).toBeEnabled();
  const backup = await exportFile(page);
  const model = await decodeRecoveryPortable(
    new Blob([new Uint8Array(backup)]),
  );
  expect(model.extensions.focusCueSettings).toMatchObject({
    focusSound: 'chime',
    breakSound: 'soft-tone',
  });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('timer')).toHaveText(paused);
});

test('reports malformed backups, offers a validated copy, and gates replacement without a safety-file API', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.assign(window, { showSaveFilePicker: undefined }),
  );
  await page.goto('/overview');
  await task(page, 'Keep this task');
  await settings(page);
  await importFile(page, '{ broken');
  await expect(page.getByRole('alert')).toContainText('could not be verified');
  const current = await exportFile(page);
  await importFile(page, current);
  await expect(
    page.getByRole('heading', { name: 'Backup validated' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Download validated Backup v3' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Protected Replace', exact: true })
    .click();
  const replace = page.getByRole('dialog', { name: 'Protected Replace' });
  await expect(replace).toContainText('cannot verify an external safety file');
  await expect(
    replace.getByRole('button', { name: 'Confirm', exact: true }),
  ).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Keep this task', { exact: true })).toBeVisible();
});

test('restores a mixed backup into a verified empty workspace and preserves derived metrics', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.assign(window, { showSaveFilePicker: undefined }),
  );
  const source = mixedWorkspace();
  source.base.settings.preferences.language = 'en';
  source.extensions.focusCycle = null;
  source.extensions.focusCueSettings = {
    revision: source.workspace.sourceRevision,
    focusEnabled: false,
    breakEnabled: true,
    focusSound: 'chime',
    breakSound: 'soft-tone',
    volume: 35,
  };
  const file = await encodeRecoveryPortable(source);
  await page.goto('/overview');
  await settings(page);
  await importFile(page, Buffer.from(await file.arrayBuffer()));
  await expect(
    page.getByRole('heading', { name: 'Backup validated' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Protected Replace', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Protected Replace' });
  await expect(dialog).toContainText('verified empty');
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(
    page.getByText('The operation was confirmed in storage.'),
  ).toBeVisible();
  const restored = await decodeRecoveryPortable(
    new Blob([new Uint8Array(await exportFile(page))]),
  );
  expect(restored.extensions.focusCueSettings).toEqual(
    source.extensions.focusCueSettings,
  );
  await expect(page.getByLabel('Focus alert sound')).toHaveValue('chime');
  await expect(page.getByLabel('Break alert sound')).toHaveValue('soft-tone');
  expect(metrics(restored)).toEqual(metrics(source));
  expect(restored.extensions.taskCompletionEvents).toEqual(
    expect.arrayContaining(source.extensions.taskCompletionEvents),
  );
});

test('merges compatible records after explicit conflict choices and deduplicates the next import', async ({
  page,
}) => {
  await allowSimulatedExternalFile(page);
  await page.goto('/overview');
  const source = mixedWorkspace();
  source.base.settings.preferences.language = 'en';
  source.extensions.focusCycle = null;
  const original = Buffer.from(
    await (await encodeRecoveryPortable(source)).arrayBuffer(),
  );
  await settings(page);
  await importFile(page, original);
  await expect(
    page.getByRole('heading', { name: 'Backup validated' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Protected Replace', exact: true })
    .click();
  await page
    .getByRole('dialog', { name: 'Protected Replace' })
    .getByRole('button', { name: 'Confirm', exact: true })
    .click();
  await expect(
    page.getByText('The operation was confirmed in storage.'),
  ).toBeVisible();

  const alternate = mixedWorkspace(1);
  alternate.base.settings.preferences.language = 'en';
  alternate.extensions.focusCycle = null;
  alternate.base.tasks[1].title = 'Imported wording';
  const next = Buffer.from(
    await (await encodeRecoveryPortable(alternate)).arrayBuffer(),
  );
  for (const expected of [
    'The operation was confirmed in storage.',
    'The compatible records are already present.',
  ]) {
    await importFile(page, next);
    await expect(
      page.getByRole('heading', { name: 'Backup validated' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Merge', exact: true }).click();
    const merge = page.getByRole('dialog', { name: 'Merge', exact: true });
    const confirm = merge.getByRole('button', { name: 'Confirm', exact: true });
    await expect(confirm).toBeDisabled();
    await merge
      .getByRole('button', { name: 'Write and verify safety backup' })
      .click();
    await expect(
      merge.getByText('Safety backup written, closed and verified.'),
    ).toBeVisible();
    for (const choice of await merge
      .getByRole('button', { name: 'Confirm choice', exact: true })
      .all())
      await choice.click();
    await confirm.click();
    await expect(page.getByText(expected, { exact: true })).toBeVisible();
  }
  const merged = await decodeRecoveryPortable(
    new Blob([new Uint8Array(await exportFile(page))]),
  );
  expect(
    merged.base.tasks.filter(({ id }) => id === 'synthetic-0'),
  ).toHaveLength(1);
  expect(
    merged.base.tasks.find(({ id }) => id === source.base.tasks[1].id)?.title,
  ).toBe(source.base.tasks[1].title);
  expect(merged.extensions.taskCompletionEvents).toHaveLength(
    source.extensions.taskCompletionEvents.length,
  );
});

test('blocks a mismatching external safety file', async ({ page }) => {
  await allowSimulatedExternalFile(page, true);
  await page.goto('/overview');
  await task(page, 'Current only');
  await settings(page);
  await importFile(page, await exportFile(page));
  await expect(
    page.getByRole('heading', { name: 'Backup validated' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Protected Replace', exact: true })
    .click();
  const replace = page.getByRole('dialog', { name: 'Protected Replace' });
  await replace
    .getByRole('button', { name: 'Write and verify safety backup' })
    .click();
  await expect(replace.getByRole('alert')).toContainText(
    'safety file could not be verified',
  );
  await expect(
    replace.getByRole('button', { name: 'Confirm', exact: true }),
  ).toBeDisabled();
});

test('recovers a valid oversized v2 file in Settings and leaves the destination unchanged', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto('/overview');
  await task(page, 'Current workspace remains authoritative');
  await settings(page);
  const backup = mixedWorkspace().base;
  await page.getByLabel('JSON backup file').evaluate((input, source) => {
    if (!(input instanceof HTMLInputElement))
      throw new Error('Missing backup input');
    const transfer = new DataTransfer();
    const chunk = new Blob([' '.repeat(1024 * 1024)]);
    transfer.items.add(
      new File(
        [JSON.stringify(source), ...Array.from({ length: 65 }, () => chunk)],
        'large-v2.json',
        { type: 'application/json' },
      ),
    );
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, backup);
  await expect(
    page.getByRole('heading', { name: 'Backup validated' }),
  ).toBeVisible({ timeout: 65_000 });
  const downloaded = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download validated Backup v3' })
    .click();
  const result = await readFile(await (await downloaded).path());
  const converted = await decodeRecoveryPortable(
    new Blob([new Uint8Array(result)]),
  );
  expect(converted.base.tasks).toEqual(expect.arrayContaining(backup.tasks));
  await page.keyboard.press('Escape');
  await expect(
    page.getByText('Current workspace remains authoritative', { exact: true }),
  ).toBeVisible();
});

test('a paused Focus session blocks destructive actions without losing progress', async ({
  page,
}) => {
  await page.goto('/focus');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const remaining = await page.getByRole('timer').innerText();
  await settings(page);
  const reset = await confirmReset(page, 'Factory Reset');
  await expect(reset.getByRole('alert')).toContainText(
    'Finish or resolve Focus',
  );
  await reset.getByRole('button', { name: 'Cancel' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('timer')).toHaveText(remaining);
});

test('Arabic dark Settings and destructive confirmation reflow with keyboard focus', async ({
  page,
}) => {
  await page.goto('/overview');
  const panel = await settings(page);
  await panel.getByRole('radio', { name: 'Dark', exact: true }).check();
  await panel.getByRole('radio', { name: 'العربية', exact: true }).check();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark');
  const trigger = page.getByRole('button', {
    name: 'إعادة ضبط المصنع',
    exact: true,
  });
  await trigger.press('Enter');
  const reset = page.getByRole('dialog', { name: 'إعادة ضبط المصنع' });
  await expect(
    reset.getByRole('button', { name: 'إلغاء', exact: true }),
  ).toBeFocused();
  await expect(reset.getByLabel('اكتب DELETE للتأكيد')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('a responsive peer blocks clear and keeps its draft', async ({
  page,
  context,
}) => {
  await page.goto('/overview');
  await task(page, 'Current workspace');
  const peer = await context.newPage();
  await peer.goto('/overview');
  await overviewActions(peer).click();
  await peer.getByRole('button', { name: 'New Task', exact: true }).click();
  await peer.getByLabel('Task title').fill('Unsaved in another tab');
  await settings(page);
  const clear = await confirmReset(page, 'Clear Productivity Data');
  await expect(clear.getByRole('alert')).toContainText('Close other tabs');
  await expect(peer.getByLabel('Task title')).toHaveValue(
    'Unsaved in another tab',
  );
  await peer.close();
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const state = await navigator.locks.query();
          return state.held?.filter(
            ({ name }) => name === 'doop-development-v6:live-documents',
          ).length;
        }),
      { timeout: 15_000 },
    )
    .toBe(1);
  await clear.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(
    page.getByText('The operation was confirmed in storage.'),
  ).toBeVisible();
});

test('aborts a failed reset, preserves settings on Clear, and restores defaults on Factory Reset', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add;
    let failed = false;
    IDBObjectStore.prototype.add = function (value, key) {
      const request = add.call(this, value, key);
      if (
        !failed &&
        typeof key === 'string' &&
        key.startsWith('receipt:data:')
      ) {
        failed = true;
        this.transaction.abort();
      }
      return request;
    };
  });
  await page.goto('/overview');
  await task(page, 'Keep until committed');
  const panel = await settings(page);
  await panel.getByRole('radio', { name: 'Dark', exact: true }).check();
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark');
  const clear = await confirmReset(page, 'Clear Productivity Data');
  await expect(clear.getByRole('alert')).toContainText(
    'could not be completed',
  );
  const rollback = await decodeRecoveryPortable(
    new Blob([new Uint8Array(await exportFile(page, clear))]),
  );
  expect(rollback.base.tasks).toMatchObject([
    { title: 'Keep until committed' },
  ]);
  await clear.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(
    page.getByText('The operation was confirmed in storage.'),
  ).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark');
  const cleared = await decodeRecoveryPortable(
    new Blob([new Uint8Array(await exportFile(page))]),
  );
  expect(cleared.base.tasks).toEqual([]);
  expect(cleared.workspace.clearedThrough).toBeDefined();
  await confirmReset(page, 'Factory Reset');
  await expect(
    page.getByText('The operation was confirmed in storage.'),
  ).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute(
    'data-appearance',
    'system',
  );
  const factory = await decodeRecoveryPortable(
    new Blob([new Uint8Array(await exportFile(page))]),
  );
  expect(factory.workspace.clearedThrough).toBeUndefined();
});

test('reconciles a committed reset after reload without erasing new records', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      if (key !== 'doop-development-v6:data-operation') remove.call(this, key);
    };
  });
  await page.goto('/overview');
  await task(page, 'Before recorded clear');
  await settings(page);
  await confirmReset(page, 'Clear Productivity Data');
  await expect(
    page.getByText('The operation was confirmed in storage.'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await task(page, 'Keep after recorded clear');
  await page.reload();
  await expect(
    page.getByText('Keep after recorded clear', { exact: true }),
  ).toBeVisible();
  await settings(page);
  await page.getByRole('button', { name: 'Check operation status' }).click();
  await expect(
    page.getByText('The operation was confirmed in storage.'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.getByText('Keep after recorded clear', { exact: true }),
  ).toBeVisible();
});
