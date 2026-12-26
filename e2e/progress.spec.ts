import { expect, test } from '@playwright/test';
import { openSettings, taskRowAction } from './shell-actions';

test.describe('New York calendar fixtures', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('reports stored focus days, local task dates, and historical habit schedules across DST', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-03-09T04:30:00Z'));
    await page.goto('/progress');
    await expect(
      page.getByText('There is no recorded activity in this period.').first(),
    ).toBeVisible();
    const start = '2026-03-06T12:00:00.000Z';
    const completion = '2026-03-09T03:30:00.000Z';
    const record = {
      format: 'doop-backup',
      version: 2,
      exportedAt: completion,
      tasks: [
        {
          id: 'boundary',
          title: 'UTC year zero',
          createdAt: '0000-01-01T00:00:00.000Z',
          updatedAt: '0000-01-01T00:00:00.000Z',
          completedAt: '0000-01-01T00:00:00.000Z',
          deletedAt: null,
          priority: 'medium',
          dueDate: null,
          expectedSessions: null,
          status: 'completed',
        },
        {
          id: 'task',
          title: 'Finished before midnight',
          createdAt: start,
          updatedAt: completion,
          deletedAt: completion,
          priority: 'medium',
          dueDate: null,
          expectedSessions: null,
          status: 'completed',
          completedAt: completion,
        },
      ],
      habits: [
        {
          id: 'habit',
          name: 'Current name',
          createdAt: start,
          updatedAt: completion,
          deletedAt: completion,
          description: null,
          startDate: '2026-03-06',
          status: 'active',
          archivedAt: null,
          archivePeriods: [{ from: '2026-03-08', until: '2026-03-09' }],
          deletedLocalDate: '2026-03-09',
        },
      ],
      schedules: [
        {
          id: 'old',
          habitId: 'habit',
          weekdays: [5],
          effectiveFrom: '2026-03-06',
          effectiveTo: '2026-03-07',
          createdAt: start,
        },
        {
          id: 'new',
          habitId: 'habit',
          weekdays: [0, 6],
          effectiveFrom: '2026-03-07',
          effectiveTo: null,
          createdAt: start,
        },
      ],
      completions: [
        {
          id: 'done',
          habitId: 'habit',
          habitNameSnapshot: 'Historical name',
          scheduledDate: '2026-03-06',
          completedAt: start,
        },
      ],
      sessions: [
        {
          id: 's',
          type: 'stopwatch',
          status: 'completed',
          taskId: null,
          taskTitleSnapshot: null,
          plannedDurationSeconds: null,
          actualDurationSeconds: 60,
          startedAt: '2026-03-09T04:04:00.000Z',
          endedAt: '2026-03-09T04:05:00.000Z',
          completionLocalDate: '2026-03-08',
          completionTimezoneOffsetMinutes: 420,
        },
        {
          id: 'previous',
          type: 'timer',
          status: 'completed',
          taskId: null,
          taskTitleSnapshot: null,
          plannedDurationSeconds: 120,
          actualDurationSeconds: 120,
          startedAt: '2026-02-28T15:58:00.000Z',
          endedAt: '2026-02-28T16:00:00.000Z',
          completionLocalDate: '2026-02-28',
          completionTimezoneOffsetMinutes: 300,
        },
      ],
      settings: {
        workspace: null,
        preferences: { appearance: 'system', theme: 'emerald', language: 'en' },
      },
    };
    const { tasks, habits, schedules, completions, sessions } = record;
    await page.evaluate(
      async (fixture) => {
        if (
          location.hostname !== '127.0.0.1' &&
          location.hostname !== 'localhost'
        )
          throw new Error(
            'Use a disposable loopback workspace for fixture writes',
          );
        const database = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('doop-workspace', 5);
          request.onupgradeneeded = () => request.transaction?.abort();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          const stores = Object.entries(fixture);
          const transaction = database.transaction(
            stores.map(([key]) => key),
            'readwrite',
          );
          await new Promise<void>((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error);
            for (const [key, rows] of stores) {
              for (const row of rows) transaction.objectStore(key).add(row);
            }
          });
        } finally {
          database.close();
        }
      },
      { tasks, habits, schedules, completions, sessions },
    );
    await page.reload();

    const summary = page.getByRole('region', { name: 'Productivity overview' });
    await expect(summary.getByText('1 min', { exact: true })).toBeVisible();
    await expect(summary.getByText('0%', { exact: true })).toBeVisible();
    await page.getByText('View chart data', { exact: true }).press('Enter');
    const table = page.getByRole('table', { name: 'Daily activity' });
    const march8 = table.getByRole('row').filter({ hasText: 'Mar 8, 2026' });
    await expect(march8).toContainText('1 min');
    await expect(march8.getByRole('cell').nth(1)).toHaveText('1');
    await expect(march8.getByRole('cell').nth(2)).toHaveText('—');
    await expect(march8.getByRole('cell').nth(3)).toHaveText('0');
    const metric = page.getByLabel('Chart metric');
    const chart = page.getByRole('figure');
    await expect(chart).toHaveAccessibleName(/Focus time.*Mar 7.*Mar 9/);
    await expect
      .poll(() =>
        chart
          .locator('.chart-point')
          .nth(1)
          .evaluate((point) =>
            Math.abs(
              point.getBoundingClientRect().height -
                (point.parentElement?.clientHeight ?? 0),
            ),
          ),
      )
      .toBeLessThan(1);
    await metric.selectOption('habitRate');
    await expect(chart.locator('.chart-missing')).toHaveCount(2);
    await expect(chart.locator('.chart-zero')).toHaveCount(1);
    await expect(page.getByText(/Change in saved focus time/)).toContainText(
      '-50%',
    );
    await page.getByText('Recent task completions', { exact: true }).click();
    await expect(page.getByText('Finished before midnight')).toBeVisible();
    await expect(page.getByText('Historical name')).toHaveCount(0);
    await expect(
      page.getByRole('region', { name: 'By habit' }).getByText('Current name'),
    ).toBeVisible();

    const period = page.getByRole('group', { name: 'Period' });
    await expect(
      period.getByRole('radio', { name: 'Week', exact: true }),
    ).toBeChecked();
    await expect(
      page.getByRole('button', { name: 'Next period' }),
    ).toBeDisabled();
    await page.getByRole('button', { name: 'Previous period' }).click();
    await expect(summary.getByText('2 min', { exact: true })).toBeVisible();
    await metric.selectOption('timers');
    await expect(chart.locator('.chart-point').first()).not.toHaveClass(
      /chart-zero/,
    );
    await expect(
      table.getByRole('row').nth(1).getByRole('cell').nth(3),
    ).toHaveText('1');
    await expect(
      page.getByText(
        'Both periods need saved focus time to calculate a percentage change.',
      ),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Current period' }).click();
    await expect(summary.getByText('1 min', { exact: true })).toBeVisible();
    await openSettings(page);
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByLabel('Week starts').selectOption('1');
    await expect(
      settings.getByText('Settings saved.', { exact: true }),
    ).toBeVisible();
    await settings.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(summary.getByText('0 sec', { exact: true })).toBeVisible();
    await period.getByRole('radio', { name: 'Day', exact: true }).check();
    await expect(summary.getByText('0 sec', { exact: true })).toBeVisible();
    await expect(chart.locator('.chart-point')).toHaveCount(1);
    await expect(
      page.getByText('No comparable closed dates are available.').first(),
    ).toBeVisible();
    await period.getByRole('radio', { name: 'Week', exact: true }).check();
    await expect(summary.getByText('0 sec', { exact: true })).toBeVisible();
    await period.getByRole('radio', { name: 'Month', exact: true }).check();
    await expect(chart.locator('.chart-point')).toHaveCount(9);
    await expect(summary.getByText('1 min', { exact: true })).toBeVisible();
    await expect(summary.getByText('50%', { exact: true })).toBeVisible();
    await expect(page.getByText('Historical name')).toBeVisible();
    await period
      .getByRole('radio', { name: 'Custom date range', exact: true })
      .check();
    await page.getByLabel('Start date').fill('2026-03-08');
    await page.getByLabel('End date').fill('2026-03-07');
    await page.getByRole('button', { name: 'Apply dates' }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Choose a start and end date',
    );
    await page.getByLabel('End date').fill('2026-03-08');
    await page.getByRole('button', { name: 'Apply dates' }).click();
    await expect(table.getByRole('row')).toHaveCount(2);
    await expect(chart.locator('.chart-point')).toHaveCount(1);
    await expect(march8).toContainText('1 min');
    expect(
      await page.evaluate(() => {
        const root = document.documentElement;
        return root.scrollWidth <= root.clientWidth;
      }),
    ).toBe(true);
  });
});

