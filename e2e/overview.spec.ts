import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { toIsoInstant } from '../src/app/core/clock/local-date';
import {
  themes,
  type Preferences,
} from '../src/app/core/preferences/preferences.contract';
import { openSettings, overviewActions, taskRowAction } from './shell-actions';
import { readFocus } from './focus-native';

test.use({ timezoneId: 'Africa/Cairo' });

const summary = (page: Page) =>
  page.getByRole('region', { name: 'Daily Summary' });
const metric = (page: Page, name: string) =>
  summary(page)
    .locator('dl > div')
    .filter({
      has: page.getByText(name, { exact: true }),
    })
    .locator('dd');

async function write(
  page: Page,
  stores: Record<string, { id: string; [key: string]: unknown }[]>,
  removals: Record<string, string[]> = {},
  preferences?: Preferences,
) {
  await page.evaluate(
    async ({ stores, removals, preferences }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('doop-development-v6', 6);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(
            [
              ...new Set(
                [
                  ...Object.keys(stores),
                  ...Object.keys(removals),
                  ...(preferences ? ['control'] : []),
                ].map((name) => (name === 'cycle' ? 'control' : name)),
              ),
            ],
            'readwrite',
          );
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          if (preferences) {
            const store = tx.objectStore('control');
            const head = store.get('head');
            head.onsuccess = () => {
              const data = head.result.data;
              store.put(
                {
                  ...head.result,
                  data: {
                    ...data,
                    settings: { ...data.settings, preferences },
                  },
                },
                'head',
              );
            };
          }
          for (const [name, rows] of Object.entries(stores)) {
            if (name === 'cycle') {
              const store = tx.objectStore('control');
              const head = store.get('head');
              head.onsuccess = () => {
                const { completedFocusSessions, pendingBreak } = rows[0];
                store.put(
                  {
                    ...head.result,
                    data: {
                      ...head.result.data,
                      focusCycle: { completedFocusSessions, pendingBreak },
                    },
                  },
                  'head',
                );
              };
            } else {
              for (const row of rows)
                tx.objectStore(name).put(
                  name === 'tasks'
                    ? { ids: [row.id], value: row }
                    : name === 'habitIcons'
                      ? {
                          value: {
                            habitId: row.id,
                            revision: row['revision'],
                            iconKey: row['iconKey'],
                          },
                        }
                      : { value: row },
                  row.id,
                );
            }
          }
          for (const [name, keys] of Object.entries(removals))
            for (const key of keys) tx.objectStore(name).delete(key);
        });
      } finally {
        db.close();
      }
    },
    { stores, removals, preferences },
  );
}

function session(
  id: string,
  endedAt: string,
  date: string,
  type: 'timer' | 'stopwatch',
  seconds: number,
  status = 'completed',
) {
  return {
    id,
    type,
    status,
    endedAt,
    completionLocalDate: date,
    completionTimezoneOffsetMinutes: -120,
    startedAt: toIsoInstant(new Date(Date.parse(endedAt) - seconds * 1000)),
    taskId: null,
    taskTitleSnapshot: null,
    actualDurationSeconds: seconds,
    plannedDurationSeconds: type === 'timer' ? 1500 : null,
  };
}

test('counts eligible focus records by their stored day and updates after peer edits and deletion', async ({
  page,
  context,
}) => {
  const morning = new Date('2026-03-08T10:00:00Z');
  await page.clock.setFixedTime(morning);
  await page.goto('/overview');
  await expect(page.getByText('Good afternoon')).toBeVisible();
  await expect(summary(page)).toContainText('2 hr daily goal');
  await expect(summary(page).locator('.focus-value')).toHaveText('0m of 2h');
  const timer = session(
    'timer',
    '2026-03-07T22:05:00.000Z',
    '2026-03-08',
    'timer',
    1500,
  );
  await write(page, {
    sessions: [
      timer,
      session(
        'watch',
        '2026-03-08T08:00:00.000Z',
        '2026-03-08',
        'stopwatch',
        90,
      ),
      session(
        'partial',
        '2026-03-08T09:00:00.000Z',
        '2026-03-08',
        'timer',
        105,
        'partial',
      ),
      session(
        'prior',
        '2026-03-07T21:59:00.000Z',
        '2026-03-07',
        'stopwatch',
        60,
      ),
    ],
    cycle: [{ id: 'cycle', completedFocusSessions: 1, pendingBreak: null }],
  });
  await page.reload();
  await expect(metric(page, 'Focus Time')).toContainText('26 min 30 sec');
  await expect(summary(page)).toContainText('0 sec of 2 hr daily goal');
  await expect(summary(page).locator('.focus-value')).toHaveText(
    '26m 30s goal 2h',
  );

  await overviewActions(page).press('Enter');
  const link = page.getByRole('link', { name: 'Open Focus' });
  await link.press('Enter');
  await expect(page).toHaveURL(/\/focus$/);
  await expect(page.getByText('Ready to focus')).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText('25:00');
  await page
    .getByRole('navigation')
    .getByRole('link', { name: 'Overview' })
    .click();

  const peer = await context.newPage();
  await peer.clock.setFixedTime(morning);
  await peer.goto('/focus');
  await peer.getByLabel('Daily goal in minutes').fill('15');
  await peer.getByRole('button', { name: 'Save goal' }).click();
  await expect(summary(page)).toContainText('0 sec of 15 min daily goal');

  const history = peer.getByRole('region', { name: 'Focus history' });
  const row = history
    .getByRole('listitem')
    .filter({
      has: peer.getByText('Pomodoro Timer', { exact: true }),
    })
    .filter({ has: peer.getByText('Completed', { exact: true }) });
  await row.getByRole('button', { name: /Delete session/ }).click();
  await peer
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete session' })
    .click();
  await expect(metric(page, 'Focus Time')).toContainText('1 min 30 sec');
  expect((await readFocus(peer)).cycle).toMatchObject([
    { completedFocusSessions: 1 },
  ]);
});

