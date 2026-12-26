import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { decodeRecoveryPortable } from '../src/app/core/workspace-v6/codec';
import { openSettings } from './shell-actions';

test.use({ timezoneId: 'UTC' });

const saturday = '2026-12-19';
const sunday = '2026-12-20';
const noon = (day: string) => new Date(day + 'T12:00:00Z');
const dayButton = (page: Page, date: string) =>
  page.locator('.history-day[data-date="' + date + '"]');
const progress = (page: Page) =>
  page.getByRole('region', { name: 'Completion history' });

async function configure(page: Page, target: string, unit: string) {
  await page.getByRole('button', { name: 'Edit habit', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit habit' });
  await dialog.getByLabel('Daily target').fill(target);
  await dialog.getByLabel('Unit', { exact: true }).fill(unit);
  await dialog.getByRole('button', { name: 'Save habit', exact: true }).click();
  return dialog;
}

async function log(page: Page, amount: string, action = 'Add progress') {
  const button = progress(page).getByRole('button', {
    name: action,
    exact: true,
  });
  await button.click();
  await progress(page).getByLabel('Amount', { exact: true }).fill(amount);
  await button.click();
  await expect(
    progress(page).getByLabel('Amount', { exact: true }),
  ).toBeHidden();
}

test('unit conversions and confirmed resets preserve the original day records and survive native recovery', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(180_000);
  await page.clock.setFixedTime(noon(sunday));
  await page.goto('/habits');
  await page.getByRole('button', { name: 'Add habit', exact: true }).click();
  const creation = page.getByRole('dialog', { name: 'Create habit' });
  await creation.getByLabel('Habit name').fill('Drink water');
  await creation.locator('summary').click();
  await creation.getByLabel('Start date').fill(saturday);
  await creation.getByLabel('Measurable', { exact: true }).check();
  await creation.getByLabel('Target').fill('1');
  await creation.getByLabel('Unit', { exact: true }).fill('L');
  await creation.getByRole('radio', { name: 'Custom' }).check();
  await creation.getByLabel('Flexible days per week').check();
  await creation.getByLabel('Days per week', { exact: true }).fill('2');
  await creation
    .getByRole('button', { name: 'Create Habit', exact: true })
    .click();
  await expect(creation).toBeHidden();
  await page.getByRole('tab', { name: 'All habits' }).click();
  await page
    .getByRole('link', { name: 'Open habit details: Drink water' })
    .click();

  await dayButton(page, saturday).press('Enter');
  await log(page, '1.125');
  await dayButton(page, sunday).press('Enter');
  await log(page, '1.234');
  await expect(progress(page)).toContainText('2/2 days this week');

  const peer = await context.newPage();
  await peer.clock.setFixedTime(noon(sunday));
  await peer.goto('/overview');
  await expect(peer.getByText('1.234 / 1 L', { exact: true })).toBeVisible();
  const equivalent = await configure(page, '1000', 'mL');
  await expect(equivalent).toBeHidden();
  await expect(progress(page)).toContainText('1,234 / 1,000 mL');
  await expect(
    peer.getByText('1,234 / 1,000 mL', { exact: true }),
  ).toBeVisible();
  const incompatible = await configure(page, '3', 'bottles');
  const confirm = incompatible.getByRole('button', {
    name: 'Change unit and restart today',
  });
  await expect(incompatible.getByRole('alert')).toContainText(
    'restart today at zero',
  );
  await expect(confirm).toBeFocused();
  await confirm.press('Enter');
  await expect(incompatible).toBeHidden();
  await expect(progress(page)).toContainText('0 / 3 bottles');
  await expect(progress(page)).toContainText('1/2 days this week');
  await expect(peer.getByText('0 / 3 bottles', { exact: true })).toBeVisible();
  await dayButton(page, saturday).press('Enter');
  await log(page, '0.875', 'Edit total');
  await expect(progress(page)).toContainText('0.875 / 1 L');
  await dayButton(page, sunday).press('Enter');
  await expect(progress(page)).toContainText('0/2 days this week');

  await openSettings(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const bytes = await readFile(await (await download).path());
  const decoded = await decodeRecoveryPortable(
    new Blob([new Uint8Array(bytes)]),
  );
  expect(decoded.extensions.habitDayTotals).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ date: saturday, total: 875 }),
      expect.objectContaining({
        date: sunday,
        total: 0,
        previousUnits: [
          expect.objectContaining({
            total: 1234,
            target: { value: 1000, unit: { id: 'L', label: 'L' } },
          }),
          expect.objectContaining({
            total: 1234000,
            target: { value: 1000000, unit: { id: 'mL', label: 'mL' } },
          }),
        ],
      }),
    ]),
  );

  const restored = await browser.newContext({ timezoneId: 'UTC' });
  try {
    const copy = await restored.newPage();
    await copy.clock.setFixedTime(noon(sunday));
    await copy.goto('/overview');
    await openSettings(copy);
    await copy.getByLabel('JSON backup file').setInputFiles({
      name: 'd6-habit.json',
      mimeType: 'application/json',
      buffer: bytes,
    });
    await expect(
      copy.getByRole('heading', { name: 'Backup validated' }),
    ).toBeVisible();
    await copy.getByRole('button', { name: 'Protected Replace' }).click();
    await copy
      .getByRole('dialog', { name: 'Protected Replace' })
      .getByRole('button', { name: 'Confirm', exact: true })
      .click();
    await expect(
      copy.getByText('The operation was confirmed in storage.'),
    ).toBeVisible();
    await copy.keyboard.press('Escape');
    await expect(
      copy.getByText('0 / 3 bottles', { exact: true }),
    ).toBeVisible();
    await expect(
      copy.getByText('0/2 days this week', { exact: true }),
    ).toBeVisible();
  } finally {
    await restored.close();
  }
});