for (const width of [320, 390]) {
  test(`keeps Arabic Dark calendar controls usable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 760 });
    await page.addInitScript(() => {
      localStorage.setItem(
        'doop.preferences',
        JSON.stringify({
          appearance: 'dark',
          theme: 'emerald',
          language: 'ar',
        }),
      );
    });
    await page.goto('/progress');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute(
      'data-appearance',
      'dark',
    );
    await expect(
      page.getByRole('radio', { name: 'أسبوع', exact: true }),
    ).toBeChecked();
    const previous = page.getByRole('button', { name: 'الفترة السابقة' });
    await previous.press('Enter');
    await expect(previous).toBeFocused();
    await expect(
      page.getByRole('button', { name: 'الفترة التالية' }),
    ).toBeEnabled();
    await page.getByRole('button', { name: 'الفترة الحالية' }).press('Enter');
    await expect(
      page.getByRole('button', { name: 'الفترة التالية' }),
    ).toBeDisabled();
    await page.getByLabel('مقياس الرسم البياني').selectOption('habitRate');
    await expect(page.getByRole('figure')).toHaveAccessibleName(/العادات/);
    const disclosure = page.getByText('عرض بيانات الرسم البياني', {
      exact: true,
    });
    await disclosure.press('Enter');
    await expect(disclosure).toBeFocused();
    await expect(
      page.getByRole('table', { name: 'النشاط اليومي' }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}

test('refreshes retained task completions after peer writes without reloading Progress', async ({
  context,
  page,
}) => {
  const today = new Date('2026-12-20T12:00:00Z');
  await page.clock.setFixedTime(today);
  await page.goto('/progress');
  const count = page
    .getByRole('region', { name: 'Productivity overview' })
    .locator('dl > div')
    .filter({
      has: page.getByText('Tasks completed', { exact: true }),
    })
    .locator('dd');
  await page.getByRole('radio', { name: 'Day', exact: true }).check();
  await expect(count).toHaveText('0');
  await page.getByLabel('Chart metric').selectOption('completedTasks');
  await page.getByText('View chart data', { exact: true }).press('Enter');
  const lastDay = page
    .getByRole('table', { name: 'Daily activity' })
    .getByRole('row')
    .last()
    .getByRole('cell')
    .nth(1);
  await expect(lastDay).toHaveText('0');

  const peer = await context.newPage();
  await peer.clock.setFixedTime(today);
  await peer.goto('/tasks');
  await peer.getByRole('button', { name: 'Add task', exact: true }).click();
  const dialog = peer.getByRole('dialog', { name: 'Add task' });
  await dialog.getByLabel('Task title').fill('Peer task');
  await dialog.getByRole('button', { name: 'Add task' }).click();
  const complete = peer.getByRole('button', {
    name: /^Mark complete.*Peer task$/,
  });
  await complete.click();
  await expect(count).toHaveText('1');
  await expect(lastDay).toHaveText('1');
  await expect(
    page.getByRole('figure').locator('.chart-point').last(),
  ).not.toHaveClass(/chart-zero/);

  await peer.getByRole('button', { name: /^Reopen.*Peer task$/ }).click();
  await expect(count).toHaveText('1');
  await expect(lastDay).toHaveText('1');
  await complete.click();
  await expect(count).toHaveText('1');

  await (await taskRowAction(peer, 'Delete', 'Peer task')).click();
  await peer
    .getByRole('dialog', { name: 'Delete task' })
    .getByRole('button', { name: 'Delete task' })
    .click();
  await expect(peer.getByRole('link', { name: 'Peer task' })).toHaveCount(0);
  await expect(count).toHaveText('1');

  const goal = page.getByRole('region', { name: 'Today’s focus goal' });
  await expect(goal.locator('p').first()).toContainText('2 hr');
  await expect(goal.getByRole('definition')).toHaveText(['—', 'Unavailable']);
  await openSettings(peer);
  const settings = peer.getByRole('dialog', { name: 'Settings' });
  const goalMinutes = settings.getByLabel('Daily goal in minutes', {
    exact: true,
  });
  await goalMinutes.fill('180');
  await goalMinutes.press('Tab');
  await expect(goal.locator('p').first()).toContainText('3 hr');
  await settings
    .getByRole('button', { name: 'Clear Productivity Data' })
    .click();
  const reset = peer.getByRole('dialog', { name: 'Clear Productivity Data' });
  await reset.getByLabel('Type DELETE to confirm').fill('DELETE');
  // The protected reset requires the other active workspace tab to close.
  await page.close();
  await reset.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(
    peer.getByText('The operation was confirmed in storage.'),
  ).toBeVisible();
  await peer.goto('/progress');
  await peer.getByRole('radio', { name: 'Day', exact: true }).check();
  await expect(
    peer
      .getByRole('region', { name: 'Productivity overview' })
      .locator('dl > div')
      .filter({ hasText: 'Tasks completed' })
      .locator('dd'),
  ).toHaveText('0');
  await peer.getByLabel('Chart metric').selectOption('completedTasks');
  await peer.getByText('View chart data', { exact: true }).press('Enter');
  await expect(
    peer
      .getByRole('table', { name: 'Daily activity' })
      .getByRole('row')
      .last()
      .getByRole('cell')
      .nth(1),
  ).toHaveText('0');
});

test('updates task dates after a timezone change while today stays the same', async ({
  browser,
  browserName,
  baseURL,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Live timezone switching requires Chromium CDP',
  );
  const context = await browser.newContext({ baseURL });
  try {
    const page = await context.newPage();
    const client = await context.newCDPSession(page);
    await client.send('Emulation.setTimezoneOverride', {
      timezoneId: 'America/New_York',
    });
    await page.clock.setFixedTime(new Date('2026-11-23T12:00:00.000Z'));
    await page.goto('/progress');
    await expect(
      page.getByRole('region', { name: 'Productivity overview' }),
    ).toBeVisible();
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('doop-workspace');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction('tasks', 'readwrite');
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          const at = '2026-11-23T06:00:00.000Z';
          tx.objectStore('tasks').put({
            id: 'task',
            title: 'Time-zone test',
            createdAt: at,
            updatedAt: at,
            completedAt: at,
            deletedAt: null,
            dueDate: null,
            expectedSessions: null,
            status: 'completed',
            priority: 'medium',
          });
        });
      } finally {
        db.close();
      }
    });
    await page.reload();
    await page.getByRole('radio', { name: 'Day', exact: true }).check();
    const completed = page
      .getByRole('region', { name: 'Productivity overview' })
      .getByText('Completed tasks', { exact: true })
      .locator('..')
      .locator('dd');
    await expect(completed).toHaveText('1');
    await client.send('Emulation.setTimezoneOverride', { timezoneId: '' });
    await client.send('Emulation.setTimezoneOverride', {
      timezoneId: 'America/Los_Angeles',
    });
    await expect(completed).toHaveText('0');
    await expect(page.locator('time').first()).toHaveAttribute(
      'datetime',
      '2026-11-23',
    );
  } finally {
    await context.close();
  }
});
