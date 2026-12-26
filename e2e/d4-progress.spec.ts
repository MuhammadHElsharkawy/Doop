import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { expect, test, type Page } from '@playwright/test';
import {
  decodeRecoveryPortable,
  encodeRecoveryPortable,
} from '../src/app/core/workspace-v6/codec';
import { overviewActions, openSettings } from './shell-actions';
import type {} from './portable-v3/entry';

test.use({ timezoneId: 'UTC' });

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const region = (page: Page, name: string) =>
  page.getByRole('region', { name, exact: true });
const metric = (page: Page, heading: string, label: string) =>
  region(page, heading)
    .locator('dl > div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');

async function addTask(page: Page, title: string, due?: string) {
  await button(page, 'Add task').click();
  const form = page.getByRole('dialog', { name: 'Add task' });
  await form.getByLabel('Task title').fill(title);
  if (due) await form.getByLabel('Due date').fill(due);
  await form.getByRole('button', { name: 'Add task' }).click();
  await expect(form).toBeHidden();
}

test('Overview keeps all pending tasks and committed task events synchronize to period totals', async ({
  page,
  context,
}) => {
  const now = new Date('2026-12-22T10:00Z');
  await page.clock.setFixedTime(now);
  await page.goto('/tasks');
  for (let i = 1; i <= 6; i++)
    await addTask(
      page,
      'Review topic ' + i,
      i === 1 ? '2026-12-22' : undefined,
    );
  await page
    .getByRole('navigation')
    .getByRole('link', { name: 'Overview' })
    .click();
  const tasks = region(page, 'Today’s Tasks');
  await expect(tasks.getByRole('link', { name: /Review topic/ })).toHaveCount(
    6,
  );
  await expect(tasks.getByRole('link', { name: 'View all tasks' })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('region', { name: 'Focus Goal', exact: true }),
  ).toHaveCount(0);
  const peer = await context.newPage();
  await peer.clock.setFixedTime(now);
  await peer.goto('/progress');
  const count = metric(peer, 'Productivity overview', 'Tasks completed');
  await expect(count).toHaveText('0');
  const complete = tasks.getByRole('button', {
    name: /complete.*Review topic 1/i,
  });
  await complete.click();
  await expect(count).toHaveText('1');
  await expect(metric(page, 'Daily Summary', 'Tasks Completed')).toHaveText(
    '1 of 1',
  );
  await tasks.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(complete).toBeVisible();
  await complete.click();
  await expect(tasks.getByRole('link', { name: /Review topic/ })).toHaveCount(
    5,
  );
  await expect(count).toHaveText('1');
  const period = peer.getByRole('group', { name: 'Period' });
  for (const name of ['Day', 'Month']) {
    await period.getByRole('radio', { name, exact: true }).check();
    await expect(count).toHaveText('1');
  }
  await period
    .getByRole('radio', { name: 'Custom date range', exact: true })
    .check();
  await peer.getByLabel('Start date').fill('2026-12-19');
  await peer.getByLabel('End date').fill('2026-12-22');
  await button(peer, 'Apply dates').click();
  await expect(count).toHaveText('1');
  await overviewActions(page).click();
  await expect(button(page, 'New Task')).toBeVisible();
  await expect(button(page, 'New Habit')).toBeVisible();
  await page.getByRole('link', { name: 'Open Focus', exact: true }).click();
  await expect(button(page, 'Start')).toBeEnabled();
  await expect(button(page, 'Pause')).toHaveCount(0);
});

