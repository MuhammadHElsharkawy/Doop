import { expect, test, type Page } from '@playwright/test';
import { readFocus } from './focus-native';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

async function custom(page: Page, hours: string, minutes: string) {
  await button(page, 'Custom duration').click();
  const dialog = page.getByRole('dialog', { name: 'Custom duration' });
  await dialog.getByLabel('Hours').fill(hours);
  await dialog.getByLabel('Minutes').fill(minutes);
  return dialog;
}

async function breaks(page: Page, transition: 'manual' | 'automatic') {
  await button(page, 'Break settings').click();
  const dialog = page.getByRole('dialog', { name: 'Break settings' });
  await dialog.getByLabel('Short break minutes').fill('1');
  await dialog.getByLabel('Long break minutes').fill('2');
  await dialog.getByLabel('Focus sessions before a long break').fill('2');
  await dialog.getByLabel('Break transition').selectOption(transition);
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
}

test('validates break settings and keeps the draft until valid values are saved', async ({
  page,
}) => {
  await page.goto('/focus');
  await button(page, 'Break settings').click();
  const form = page.getByRole('dialog', { name: 'Break settings' });
  for (const [label, bad, message, good] of [
    ['Short break minutes', '61', '1 to 60', '60'],
    ['Long break minutes', '121', '1 to 120', '120'],
    ['Focus sessions before a long break', '13', '1 to 12', '12'],
  ]) {
    await form.getByLabel(label).fill(bad);
    await form.getByRole('button', { name: 'Apply' }).click();
    await expect(form.getByRole('alert')).toContainText(message);
    await expect(form.getByLabel(label)).toBeFocused();
    await form.getByLabel(label).fill(good);
  }
  await form.getByRole('button', { name: 'Apply' }).click();
  await expect(form).toBeHidden();
  await page.reload();
  await button(page, 'Break settings').click();
  await expect(form.getByLabel('Short break minutes')).toHaveValue('60');
  await expect(form.getByLabel('Long break minutes')).toHaveValue('120');
  await expect(
    form.getByLabel('Focus sessions before a long break'),
  ).toHaveValue('12');
});

test('failed Continue keeps the session paused and keyboard Retry resumes it', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    let failed = false;
    IDBObjectStore.prototype.put = function (value, key) {
      if (
        this.name === 'deviceLocal' &&
        value?.active?.status === 'running' &&
        value.active.accumulatedActiveMs > 0 &&
        !failed
      ) {
        failed = true;
        throw new DOMException('Full', 'QuotaExceededError');
      }
      return put.call(this, value, key);
    };
  });
  await page.clock.install();
  await page.goto('/focus');
  await button(page, 'Stopwatch').click();
  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.clock.fastForward(3000);
  await button(page, 'Stop').click();
  const dialog = page.getByRole('dialog', { name: 'Stop stopwatch?' });
  await dialog.getByRole('button', { name: 'Continue session' }).press('Enter');
  await expect(
    page.getByRole('alert').filter({ hasText: 'still paused' }),
  ).toBeVisible();
  expect((await readFocus(page)).active[0].status).toBe('paused');
  await button(page, 'Retry timer action').press('Enter');
  await expect(button(page, 'Pause')).toBeFocused();
  expect((await readFocus(page)).active[0].status).toBe('running');
});

test('settings changed in another tab apply to the next break without changing the active break', async ({
  page,
  context,
}) => {
  await page.clock.install();
  await page.goto('/focus');
  const duration = await custom(page, '0', '5');
  await duration.getByRole('button', { name: 'Apply' }).click();
  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
  const peer = await context.newPage();
  await peer.goto('/focus');
  await expect(button(peer, 'Pause')).toBeVisible();
  await button(peer, 'Break settings').click();
  const settings = peer.getByRole('dialog', { name: 'Break settings' });
  await settings.getByLabel('Short break minutes').fill('2');
  await settings.getByLabel('Break transition').selectOption('automatic');
  await settings.getByRole('button', { name: 'Apply' }).click();
  await expect(settings).toBeHidden();
  await page.bringToFront();
  await page.clock.fastForward(295_000);
  await page.clock.runFor(6000);
  await expect(
    page.getByRole('heading', { name: 'Short break' }),
  ).toBeVisible();
  expect((await readFocus(page)).active[0].plannedDurationMs).toBe(120_000);
  await button(peer, 'Break settings').click();
  await settings.getByLabel('Short break minutes').fill('3');
  await settings.getByRole('button', { name: 'Apply' }).click();
  await expect(settings).toBeHidden();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Short break' }),
  ).toBeVisible();
  expect((await readFocus(page)).active[0].plannedDurationMs).toBe(120_000);
});