async function populateOverview(page: Page) {
  const today = '2026-11-27';
  const createdAt = '2026-11-22T10:00:00.000Z';
  const history = { createdAt, updatedAt: createdAt, deletedAt: null };
  const titles = [
    'Submit scholarship application and attach all supporting documents',
    'Finish algorithm assignment',
    'Review Big Data lecture',
    'Outline database report',
    'Practice English speaking',
    'Prepare lab notes',
    'Organize course references',
  ];
  const habitNames = [
    'Read nonfiction',
    'Morning stretch',
    'English practice',
    'Walk outdoors',
    'Drink water',
    'Review tomorrow’s plan',
    'Review flashcards',
  ];
  const habits = habitNames.map((name, index) => ({
    ...history,
    createdAt: toIsoInstant(new Date(Date.parse(createdAt) + index * 1000)),
    id: randomUUID(),
    name,
    description: null,
    startDate: '2026-11-22',
    status: 'active',
    archivedAt: null,
    deletedLocalDate: null,
    archivePeriods: [],
  }));
  const rules = habits.map((habit, index) => ({
    id: randomUUID(),
    habitId: habit.id,
    revision: 1,
    from: habit.startDate,
    until: null,
    kind: index === 0 || index === 4 ? 'measurable' : 'binary',
    schedule:
      index === 3 || index === 4
        ? { kind: 'flexible-weekly', days: 1 }
        : { kind: 'daily' },
    target:
      index === 0
        ? { value: 10000, unit: { id: 'pages', label: 'pages' } }
        : index === 4
          ? { value: 2500, unit: { id: 'l', label: 'L' } }
          : null,
  }));
  const totals = [
    [0, today, 4000],
    [4, '2026-11-26', 2500],
    [4, today, 1200],
  ] as const;
  const focused = session(
    'overview-focus',
    '2026-11-27T14:00:00.000Z',
    today,
    'stopwatch',
    5100,
  );
  await write(page, {
    tasks: titles.map((title, index) => ({
      ...history,
      id: 'overview-task-' + index,
      title,
      expectedSessions: null,
      completedAt: null,
      status: 'pending',
      priority: index < 2 ? 'high' : index < 4 ? 'medium' : 'low',
      dueDate: index === 0 ? '2026-11-26' : index < 4 ? today : null,
    })),
    habits,
    schedules: habits.map((habit) => ({
      id: randomUUID(),
      habitId: habit.id,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      effectiveFrom: habit.startDate,
      effectiveTo: null,
      createdAt,
    })),
    completions: [1, 2, 6].map((index) => ({
      id: randomUUID(),
      habitId: habits[index].id,
      habitNameSnapshot: habits[index].name,
      scheduledDate: today,
      completedAt: '2026-11-27T10:00:00.000Z',
    })),
    habitIcons: [
      { id: habits[0].id, revision: 1, iconKey: 'book' },
      { id: habits[3].id, revision: 1, iconKey: 'walk' },
    ],
    habitRules: rules,
    habitDayTotals: totals.map(([index, date, total]) => ({
      id: randomUUID(),
      habitId: habits[index].id,
      date,
      ruleId: rules[index].id,
      epoch: 0,
      revision: 1,
      total,
    })),
    sessions: [focused],
    focusEvidence: [
      {
        id: focused.id,
        sessionId: focused.id,
        revision: 1,
        kind: 'verified/live',
        segments: [
          {
            from: focused.startedAt,
            until: focused.endedAt,
            date: today,
            offsetMinutes: -120,
            focusedMs: 5100000,
          },
        ],
      },
    ],
  });
  return titles;
}