test('duration goals keep enabled and disabled date versions and verified time is portable', async ({
  page,
  context,
}) => {
  const first = new Date('2026-12-19T11:00Z');
  await page.clock.setFixedTime(first);
  await page.addInitScript(() => {
    const origin = Date.now();
    performance.now = () => Date.now() - origin;
  });
  await page.goto('/focus');
  const target = page.getByLabel('Daily goal in minutes');
  await expect(target).toHaveValue('120');
  const mirror = await context.newPage();
  await mirror.clock.setFixedTime(first);
  await mirror.goto('/overview');
  const focusToday = mirror.getByRole('region', { name: 'Daily Summary' });
  await expect(focusToday).toContainText('2 hr daily goal');
  await target.fill('16');
  await button(page, 'Save goal').click();
  await expect(page.getByRole('alert')).toContainText('steps of 15');
  await target.fill('15');
  await button(page, 'Save goal').click();
  await expect(page.getByText('Daily goal saved.')).toBeVisible();
  await expect(focusToday).toContainText('15 min daily goal');
  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-19T11:20Z'));
  await button(page, 'Stop').click();
  await expect(page.getByText('Interrupted session saved.')).toBeVisible();

  await page.clock.setFixedTime(new Date('2026-12-20T11:00Z'));
  await page.reload();
  await expect(target).toHaveValue('15');
  await page
    .getByRole('checkbox', { name: 'Enable daily focus goal' })
    .uncheck();
  await button(page, 'Save goal').click();
  await expect(page.getByText('Daily goal saved.')).toBeVisible();
  await mirror.clock.setFixedTime(new Date('2026-12-20T11:00Z'));
  await expect(focusToday.locator('.focus-value')).toHaveText('0 min');

  await page.clock.setFixedTime(new Date('2026-12-21T11:00Z'));
  await page.goto('/progress');
  const focused = metric(page, 'Productivity overview', 'Focused time');
  await expect(focused).toHaveText('20 min');
  await expect(page.getByText('Daily goal is off.')).toBeVisible();
  await expect(
    page
      .getByText('Goal achievement rate', { exact: true })
      .locator('..')
      .locator('dd'),
  ).toHaveText('100%');
  await expect(
    page
      .getByText('Average daily focus time on goal days', { exact: true })
      .locator('..')
      .locator('dd'),
  ).toHaveText('20 min');

  await mirror.clock.setFixedTime(new Date('2026-12-21T11:00Z'));
  await mirror.goto('/focus');
  const history = region(mirror, 'Focus history');
  await history.getByRole('button', { name: /Delete session/ }).click();
  await mirror
    .getByRole('dialog', { name: 'Delete this focus session?' })
    .getByRole('button', { name: 'Delete session', exact: true })
    .click();
  await expect(focused).toHaveText('0 sec');
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(focused).toHaveText('20 min');

  await openSettings(page);
  const file = page.waitForEvent('download');
  await button(page, 'Export backup').click();
  const bytes = await readFile(await (await file).path());
  const model = await decodeRecoveryPortable(new Blob([new Uint8Array(bytes)]));
  expect(
    [...model.extensions.durationGoals].sort((a, b) =>
      a.from.localeCompare(b.from),
    ),
  ).toMatchObject([
    {
      from: '2026-12-19',
      until: '2026-12-20',
      enabled: true,
      targetMinutes: 15,
    },
    { from: '2026-12-20', until: null, enabled: false, targetMinutes: 15 },
  ]);
  expect(model.extensions.focusEvidence).toHaveLength(1);
  expect(await (await encodeRecoveryPortable(model)).text()).toBe(
    bytes.toString(),
  );
  const [artifact] = (
    await build({
      bundle: true,
      platform: 'browser',
      write: false,
      entryPoints: ['e2e/portable-v3/entry.ts'],
    })
  ).outputFiles;
  const fixture = 'http://127.0.0.1:4399/fixture';
  const peer = await context.newPage();
  await peer.route(fixture, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<meta name="doop-h8a" content="http://127.0.0.1:4399"><input type="file">',
    }),
  );
  await peer.goto(fixture);
  await peer.addScriptTag({ content: artifact.text });
  await peer.locator('input').setInputFiles({
    name: 'd4.json',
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

test('Overview measurable controls feed closed-day consistency and deleted habit visibility independently', async ({
  page,
  context,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-19T12:00Z'));
  await page.goto('/habits');
  await button(page, 'Add habit').click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Habit name').fill('Reading pages');
  await form.getByLabel('Measurable', { exact: true }).check();
  await form.getByLabel('Target').fill('10');
  await form.getByLabel('Unit', { exact: true }).fill('pages');
  await form.getByRole('button', { name: 'Create Habit', exact: true }).click();
  await expect(form).toBeHidden();
  await page
    .getByRole('navigation')
    .getByRole('link', { name: 'Overview' })
    .click();
  const progress = page
    .locator('app-habit-progress')
    .filter({ hasText: 'pages' });
  const tracking = progress.getByRole('button', {
    name: 'Log progress · Reading pages',
  });
  await tracking.click();
  const logger = page.getByRole('dialog');
  await logger.getByRole('textbox').fill('2.5');
  await logger.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(progress).toContainText('2.5/10 pages');
  await tracking.click();
  await progress.getByRole('button', { name: 'Edit total' }).click();
  await logger.getByLabel('Corrected total').fill('5');
  await logger.getByRole('button', { name: 'Update total' }).click();
  await expect(progress).toContainText('5/10 pages');

  const nextDay = new Date('2026-12-20T12:00Z');
  const peer = await context.newPage();
  await peer.clock.setFixedTime(nextDay);
  await peer.goto('/progress');
  const consistency = metric(
    peer,
    'Productivity overview',
    'Habit consistency',
  );
  await expect(consistency).toHaveText('50%');
  await expect(
    region(peer, 'By habit').getByText('Reading pages'),
  ).toBeVisible();
  await page.clock.setFixedTime(nextDay);
  await page.goto('/habits');
  await page.getByRole('tab', { name: 'All habits' }).click();
  await page.getByRole('button', { name: /actions.*Reading pages/i }).click();
  await page.getByRole('menuitem', { name: /Delete/ }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete habit?' });
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(region(peer, 'By habit').getByText('Reading pages')).toHaveCount(
    0,
  );
  await expect(consistency).toHaveText('50%');
  await peer.getByLabel('Include deleted habits').check();
  await expect(
    region(peer, 'By habit').getByText('Reading pages'),
  ).toBeVisible();
  await expect(consistency).toHaveText('50%');
});