test('validates durations, persists selections, extends repeatedly and saves an early stop as Interrupted', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/focus');
  const timer = page.getByRole('timer');
  await button(page, '45 min').click();
  await expect(timer).toHaveText('45:00');
  await button(page, '60 min').click();
  await expect(timer).toHaveText('01:00:00');
  let dialog = await custom(page, '8', '5');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog.getByRole('alert')).toContainText('5 minutes to 8 hours');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(timer).toHaveText('01:00:00');
  dialog = await custom(page, '8', '0');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(timer).toHaveText('08:00:00');
  dialog = await custom(page, '0', '5');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
  await expect(timer).toHaveText('05:00');
  await page.reload();
  await expect(timer).toHaveText('05:00');
  await button(page, 'Start').press('Enter');
  await button(page, 'Add 5 minutes').click();
  await expect
    .poll(async () => (await readFocus(page)).active[0]?.plannedDurationMs)
    .toBe(600_000);
  await button(page, 'Add 5 minutes').click();
  await expect
    .poll(async () => (await readFocus(page)).active[0]?.plannedDurationMs)
    .toBe(900_000);
  await page.clock.fastForward(45_000);
  await button(page, 'Stop').click();
  await expect(page.getByText('Interrupted session saved.')).toBeVisible();
  const data = await readFocus(page);
  expect(data.sessions).toMatchObject([
    { type: 'timer', status: 'partial', plannedDurationSeconds: 900 },
  ]);
  expect(data.sessions[0].actualDurationSeconds).toBeGreaterThanOrEqual(45);
  expect(data.sessions[0].actualDurationSeconds).toBeLessThan(900);
  expect(data.active).toEqual([]);
  expect(data.cycle).toEqual([]);
  expect((await readFocus(page)).sessions).toHaveLength(1);
});

test('persists manual and automatic break choices and skips a long break without altering history', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/focus');
  const customDialog = await custom(page, '0', '5');
  await customDialog.getByRole('button', { name: 'Apply' }).click();
  await breaks(page, 'manual');
  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.clock.fastForward(301_000);
  await expect(button(page, 'Start break')).toBeVisible();
  await page.reload();
  await expect(button(page, 'Start break')).toBeVisible();
  expect((await readFocus(page)).cycle).toMatchObject([
    { completedFocusSessions: 1, pendingBreak: 'short' },
  ]);
  await button(page, 'Skip break').click();
  await expect(button(page, 'Start')).toBeVisible();
  expect((await readFocus(page)).cycle).toMatchObject([
    { completedFocusSessions: 1, pendingBreak: null },
  ]);
  await breaks(page, 'automatic');
  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.clock.fastForward(295_000);
  await page.clock.runFor(6000);
  await expect(page.getByRole('heading', { name: 'Long break' })).toBeVisible();
  expect((await readFocus(page)).active).toMatchObject([
    { type: 'long-break', plannedDurationMs: 120_000 },
  ]);
  await button(page, 'Pause').click();
  await expect(button(page, 'Resume')).toBeVisible();
  await page.reload();
  await expect(button(page, 'Resume')).toBeVisible();
  await button(page, 'Resume').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await button(page, 'Skip break').click();
  await expect(button(page, 'Start')).toBeVisible();
  const saved = await readFocus(page);
  expect(saved.cycle).toMatchObject([
    { completedFocusSessions: 0, pendingBreak: null },
  ]);
  expect(saved.sessions).toMatchObject([
    { type: 'timer', status: 'completed', actualDurationSeconds: 300 },
    { type: 'timer', status: 'completed', actualDurationSeconds: 300 },
  ]);
});

test('retains an uncertain running Stopwatch after closing its tab without crediting the missing interval', async ({
  page,
  context,
}) => {
  await page.clock.install({ time: new Date('2026-11-23T23:59:50Z') });
  await page.goto('/focus');
  await button(page, 'Stopwatch').click();
  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
  const active = (await readFocus(page)).active[0];
  const reopenedAt = new Date(Date.parse(active.startedAt) + 65_000);
  await page.close();
  const reopened = await context.newPage();
  await reopened.clock.setFixedTime(reopenedAt);
  await reopened.goto('/focus');
  await expect(
    reopened.getByRole('heading', { name: 'Stopwatch' }),
  ).toBeVisible();
  await expect(reopened.getByText('Session timing is uncertain')).toBeVisible();
  expect((await readFocus(reopened)).active).toEqual([active]);
  await button(reopened, 'Discard unverified session').click();
  await expect(button(reopened, 'Start')).toBeVisible();
  const data = await readFocus(reopened);
  expect(data.active).toEqual([]);
  expect(data.cycle).toEqual([]);
  expect(data.sessions).toEqual([]);
});

test('a Stopwatch below one minute can be discarded but cannot be saved', async ({
  page,
}) => {
  await page.goto('/focus');
  await button(page, 'Stopwatch').click();
  await page.evaluate(() => {
    const moment = performance.now();
    performance.now = () => moment;
  });
  await button(page, 'Start').press('Enter');
  await expect(button(page, 'Pause')).toBeVisible();
  await button(page, 'Stop').press('Enter');
  const stop = page.getByRole('dialog', { name: 'Stop stopwatch?' });
  await expect(
    stop.getByRole('button', { name: 'Save session' }),
  ).toBeDisabled();
  await stop.getByRole('button', { name: 'Discard' }).press('Enter');
  await expect(stop).toBeHidden();
  expect((await readFocus(page)).sessions).toEqual([]);
});