test('renders all eligible rows across the Overview reflow and appearance matrix', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name.endsWith('mobile'),
    'This matrix sets its own viewport sizes.',
  );
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date('2026-11-27T17:00:00Z'));
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/overview');
  await expect(page.getByText('No pending tasks today.')).toBeVisible();
  await expect(page.getByText('No habits scheduled today.')).toBeVisible();
  const emptyPanels = await page
    .locator('.overview-panel')
    .evaluateAll((panels) =>
      panels.map((panel) => panel.getBoundingClientRect().height),
    );
  expect(emptyPanels[1]).toBe(emptyPanels[0]);
  await expect(summary(page)).toContainText('2 hr daily goal');
  const titles = await populateOverview(page);
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 960 : 844 });
    for (const language of ['en', 'ar'] as const) {
      for (const appearance of ['light', 'dark'] as const) {
        await write(page, {}, {}, { language, appearance, theme: 'emerald' });
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute(
          'dir',
          language === 'en' ? 'ltr' : 'rtl',
        );
        await expect(page.locator('html')).toHaveAttribute(
          'data-appearance',
          appearance,
        );
        const metrics = page.locator('.overview-metrics');
        await expect(metrics.locator('dt span[aria-hidden="true"]')).toHaveText(
          language === 'en'
            ? ['Tasks', 'Habits', 'Focus']
            : ['المهام', 'العادات', 'التركيز'],
        );
        await expect(metrics.locator('dd').first()).toHaveText(
          language === 'en' ? '0 of 7' : '0 من 7',
        );
        if (width >= 768) {
          const widths = await metrics
            .locator('dd')
            .evaluateAll((items) => items.map((item) => item.clientWidth));
          expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(
            1,
          );
        }
        await expect(metrics.locator('.focus-value')).toHaveText(
          language === 'en' ? '1h 25m of 2h' : '1 س 25 د من 2 س',
        );
        for (const icon of await metrics.locator('dt app-icon').all()) {
          const size = width >= 768 ? '16px' : '14px';
          await expect(icon).toHaveCSS('width', size);
          await expect(icon).toHaveCSS('height', size);
        }
        if (language === 'en') {
          await expect(metrics.locator('dd').first()).toHaveCSS(
            'font-size',
            width >= 768 ? '36px' : '30px',
          );
        }
        await expect(page.locator('.overview-task h3')).toHaveText(titles);
        await expect(page.locator('.overview-habit')).toHaveCount(7);
        await expect(page.locator('.measurement-arc')).toHaveCount(1);
        await expect(page.locator('.habit-track.is-attained')).toHaveCount(1);
        await expect(page.locator('.habit-track.is-complete')).toHaveCount(3);
        const layout = await page.evaluate(() => {
          const tasks = document.querySelector<HTMLElement>(
            '.overview-task-panel .overview-scroll',
          );
          const habits = document.querySelector<HTMLElement>(
            'app-today-habits.overview-panel',
          );
          const labels = Array.from(
            document.querySelectorAll<HTMLElement>('.overview-metrics dd'),
          );
          const metricLabels = Array.from(
            document.querySelectorAll<HTMLElement>('.overview-metrics dt'),
          );
          const focus = document.querySelector('.focus-value');
          const text = document.createRange();
          if (focus) text.selectNodeContents(focus);
          const focusTextTops = Array.from(
            text.getClientRects(),
            (rect) => rect.top,
          );
          return {
            noOverflow:
              document.documentElement.scrollWidth <= window.innerWidth,
            tasksShowAll: tasks && tasks.scrollHeight === tasks.clientHeight,
            panelsAligned:
              tasks?.closest('.overview-panel')?.getBoundingClientRect().top ===
              habits?.getBoundingClientRect().top,
            valuePositions: labels.map((label) =>
              Math.round(label.getBoundingClientRect().top),
            ),
            labelHeights: metricLabels.map((label) => label.offsetHeight),
            focusTopSpread:
              Math.max(...focusTextTops) - Math.min(...focusTextTops),
          };
        });
        expect(layout.noOverflow).toBe(true);
        expect(new Set(layout.valuePositions).size).toBe(1);
        expect(Math.max(...layout.labelHeights)).toBeLessThanOrEqual(36);
        if (width >= 768) expect(layout.focusTopSpread).toBeLessThan(12);
        expect(layout.tasksShowAll).toBe(true);
        if (width >= 1024) expect(layout.panelsAligned).toBe(true);
        await page.screenshot({
          path: testInfo.outputPath(
            `overview-${width}-${language}-${appearance}.png`,
          ),
        });

        const finalHabit = page.locator('.overview-habit button').last();
        await finalHabit.click({ trial: true });
        await expect(page.locator('.overview-habits-scroll')).toHaveJSProperty(
          'scrollTop',
          0,
        );
        await expect(page.locator('.overview-scroll')).toHaveJSProperty(
          'scrollTop',
          0,
        );
      }
    }
  }
  for (const appearance of ['light', 'dark', 'system'] as const) {
    const dark =
      appearance === 'dark' ||
      (appearance === 'system' &&
        (await page.evaluate(
          () => matchMedia('(prefers-color-scheme: dark)').matches,
        )));
    for (const theme of themes) {
      await write(page, {}, {}, { language: 'en', appearance, theme });
      await page.reload();
      await expect(page.locator('.overview-habit')).toHaveCount(7);
      await expect(page.locator('.create-trigger')).toHaveCSS(
        'background-color',
        dark ? 'rgb(139, 203, 180)' : 'rgb(23, 69, 54)',
      );
      await expect(page.locator('.overview-habit-icon').first()).toHaveCSS(
        'color',
        dark ? 'rgb(165, 220, 201)' : 'rgb(40, 105, 87)',
      );
    }
  }
});

