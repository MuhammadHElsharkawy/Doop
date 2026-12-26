import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { expect, test } from '@playwright/test';
import { decodeRecoveryPortable } from '../src/app/core/workspace-v6/codec';
import type {} from './portable-v3/entry';
import { openSettings } from './shell-actions';

test.use({ timezoneId: 'UTC' });

test('tracks fractional flexible-weekly progress across dates and preserves the portable workspace', async ({
  page,
  context,
}) => {
  await page.clock.install({ time: new Date('2026-12-20T12:00:00Z') });
  await page.goto('/habits');
  await page.getByRole('button', { name: 'Add habit', exact: true }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Habit name').fill('Water');
  await form.locator('summary').click();
  await form.getByLabel('Start date').fill('2026-12-19');
  await form.getByLabel('Measurable', { exact: true }).check();
  await form.getByLabel('Target').fill('2');
  await form.getByLabel('Unit', { exact: true }).fill('liters');
  await form.getByRole('button', { name: /Choose an icon/ }).click();
  await form.getByRole('button', { name: 'Book', exact: true }).click();
  await form.getByRole('radio', { name: 'Custom' }).check();
  await form.getByLabel('Flexible days per week').check();
  await form.getByLabel('Days per week', { exact: true }).fill('1');
  await form.getByRole('button', { name: 'Create Habit', exact: true }).click();
  await expect(form).toBeHidden();

  const progress = page
    .locator('app-habit-progress')
    .filter({ hasText: 'liters' });
  await expect(progress).toContainText('0 / 2 liters');
  await progress.getByRole('button', { name: 'Add progress' }).click();
  await progress.getByLabel('Amount').fill('0.125');
  await progress.getByRole('button', { name: 'Add progress' }).click();
  await expect(progress).toContainText('0.125 / 2 liters');
  await progress.getByRole('button', { name: 'Edit total' }).click();
  await progress.getByLabel('Amount').fill('2.375');
  await progress.getByRole('button', { name: 'Edit total' }).click();
  await expect(progress).toContainText('2.375 / 2 liters');
  await expect(progress).toContainText('1/1 days this week');

  const peer = await context.newPage();
  await peer.clock.install({ time: new Date('2026-12-20T12:00:00Z') });
  await peer.goto('/overview');
  await expect(peer.getByText('2.375/2 liters')).toBeVisible();
  await page.reload();
  await expect(progress).toContainText('2.375 / 2 liters');

  await openSettings(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const bytes = await readFile(await (await download).path());
  const source = await decodeRecoveryPortable(
    new Blob([new Uint8Array(bytes)]),
  );
  const habit = source.base.habits.find(({ name }) => name === 'Water')!;
  expect(source.extensions.habitIcons).toMatchObject([
    { habitId: habit.id, iconKey: 'book' },
  ]);
  expect(source.extensions.habitRules).toMatchObject([
    {
      habitId: habit.id,
      kind: 'measurable',
      schedule: { kind: 'flexible-weekly', days: 1 },
      target: { value: 2000 },
    },
  ]);
  expect(source.extensions.habitDayTotals).toMatchObject([
    { habitId: habit.id, date: '2026-12-20', total: 2375 },
  ]);
  expect(source.base.completions).toHaveLength(0);

  await page.close();
  const [artifact] = (
    await build({
      bundle: true,
      platform: 'browser',
      write: false,
      entryPoints: ['e2e/portable-v3/entry.ts'],
    })
  ).outputFiles;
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
    name: 'd2.json',
    mimeType: 'application/json',
    buffer: bytes,
  });
  const equivalent =
    await test.step('Recover and canonically re-export in an isolated native database', () =>
      peer.evaluate(async () => {
        const file = document.querySelector('input')!.files![0];
        const name = 'doop-h8a-' + crypto.randomUUID();
        const db = await window.doopH8a.openFixture(name);
        try {
          await db.recover(file, null, undefined, undefined, 'recovery');
          return (
            (await (
              await db.export(undefined, undefined, 'recovery')
            ).text()) === (await file.text())
          );
        } finally {
          db.close();
        }
      }));
  expect(equivalent).toBe(true);
});

