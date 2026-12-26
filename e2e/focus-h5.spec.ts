import { decodeRecoveryPortable } from '../src/app/core/workspace-v6/codec';
import { openSettings } from './shell-actions';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const control = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

async function press(page: Page, name: string) {
  const button = control(page, name);
  await expect(button).toBeEnabled();
  await button.press('Enter');
}

async function customDuration(page: Page, hours: string, minutes: string) {
  await press(page, 'Custom duration');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Hours').fill(hours);
  await dialog.getByLabel('Minutes', { exact: true }).fill(minutes);
  await dialog.getByRole('button', { name: 'Apply' }).press('Enter');
  await expect(dialog).toBeHidden();
}

async function task(page: Page, title: string) {
  await control(page, 'Add task').click();
  const dialog = page.getByRole('dialog', { name: 'Add task' });
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(dialog).toBeHidden();
}

test('paused extension keeps the held time and stops at the eight-hour limit', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-03-09T09:00:00Z') });
  await page.goto('/focus');
  await expect(page.getByRole('timer')).toHaveAttribute('dir', 'ltr', {
    timeout: 15_000,
  });
  await customDuration(page, '7', '55');
  await press(page, 'Start');
  await expect(control(page, 'Pause')).toBeVisible();
  await page.clock.fastForward(2_000);
  await press(page, 'Pause');
  await expect(control(page, 'Resume')).toBeVisible();
  await press(page, 'Add 5 minutes');
  await expect(control(page, 'Add 5 minutes')).toBeDisabled();
  await expect(
    page.getByText('This session cannot be extended beyond 8 hours.'),
  ).toBeVisible();
  const held = await page.getByRole('timer').textContent();
  await page.clock.fastForward(10_000);
  await expect(page.getByRole('timer')).toHaveText(held?.trim() ?? '');
  await page.reload();
  await expect(control(page, 'Resume')).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText(held?.trim() ?? '');
});

test('reassigns a single running and paused timer, then queues the next task during a manual break', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-03-09T09:00:00Z') });
  await page.goto('/tasks');
  await task(page, 'Initial task');
  await task(page, 'Final task');
  await page.getByRole('link', { name: 'Focus', exact: true }).first().click();
  await customDuration(page, '0', '5');
  const timer = page.getByRole('timer');
  await page
    .getByLabel('Task (optional)', { exact: true })
    .selectOption({ label: 'Initial task' });
  await expect(control(page, 'Start')).toBeVisible();
  await press(page, 'Start');
  await expect(control(page, 'Pause')).toBeVisible();
  const currentTask = page.getByLabel('Current task (optional)', {
    exact: true,
  });
  await page.clock.fastForward(10_000);
  await currentTask.selectOption({ label: 'Final task' });
  await expect(currentTask.locator('option:checked')).toHaveText('Final task');
  await expect(timer).toHaveText(/^\s*04:/);
  await press(page, 'Pause');
  await expect(control(page, 'Resume')).toBeVisible();
  await currentTask.selectOption({ label: 'Initial task' });
  await expect(currentTask.locator('option:checked')).toHaveText(
    'Initial task',
  );
  await currentTask.selectOption({ label: 'Final task' });
  await expect(currentTask.locator('option:checked')).toHaveText('Final task');
  await press(page, 'Resume');
  await expect(control(page, 'Pause')).toBeVisible();
  await page.clock.fastForward(300_000);
  await expect(control(page, 'Start break')).toBeVisible();
  await expect(
    page.getByText('Focus session completed and saved.'),
  ).toBeVisible();
  const history = page.getByRole('region', { name: 'Focus history' });
  await expect(history.getByText('Final task', { exact: true })).toBeVisible();
  const queued = page.getByLabel('Next Focus task (optional)', { exact: true });
  await queued.selectOption({ label: 'Initial task' });
  await expect(queued.locator('option:checked')).toHaveText('Initial task');
  await expect(control(page, 'Start break')).toBeEnabled();
  await page.reload();
  await expect(queued.locator('option:checked')).toHaveText('Initial task');
  await press(page, 'Start break');
  await expect(control(page, 'Pause')).toBeVisible();
  await press(page, 'Skip break');
  await expect(control(page, 'Start')).toBeVisible();
  await expect(
    page
      .getByLabel('Task (optional)', { exact: true })
      .locator('option:checked'),
  ).toHaveText('Initial task');
  await expect(history.getByText('Final task', { exact: true })).toBeVisible();
  await openSettings(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const backup = await readFile(await (await download).path());
  const migrated = await decodeRecoveryPortable(
    new Blob([new Uint8Array(backup)]),
  );
  expect(migrated.base.sessions).toHaveLength(1);
  const [session] = migrated.base.sessions;
  expect(session.actualDurationSeconds).toBe(300);
  expect(migrated.extensions.focusEvidence).toHaveLength(1);
  const [evidence] = migrated.extensions.focusEvidence;
  expect(evidence.sessionId).toBe(session.id);
  expect(
    evidence.segments.reduce((ms, segment) => ms + segment.focusedMs, 0),
  ).toBe(300_000);
  expect(migrated.extensions.focusCycle?.completedFocusSessions).toBe(1);
});

test('a real Chromium restart preserves a paused Stopwatch without crediting closed time', async ({
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium' || info.project.name !== 'chromium-desktop',
    'Disposable Chromium restart',
  );
  const { chromium } = await import('@playwright/test');
  const options = { baseURL: info.project.use.baseURL };
  const profile = info.outputPath('disposable-profile');
  let context = await chromium.launchPersistentContext(profile, options);
  try {
    let page = context.pages()[0];
    await page.clock.install({ time: new Date('2026-03-09T09:00:00Z') });
    await page.goto('/focus');
    await control(page, 'Stopwatch').press('Enter');
    await control(page, 'Start').press('Enter');
    await expect(control(page, 'Pause')).toBeVisible();
    await page.clock.fastForward(65_000);
    await control(page, 'Pause').press('Enter');
    await expect(control(page, 'Resume')).toBeVisible();
    const held = (await page.getByRole('timer').textContent())?.trim() ?? '';
    expect(held).toMatch(/^01:0/);
    await context.close();

    context = await chromium.launchPersistentContext(profile, options);
    page = context.pages()[0];
    await page.clock.setFixedTime(new Date('2026-03-09T10:00:00Z'));
    await page.goto('/focus');
    await expect(control(page, 'Resume')).toBeVisible();
    await expect(page.getByRole('timer')).toHaveText(held);
    await control(page, 'Stop').press('Enter');
    await control(page, 'Save session').press('Enter');
    await expect(page.getByText('Stopwatch session saved.')).toBeVisible();
    await expect(
      page.getByText('Pomodoros in this cycle: 0 of 4'),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});