test('tracks the committed Overview workload across tabs, edits, retries and reload', async ({
  page,
  context,
}) => {
  const time = new Date('2026-11-27T17:00:00Z');
  await page.clock.setFixedTime(time);
  await page.goto('/overview');
  const count = metric(page, 'Tasks Completed');
  await expect(count).toHaveText('0 of 0');
  const titles = await populateOverview(page);
  await page.reload();
  await expect(count).toHaveText('0 of 7');
  const peer = await context.newPage();
  await peer.clock.setFixedTime(time);
  await peer.goto('/overview');
  const other = metric(peer, 'Tasks Completed');
  await expect(other).toHaveText('0 of 7');
  const complete = (title: string) =>
    page
      .getByRole('button', { name: 'Mark complete · ' + title })
      .press('Space');
  const undo = page.locator('.overview-undo');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'tasks') {
        IDBObjectStore.prototype.put = put;
        throw new DOMException('Isolated write failure', 'QuotaExceededError');
      }
      return put.apply(this, args);
    };
  });
  const error = page.locator('.overview-task-panel [role=alert]');
  await complete(titles[0]);
  await expect(error).toBeVisible();
  await expect(count).toHaveText('0 of 7');
  await complete(titles[0]);
  await expect(count).toHaveText('1 of 7');
  await complete(titles[4]);
  await expect(count).toHaveText('2 of 7');
  await expect(other).toHaveText('2 of 7');

  await overviewActions(peer).press('Enter');
  await peer
    .locator('#overview-create')
    .getByRole('button', { name: 'New Task' })
    .press('Enter');
  await peer.locator('#task-title').fill('Future review');
  await peer.locator('#task-due-date').fill('2026-11-29');
  await peer.locator('#task-title').press('Enter');
  await expect(count).toHaveText('2 of 8');
  await undo.press('Enter');
  await expect(other).toHaveText('1 of 8');
  await expect(count).toHaveText('1 of 8');
  await complete(titles[4]);
  await expect(other).toHaveText('2 of 8');
  await page.reload();
  await expect(count).toHaveText('2 of 8');

  await peer.goto('/tasks');
  await peer.locator('#tasks-filter').click();
  await peer
    .getByRole('menuitemradio', { name: 'Completed', exact: true })
    .click();
  await peer.locator('[data-group="completed"] summary').click();
  await peer.getByRole('button', { name: 'Reopen · ' + titles[4] }).click();
  await expect(count).toHaveText('1 of 8');
  await peer.locator('#tasks-filter').click();
  await peer.getByRole('menuitemradio', { name: 'All', exact: true }).click();
  await (await taskRowAction(peer, 'Edit', 'Future review')).click();
  const edit = peer.getByRole('dialog', { name: 'Edit task' });
  await edit.getByLabel('Due date').fill('2026-11-26');
  await edit.getByRole('button', { name: 'Save task' }).click();
  await expect(
    page.locator('[data-task-row]').filter({ hasText: 'Future review' }),
  ).toContainText('Overdue');
  await expect(count).toHaveText('1 of 8');
  await (await taskRowAction(peer, 'Delete', 'Future review')).click();
  await peer
    .getByRole('dialog', { name: 'Delete task' })
    .getByRole('button', { name: 'Delete task' })
    .click();
  await expect(count).toHaveText('1 of 7');
  await (await taskRowAction(peer, 'Delete', titles[0])).click();
  await peer
    .getByRole('dialog', { name: 'Delete task' })
    .getByRole('button', { name: 'Delete task' })
    .click();
  await expect(count).toHaveText('0 of 6');
});