test('applies target and type changes to today, retains prior quantities, and clears history explicitly', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  await page.goto('/habits');
  await page.getByRole('button', { name: 'Add habit', exact: true }).click();
  const create = page.getByRole('dialog', { name: 'Create habit' });
  await create.getByLabel('Habit name').fill('Reading');
  await create.locator('summary').click();
  await create.getByLabel('Start date').fill('2026-12-19');
  await create.getByLabel('Measurable', { exact: true }).check();
  await create.getByLabel('Target').fill('20');
  await create.getByLabel('Unit', { exact: true }).fill('pages');
  await create.getByRole('button', { name: 'Create Habit' }).click();
  await expect(create).toBeHidden();

  await page.getByRole('tab', { name: 'All habits' }).click();
  await page.getByRole('link', { name: 'Open habit details: Reading' }).click();
  const yesterday = page.locator('.history-day[data-date="2026-12-19"]');
  const today = page.locator('.history-day[data-date="2026-12-20"]');
  const log = async (amount: string) => {
    await page
      .getByRole('button', { name: 'Add progress', exact: true })
      .click();
    await page.getByLabel('Amount', { exact: true }).fill(amount);
    await page
      .getByRole('button', { name: 'Add progress', exact: true })
      .click();
  };
  await yesterday.click();
  await log('20.125');
  await expect(yesterday).toHaveAttribute('data-state', 'done');
  await today.click();
  await log('15');
  await expect(today).toHaveAttribute('data-state', 'incompleteDate');
  await page.getByRole('button', { name: 'Edit habit', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Edit habit' });
  await edit.getByLabel('Daily target').fill('10');
  await edit.getByRole('button', { name: 'Save habit' }).click();
  await expect(edit).toBeHidden();
  await expect(today).toHaveAttribute('data-state', 'done');
  await yesterday.click();
  await expect(
    page.getByText('20.125 / 20 pages', { exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Restore', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Archive', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Edit habit', exact: true }).click();
  await edit.getByLabel('Binary', { exact: true }).check();
  await edit.getByRole('button', { name: 'Save habit' }).click();
  await expect(edit).toBeHidden();
  await today.click();
  await expect(today).toHaveAttribute('data-state', 'incompleteDate');
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await expect(today).toHaveAttribute('data-state', 'done');
  await yesterday.click();
  await expect(
    page.getByText('20.125 / 20 pages', { exact: true }),
  ).toBeVisible();

  await page
    .getByRole('button', { name: 'Clear completion history', exact: true })
    .click();
  const clear = page.getByRole('dialog', { name: 'Clear completion history' });
  await expect(clear.getByText(/permanently removes/)).toBeVisible();
  await clear.getByRole('button', { name: 'Clear completion history' }).click();
  await expect(clear).toBeHidden();
  await expect(yesterday).toHaveAttribute('data-state', 'beforeTracking');
  await expect(today).toHaveAttribute('data-state', 'incompleteDate');
  await openSettings(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const bytes = await readFile(await (await download).path());
  const model = await decodeRecoveryPortable(new Blob([new Uint8Array(bytes)]));
  expect(model.base.completions).toHaveLength(0);
  expect(model.extensions.habitDayTotals).toHaveLength(0);
  expect(model.extensions.habitHistoryEpochs).toMatchObject([
    { epoch: 1, trackingFrom: '2026-12-20' },
  ]);
});

test('manual tracking order reloads and stays portable through completion and Undo', async ({
  page,
  context,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  await page.goto('/habits');
  for (const name of ['First walk', 'Second walk']) {
    await page.getByRole('button', { name: 'Add habit', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Create habit' });
    await form.getByLabel('Habit name').fill(name);
    await form
      .getByRole('button', { name: 'Create Habit', exact: true })
      .click();
    await expect(form).toBeHidden();
  }
  const rows = page.locator('.day-check[data-habit-id]');
  await expect(rows).toHaveText([/First walk/, /Second walk/]);
  await page
    .getByRole('button', { name: 'Move down · First walk', exact: true })
    .press('Enter');
  await expect(rows).toHaveText([/Second walk/, /First walk/]);
  const peer = await context.newPage();
  await peer.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  await peer.goto('/habits');
  await expect(peer.locator('.day-check[data-habit-id]')).toHaveText([
    /Second walk/,
    /First walk/,
  ]);
  await page
    .getByRole('button', { name: 'Complete · Second walk', exact: true })
    .click();
  await expect(rows).toHaveText([/First walk/, /Second walk/]);
  await page
    .getByRole('button', { name: 'Undo completion · Second walk', exact: true })
    .click();
  await expect(rows).toHaveText([/Second walk/, /First walk/]);
  await page.reload();
  await expect(rows).toHaveText([/Second walk/, /First walk/]);
  await openSettings(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const bytes = await readFile(await (await download).path());
  const model = await decodeRecoveryPortable(new Blob([new Uint8Array(bytes)]));
  expect(
    model.extensions.habitOrder?.ids.map(
      (id) => model.base.habits.find((habit) => habit.id === id)?.name,
    ),
  ).toEqual(['Second walk', 'First walk']);
});

test('serializes cross-tab increments and rejects an absolute correction based on an older total', async ({
  page,
  context,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  await page.goto('/habits');
  await page.getByRole('button', { name: 'Add habit', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Create habit' });
  await form.getByLabel('Habit name').fill('Cross-tab water');
  await form.getByLabel('Measurable', { exact: true }).check();
  await form.getByLabel('Target').fill('2');
  await form.getByLabel('Unit', { exact: true }).fill('liters');
  await form.getByRole('button', { name: 'Create Habit', exact: true }).click();
  await expect(form).toBeHidden();

  const peer = await context.newPage();
  await peer.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  await peer.goto('/overview');
  const begin = async (
    target: typeof page,
    operation: string,
    amount: string,
  ) => {
    if (target === peer) {
      await peer
        .getByRole('button', { name: 'Log progress · Cross-tab water' })
        .click();
      const dialog = peer.getByRole('dialog');
      if (operation === 'Edit total')
        await dialog.getByRole('button', { name: operation }).click();
      await dialog.getByRole('textbox').fill(amount);
      return;
    }
    await target.getByRole('button', { name: operation, exact: true }).click();
    await target.getByLabel('Amount', { exact: true }).fill(amount);
  };
  const submit = (target: typeof page, operation: string) => {
    const name =
      target === peer
        ? operation === 'Edit total'
          ? 'Update total'
          : 'Add'
        : operation;
    return target.getByRole('button', { name, exact: true }).click();
  };
  await begin(page, 'Add progress', '0.25');
  await begin(peer, 'Add progress', '0.5');
  await submit(page, 'Add progress');
  await expect(peer.getByText('0.25/2 liters', { exact: true })).toBeVisible();
  await submit(peer, 'Add progress');
  await expect(
    page.getByText('0.75 / 2 liters', { exact: true }),
  ).toBeVisible();

  await begin(peer, 'Edit total', '6');
  await begin(page, 'Add progress', '1');
  await submit(page, 'Add progress');
  await expect(peer.getByText('1.75/2 liters', { exact: true })).toBeVisible();
  await submit(peer, 'Edit total');
  await expect(
    peer.locator('app-habit-progress').getByRole('alert'),
  ).toBeVisible();
  await expect(peer.getByText('1.75/2 liters', { exact: true })).toBeVisible();
  await expect(peer.getByLabel('Corrected total')).toHaveValue('6');
  await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'));
  await page.goto('/progress');
  await expect(
    page
      .getByText('Habit consistency', { exact: true })
      .first()
      .locator('..')
      .locator('dd'),
  ).toHaveText('87.5%');
});