test('includes overdue work in the task ratio and wraps large summary values', async ({
  page,
}) => {
  const date = '2026-11-27';
  const createdAt = '2026-11-26T10:00:00.000Z';
  const task = {
    createdAt,
    updatedAt: createdAt,
    deletedAt: null,
    expectedSessions: null,
    completedAt: null,
    status: 'pending',
    priority: 'medium',
  };
  await page.clock.setFixedTime(new Date(date + 'T17:00:00Z'));
  await page.goto('/overview');
  await expect(summary(page).locator('.focus-value')).toHaveText('0m of 2h');
  await write(page, {
    tasks: [
      { ...task, id: 'today', title: 'Due today', dueDate: date },
      {
        ...task,
        id: 'overdue',
        title: 'Overdue work',
        dueDate: '2026-11-26',
      },
    ],
    sessions: [session('daily', date + 'T14:00:00.000Z', date, 'timer', 1500)],
  });
  await page.reload();
  await expect(page.locator('.overview-task h3')).toHaveText([
    'Overdue work',
    'Due today',
  ]);
  await expect(metric(page, 'Tasks Completed')).toHaveText('0 of 2');
  await expect(summary(page).locator('.focus-value')).toHaveText('25m goal 2h');

  await page.getByRole('button', { name: /Mark complete.*Due today/ }).click();
  await expect(metric(page, 'Tasks Completed')).toHaveText('1 of 2');
  await write(page, {
    tasks: Array.from({ length: 128 }, (_, index) => ({
      ...task,
      id: 'completed-' + index,
      title: 'Completed work ' + index,
      dueDate: date,
      status: 'completed',
      completedAt: date + 'T14:00:00.000Z',
    })),
    sessions: Array.from({ length: 4 }, (_, index) =>
      session(
        'long-' + index,
        date + 'T18:00:00.000Z',
        date,
        'stopwatch',
        28800,
      ),
    ),
  });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.reload();
  await expect(metric(page, 'Tasks Completed')).toHaveText('129 of 130');
  await expect(summary(page).locator('.focus-value')).toHaveText(
    '32h 25m goal 2h',
  );
  const valuesFit = await summary(page)
    .locator('dd')
    .evaluateAll((values) =>
      values.every((value) => value.scrollWidth <= value.clientWidth),
    );
  expect(valuesFit).toBe(true);
});

test('keeps keyboard Undo available until focus leaves and announces restoration to screen readers', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-11-27T17:00:00Z') });
  await page.goto('/overview');
  await expect(page.getByText('No pending tasks today.')).toBeVisible();
  await populateOverview(page);
  await page.reload();

  const task = page.locator('.overview-task').first();
  const receipt = page.locator('.overview-feedback');
  const undo = receipt.getByRole('button', { name: 'Undo' });
  const toast = page.locator('app-success-toast');
  await task.locator('.task-complete').press('Space');
  const announcement = page.locator('.overview-task-panel [role=status]');
  await expect(announcement).toHaveText('Task completed.');
  await page.clock.fastForward(4200);
  await expect(undo).toBeFocused();
  await undo.press('Enter');
  await expect(receipt).toHaveCount(0);
  await expect(announcement).toHaveText('Completion undone.');
  await expect(toast).toBeEmpty();
  await expect(page.locator('#today-tasks')).toBeFocused();
  await expect(page.locator('.overview-task')).toHaveCount(7);
});

test('pauses the four-second receipt on hover and resumes the remaining time', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name.endsWith('mobile'),
    'Pointer hover requires a mouse.',
  );
  await page.clock.install({ time: new Date('2026-11-27T17:00:00Z') });
  await page.goto('/overview');
  await expect(page.getByText('No pending tasks today.')).toBeVisible();
  await populateOverview(page);
  await page.reload();
  const receipt = page.locator('.overview-feedback');
  await page.locator('.task-complete').nth(2).click();
  await expect(receipt).toBeVisible();
  await page.clock.fastForward(1500);
  await receipt.hover();
  await page.clock.fastForward(5500);
  await expect(receipt.getByRole('button')).toBeEnabled();
  await page.mouse.move(0, 0);
  await page.clock.fastForward(1200);
  await expect(receipt).toBeVisible();
  await page.clock.fastForward(1600);
  await expect(receipt).toHaveCount(0);
  await expect(page.locator('.overview-task')).toHaveCount(6);
  await page.reload();
  await expect(page.locator('.overview-task')).toHaveCount(6);
  await expect(receipt).toHaveCount(0);
});

test('keeps creation feedback separate from task receipts', async ({
  page,
}) => {
  await page.goto('/overview');
  await expect(page.getByText('No pending tasks today.')).toBeVisible();
  const toast = page.locator('app-success-toast');
  const create = overviewActions(page);
  await create.press('Enter');
  await page
    .locator('#overview-create')
    .getByRole('button', { name: 'New Task' })
    .press('Enter');
  await page.locator('#task-title').fill('Future review');
  await page.locator('#task-due-date').fill('2026-11-29');
  await page.locator('#task-title').press('Enter');
  await expect(toast).toHaveText('Task created successfully.');
  await expect(create).toBeFocused();
  await expect(page.locator('.overview-task')).toHaveCount(1);
  await expect(toast).toBeEmpty({ timeout: 6500 });
  await expect(create).toBeFocused();
});

test('announces habit creation and subsequent toggles without inserting visible notices', async ({
  page,
}) => {
  await page.goto('/overview');
  await expect(page.getByText('No habits scheduled today.')).toBeVisible();
  await overviewActions(page).press('Enter');
  await page
    .locator('#overview-create')
    .getByRole('button', { name: 'New Habit' })
    .press('Enter');
  await page.locator('#habit-name').fill('Outline the day');
  await page.locator('dialog[open] form button[type="submit"]').press('Enter');
  const toast = page.locator('app-success-toast');
  await expect(toast).toHaveText('Habit created successfully.');
  await expect(overviewActions(page)).toBeFocused();
  const habits = page.locator('app-today-habits');
  const button = habits.locator('.habit-track');
  const announcement = habits.getByRole('status');
  await button.press('Enter');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(announcement).toHaveText('Habit completed.');
  await expect(announcement).toHaveClass(/sr-only/);
  await button.press('Space');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(announcement).toHaveText('Completion undone.');
  await expect(button).toBeFocused();
});

test('opens the Overview logger directly and retains completion and correction', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-11-27T17:00:00Z'));
  await page.goto('/overview');
  await expect(page.getByText('No habits scheduled today.')).toBeVisible();
  await populateOverview(page);
  await page.reload();
  const track = page.getByRole('button', {
    name: 'Log progress · Read nonfiction',
  });
  const row = page.locator('.overview-habit').filter({ has: track });
  await expect(row.getByText('4/10 pages')).toBeVisible();
  await track.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Read nonfiction' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^\+/ })).toHaveText([
    '+1',
    '+3',
    '+6',
  ]);
  const amount = page.getByRole('dialog').getByRole('textbox');
  await amount.fill('0');
  await amount.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('greater than zero');
  await amount.fill('6');
  await amount.press('Enter');
  await expect(row.getByText('10/10 pages')).toBeVisible();
  await expect(row.getByRole('status')).toHaveText('Progress saved. 10 pages');
  await expect(row.getByRole('status')).toHaveClass(/sr-only/);
  await expect(track).toHaveClass(/is-complete/);
  await expect(track).toBeFocused();
  await expect(metric(page, 'Habits Completed')).toHaveText('4 of 7');
  await track.press('Enter');
  await expect(dialog.getByText('Target reached')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^\+/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Edit total' }).press('Enter');
  await expect(amount).toBeFocused();
  await expect(amount).toHaveValue('10');
  await amount.fill('4');
  await amount.press('Enter');
  await expect(row.getByText('4/10 pages')).toBeVisible();
  await expect(row.getByRole('status')).toHaveText('Progress saved. 4 pages');
  await expect(metric(page, 'Habits Completed')).toHaveText('3 of 7');
});

test('logs fractional amounts after the weekly goal and corrects only today', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-11-27T17:00:00Z'));
  await page.goto('/overview');
  await expect(page.getByText('No habits scheduled today.')).toBeVisible();
  await populateOverview(page);
  await page.reload();
  const trigger = page.getByRole('button', {
    name: /Log progress.*Drink water/,
  });
  const row = page.locator('.overview-habit').filter({ has: trigger });
  const dialog = page.getByRole('dialog');
  const field = dialog.getByRole('textbox');
  await expect(trigger).toHaveClass(/is-attained/);
  await trigger.click();
  await expect(dialog.locator('.choices button')).toHaveText([
    '+0.65',
    '+1',
    '+1.3',
  ]);
  await field.fill('1.2345');
  await field.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('three decimal places');
  await field.fill('١٫٣');
  await field.press('Enter');
  await expect(row.getByText('2.5/2.5 L')).toBeVisible();
  await expect(trigger).toHaveClass(/is-complete/);
  await expect(metric(page, 'Habits Completed')).toHaveText('4 of 7');
  await trigger.click();
  await dialog.locator('.edit').click();
  await field.fill('0');
  await field.press('Enter');
  await expect(row.getByText('0/2.5 L')).toBeVisible();
  await expect(trigger).toHaveClass(/is-attained/);
  await expect(row.getByText('1/1 days finished this week')).toBeVisible();
  await expect(metric(page, 'Habits Completed')).toHaveText('3 of 7');
});

test('keeps the Overview draft on failure and logs each quick add once', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-11-27T17:00:00Z'));
  await page.goto('/overview');
  await expect(page.getByText('No habits scheduled today.')).toBeVisible();
  await populateOverview(page);
  await page.reload();
  const row = page.locator('.overview-habit').first();
  const trigger = row.locator('.habit-track');
  const dialog = page.getByRole('dialog');
  const field = dialog.getByRole('textbox');
  await trigger.click();
  await field.fill('2');
  await dialog.locator('.edit').click();
  await field.fill('0');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(field).toHaveValue('2');
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'habitDayTotals') {
        IDBObjectStore.prototype.put = original;
        throw new DOMException('Isolated write failure', 'QuotaExceededError');
      }
      return original.apply(this, args);
    };
  });
  await field.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('try again');
  await expect(field).toHaveValue('2');
  await expect(row.locator('.habit-compact-context').first()).toHaveText(
    '4/10 pages',
  );
  await field.press('Enter');
  await expect(row.getByText('6/10 pages')).toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog
    .locator('.choices button')
    .last()
    .evaluate((button) => {
      if (button instanceof HTMLButtonElement) {
        button.click();
        button.click();
      }
    });
  await expect(row.getByText('10/10 pages')).toBeVisible();
  await trigger.click();
  await field.fill('2');
  await field.press('Enter');
  await expect(row.getByText('12/10 pages')).toBeVisible();
  await page.reload();
  await expect(row.getByText('12/10 pages')).toBeVisible();
  await trigger.click();
  await expect(dialog.getByText('Target reached')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('keeps creation modal through dismissal and restores Quick Actions focus', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/overview');
  const trigger = overviewActions(page);
  const menu = page.locator('#overview-create');
  const dialog = page.getByRole('dialog', { name: 'Add task' });
  const open = async () => {
    await trigger.press('Enter');
    await menu.getByRole('button', { name: 'New Task' }).press('Enter');
    await expect(dialog).toHaveCSS('transform', 'none');
    await expect(menu).toBeHidden();
  };
  await open();
  await expect(dialog.locator('#task-title')).toBeFocused();
  await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open();
  await expect(dialog).toHaveCSS('transition-duration', '0s');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('keeps Quick Actions keyboard accessible with reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/overview');
  const trigger = overviewActions(page);
  const panel = page.locator('#overview-create');
  await trigger.press('Enter');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveCSS('transition-duration', '0s');
  await expect(trigger.locator('.create-plus:visible')).toHaveCSS(
    'transition-duration',
    '0s',
  );
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'New Task' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(panel).toBeHidden();
});

test('opens mobile Settings directly and restores focus after Quick Actions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/overview');
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  const sheet = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(page.locator('#workspace-account')).toHaveCount(0);
  await expect(settings).toHaveAttribute('aria-haspopup', 'dialog');
  const create = overviewActions(page);
  const createPanel = page.locator('#overview-create');
  await create.press('Enter');
  await expect(createPanel).toBeVisible();
  await expect(createPanel.locator('.shell-popover-action')).toHaveText([
    'Task',
    'Habit',
    'Focus',
  ]);
  await expect(createPanel.locator('app-icon svg use')).toHaveCount(3);
  for (const [index, name] of ['tasks', 'habits', 'focus'].entries()) {
    await expect(createPanel.locator('use').nth(index)).toHaveAttribute(
      'href',
      'assets/doop-icons.svg#' + name,
    );
  }
  await page.keyboard.press('Tab');
  await expect(
    createPanel.getByRole('button', { name: 'New Task' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(createPanel).toBeHidden();
  await expect(create).toBeFocused();
  await expect(create.locator('.mobile-plus')).toBeVisible();
  await create.click();
  await expect(createPanel).toBeVisible();
  await settings.click();
  await expect(createPanel).toBeHidden();
  await expect(sheet).toBeVisible();
  const close = sheet.getByRole('button', { name: 'Close', exact: true });
  await expect(close).toBeFocused();
  await expect(
    sheet.getByText(/keeps your workspace in this browser/),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings).toBeFocused();

  await create.press('Enter');
  await settings.press('Space');
  await expect(createPanel).toBeHidden();
  await expect(close).toBeFocused();
  await close.press('Enter');
  await expect(settings).toBeFocused();
  await expect(page).toHaveURL(/\/overview$/);
});

test('opens mobile Settings from the Arabic Overview header at 320px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/overview');
  await expect(page.getByText('No pending tasks today.')).toBeVisible();
  await write(
    page,
    {},
    {},
    { language: 'ar', appearance: 'system', theme: 'emerald' },
  );
  await page.reload();
  const gear = page.getByRole('button', { name: 'الإعدادات', exact: true });
  await gear.click();
  const dialog = page.getByRole('dialog', { name: 'الإعدادات', exact: true });
  await expect(
    dialog.getByRole('button', { name: 'إغلاق', exact: true }),
  ).toBeFocused();
  await expect(dialog.getByText(/في هذا المتصفح على هذا الجهاز/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(gear).toBeFocused();
});

test('updates task workload and focus totals at local midnight while preserving stored dates', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-03-07T21:59:00Z') });
  await page.goto('/overview');
  await expect(summary(page)).toContainText('2 hr daily goal');
  const createdAt = '2026-03-06T09:00:00.000Z';
  const base = {
    createdAt,
    updatedAt: createdAt,
    deletedAt: null,
    expectedSessions: null,
    completedAt: null,
    status: 'pending',
    priority: 'medium',
  };
  await write(page, {
    tasks: [
      {
        ...base,
        id: 'old-due',
        title: 'Previous day',
        dueDate: '2026-03-07',
        status: 'completed',
        updatedAt: '2026-03-07T21:58:00.000Z',
        completedAt: '2026-03-07T21:58:00.000Z',
      },
      { ...base, id: 'new-due', title: 'Read notes', dueDate: '2026-03-08' },
      { ...base, id: 'undated', title: 'Undated', dueDate: null },
      {
        ...base,
        id: 'deleted',
        title: 'Removed',
        dueDate: '2026-03-08',
        deletedAt: createdAt,
      },
    ],
    sessions: [
      session(
        'prior',
        '2026-03-07T21:50:00.000Z',
        '2026-03-07',
        'stopwatch',
        60,
      ),
    ],
  });
  await page.reload();
  await expect(metric(page, 'Tasks Completed')).toHaveText('1 of 3');
  await expect(metric(page, 'Focus Time')).toContainText('1 min');
  await page.clock.fastForward(65_000);
  await expect(page.locator('main header time')).toHaveAttribute(
    'datetime',
    '2026-03-08',
  );
  await expect(metric(page, 'Tasks Completed')).toHaveText('0 of 2');
  await expect(metric(page, 'Focus Time')).toContainText('0 sec');
  const mark = page.getByRole('button', { name: 'Mark complete · Read notes' });
  await mark.press('Enter');
  await expect(metric(page, 'Tasks Completed')).toHaveText('1 of 2');
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeFocused();
  await undo.press('Enter');
  await expect(metric(page, 'Tasks Completed')).toHaveText('0 of 2');
  await expect(page.locator('#today-tasks')).toBeFocused();
});

test('recovers invalid focus history by keyboard and keeps planning usable', async ({
  page,
}) => {
  await page.goto('/overview');
  await expect(summary(page)).toContainText('2 hr daily goal');
  await write(page, { sessions: [{ id: 'invalid' }] });
  await page.reload();
  await expect(metric(page, 'Focus Time')).toHaveText('—Unavailable');
  await expect(summary(page).getByRole('alert')).toBeVisible();
  await openSettings(page);
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(
    settings.getByText(/Protected recovery is active/),
  ).toBeVisible();
  await expect(
    settings.getByRole('button', { name: 'Factory Reset', exact: true }),
  ).toBeDisabled();
  await page.keyboard.press('Escape');
  await overviewActions(page).press('Enter');
  await expect(page.getByRole('button', { name: 'New Task' })).toBeEnabled();
  await page.keyboard.press('Escape');
  const retry = summary(page).getByRole('button', { name: 'Retry focus time' });
  await retry.press('Enter');
  await expect(summary(page).getByRole('alert')).toBeVisible();
  await expect(retry).toBeFocused();
  await write(page, {}, { sessions: ['invalid'] });
  await retry.press('Enter');
  await expect(metric(page, 'Focus Time')).toContainText('0 sec');
  await expect(summary(page).getByRole('heading')).toBeFocused();
  await openSettings(page);
  await expect(
    settings.getByRole('button', { name: 'Factory Reset', exact: true }),
  ).toBeEnabled();
});

test('distinguishes a pending workspace load from empty metrics', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!location.search.includes('fixture=loading')) return;
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) {
      const request = open.call(this, name, version);
      request.addEventListener('success', (event) =>
        event.stopImmediatePropagation(),
      );
      return request;
    };
  });
  await page.goto('/overview?fixture=loading');
  await expect(summary(page).getByRole('status')).toHaveText(
    'Loading daily summary…',
  );
  await expect(page.getByText('No pending tasks today.')).toHaveCount(0);
  await expect(page.getByText('No habits scheduled today.')).toHaveCount(0);
  await page.goto('/overview');
  await expect(summary(page).getByRole('status')).toHaveCount(0);
  await expect(page.getByText('No pending tasks today.')).toBeVisible();
  await expect(page.getByText('No habits scheduled today.')).toBeVisible();
});
