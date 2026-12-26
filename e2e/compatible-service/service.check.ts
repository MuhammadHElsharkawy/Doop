import { readFile } from 'node:fs/promises';
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { startStage } from '../staging-release/server';
import {
  decodeRecoveryPortable,
  encodeRecoveryPortable,
} from '../portable-v3/codec';
import { metrics } from '../portable-v3/fixture';
import type {} from './fixture';
import type { Runtime } from './focus-contract';
import { focusRollup } from './focus-report';
import type {} from '../legacy-cutover/focus-handoff-entry';

const requestId = 'h8g-recovery';
let stage: Awaited<ReturnType<typeof startStage>>;
test.beforeEach(async () => {
  stage = await startStage(0, true);
});
test.afterEach(async () => {
  await stage?.close();
});
const origin = (path: string) => stage.origin + path;
const btn = (page: Page | Locator, name: string) =>
  page.getByRole('button', { name, exact: true });
const status = (page: Page) => page.getByRole('status');
const committed = (page: Page) =>
  expect(status(page)).toHaveText('Workspace change saved.');
const nav = (page: Page, name: string) => btn(page, name).click();
const service = () => origin(stage.paths.compatible!) + '?request=' + requestId;
const primary = () => origin(stage.paths.candidate) + '?request=' + requestId;
async function ready(page: Page) {
  await page.goto(service());
  await expect(status(page)).toContainText(
    'Committed version 6 workspace verified.',
  );
}
async function fixture(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto(origin('/__h8g-fixture'));
  return page;
}
async function file(page: Page) {
  await btn(page, 'Prepare Backup v3').click();
  const download = page.getByRole('link', { name: 'Download Backup v3' });
  await expect(download).toBeVisible({ timeout: 15_000 });
  const [artifact] = await Promise.all([
    page.waitForEvent('download'),
    download.click(),
  ]);
  return artifact.path();
}
const decode = async (path: string) =>
  decodeRecoveryPortable(new Blob([new Uint8Array(await readFile(path))]));
async function source(page: Page) {
  await page.goto(origin(stage.paths.historical));
  await expect(btn(page, 'Add task')).toBeEnabled();
  await page.goto(origin(stage.paths.prepared));
  await btn(page, 'Enroll disposable workspace').click();
  await expect(status(page)).toContainText('Disposable workspace enrolled');
  await btn(page, 'Join prepared clients').click();
  await expect(status(page)).toContainText('Prepared client joined');
  await page.evaluate(async (request) => {
    await window.doopPrepared.seedMixed();
    await window.doopPrepared.request(request);
    await window.doopPrepared.acknowledge(request);
    await window.doopPrepared.prepare(request);
    await window.doopPrepared.begin(request);
  }, requestId);
}

test('H8-G true v5 cutover, primary outage, supported workflows, and return on updated authority', async ({
  page,
  context,
  request,
}) => {
  await source(page);
  stage.candidateAvailable(false);
  expect((await request.get(primary())).status()).toBe(503);
  const recovery = await context.newPage();
  await recovery.goto(origin(stage.paths.fallback) + '?lang=en');
  await expect(status(recovery)).toContainText('Read-only mode');
  const baseModel = await decode(await file(recovery));
  const serverAssets: string[] = [];
  const app = await context.newPage();
  app.on('request', (r) => serverAssets.push(r.url()));
  await ready(app);
  await nav(app, 'Tasks');
  await app.getByLabel('Task title').fill('Recovery workflow');
  await btn(app, 'Create task').click();
  await committed(app);
  await btn(app, 'Recovery workflow').click();
  await app.getByLabel('Task title').fill('');
  await expect(app.locator('[aria-label="Task draft"]')).toContainText(
    'Task draft kept',
  );
  expect(
    (await decode(await file(app))).base.tasks.some(
      (row) => row.title === 'Recovery workflow',
    ),
  ).toBe(true);
  await app.reload();
  await expect(status(app)).toContainText('Committed version 6');
  await nav(app, 'Tasks');
  await btn(app, 'Recovery workflow').click();
  await btn(app, 'Restore for review').focus();
  await btn(app, 'Restore for review').press('Enter');
  await expect(app.getByLabel('Task title')).toBeFocused();
  await expect(app.getByLabel('Task title')).toHaveValue('');
  await app.getByLabel('Task title').fill('Restored service task');
  await app.getByLabel('Priority').selectOption('high');
  await app.getByLabel('Due date').fill('2026-12-15');
  await app.getByLabel('Expected Focus Sessions').fill('3');
  await btn(app, 'Save task details').click();
  await committed(app);
  await btn(app, 'Complete task').click();
  await committed(app);
  await btn(app, 'Reopen task').click();
  await committed(app);
  app.once('dialog', (dialog) => dialog.accept());
  await btn(app, 'Delete task').click();
  await committed(app);
  await btn(app, 'Undo deletion').click();
  await committed(app);
  await nav(app, 'Overview');
  await expect(btn(app, 'Restored service task')).toBeVisible();
  await nav(app, 'Habits');
  await app.getByLabel('Habit name').fill('Recovery reading');
  await btn(app, 'Create binary habit').click();
  await committed(app);
  const concurrent = await context.newPage();
  await ready(concurrent);
  await nav(concurrent, 'Habits');
  await btn(app, 'Complete Recovery reading').click();
  await committed(app);
  await btn(concurrent, 'Complete Recovery reading').click();
  await expect(concurrent.getByRole('alert')).toContainText(
    'Workspace changed',
  );
  await concurrent.close();
  await btn(app, 'Undo Recovery reading').click();
  await committed(app);
  await btn(app, 'Archive Recovery reading').click();
  await committed(app);
  await btn(app, 'Restore Recovery reading').click();
  await committed(app);
  const occurrence = app.getByLabel('Occurrence date');
  await occurrence.fill('2026-03-10');
  await occurrence.blur();
  await expect(occurrence).toHaveValue('2026-03-10');
  await btn(app, 'Complete Walk').click();
  await committed(app);
  await btn(app, 'Undo Walk').click();
  await committed(app);
  await app.getByLabel('Habit name').fill('Recovery weekdays');
  await app.getByRole('checkbox', { name: 'Sunday' }).uncheck();
  await app.getByRole('checkbox', { name: 'Saturday' }).uncheck();
  await btn(app, 'Create binary habit').click();
  await committed(app);
  await nav(app, 'Settings');
  await app.getByLabel('Week starts on').selectOption('6');
  await app.getByLabel('Appearance').selectOption('dark');
  await btn(app, 'Save Settings').click();
  await committed(app);
  await nav(app, 'Focus');
  await expect(btn(app, 'Start Pomodoro')).toBeVisible();
  await expect(btn(app, 'Start Stopwatch')).toBeVisible();
  await nav(app, 'Progress');
  await expect(
    app.getByRole('table', { name: 'Progress for the selected dates' }),
  ).toBeVisible();
  const output = await decode(await file(app));
  const task = output.base.tasks.find(
    (row) => row.title === 'Restored service task',
  );
  expect(task).toMatchObject({
    priority: 'high',
    expectedSessions: 3,
    dueDate: '2026-12-15',
    status: 'pending',
    deletedAt: null,
  });
  expect(
    output.base.habits.find((row) => row.name === 'Recovery reading'),
  ).toMatchObject({
    status: 'active',
    archivePeriods: [{ from: expect.any(String), until: expect.any(String) }],
  });
  const weekdayHabit = output.base.habits.find(
    (row) => row.name === 'Recovery weekdays',
  );
  expect(
    output.base.schedules.find((row) => row.habitId === weekdayHabit?.id)
      ?.weekdays,
  ).toEqual([1, 2, 3, 4, 5]);
  expect(output.base.completions).toEqual(baseModel.base.completions);
  expect(output.base.settings.preferences.appearance).toBe('dark');
  expect(output.workspace.lineageId).toBe(baseModel.workspace.lineageId);
  expect(output.extensions).toEqual(baseModel.extensions);
  expect(
    serverAssets.every((asset) =>
      asset.startsWith(origin(stage.paths.compatible!)),
    ),
  ).toBe(true);
  stage.candidateAvailable(true);
  const resumed = await context.newPage();
  await resumed.goto(primary());
  await expect(status(resumed)).toContainText('Committed version 6');
  await btn(resumed, 'Write staging receipt').click();
  await expect(status(resumed)).toContainText('Staging receipt committed');
  await app.reload();
  await expect(status(app)).toContainText('Committed version 6');
  expect(await decode(await file(app))).toEqual(output);
});

test('H8-G advanced records, packed tasks and Focus intervals survive narrow patches and portable recovery', async ({
  context,
  page,
}) => {
  const setup = await fixture(context);
  const original = await setup.evaluate(
    (request) => window.doopServiceFixture.seed(request),
    requestId,
  );
  expect(original).toBeDefined();
  const baseline = await decodeRecoveryPortable(
    await encodeRecoveryPortable(original!.model),
  );
  await ready(page);
  await nav(page, 'Tasks');
  await expect(
    page.getByText(
      'Task creation is unavailable while manual order is stored.',
    ),
  ).toBeVisible();
  const target =
    original!.model.base.tasks.find(
      (row) =>
        !row.deletedAt &&
        original!.model.extensions.taskDetails.some(
          (detail) => detail.taskId === row.id,
        ),
    ) ?? original!.model.base.tasks.find((row) => !row.deletedAt)!;
  await page.getByLabel('Search tasks').fill(target.title);
  await btn(page, target.title).click();
  await page.getByLabel('Task title').fill('Preserved advanced fields');
  await btn(page, 'Save task details').click();
  await committed(page);
  await expect(btn(page, 'Delete task')).toBeDisabled();
  await nav(page, 'Habits');
  await expect(
    page.getByText('Extended habit. Read-only.').first(),
  ).toBeVisible();
  await nav(page, 'Focus');
  const historical = original!.model.base.sessions.find(
    (row) =>
      original!.model.extensions.focusEvidence.some(
        (item) => item.sessionId === row.id,
      ) &&
      !original!.model.extensions.focusTombstones.some(
        (item) => item.sessionId === row.id,
      ),
  )!;
  const visible = original!.model.base.sessions
    .filter(
      (row) =>
        !original!.model.extensions.focusTombstones.some(
          (item) => item.sessionId === row.id,
        ),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  const form = page
    .locator('form')
    .nth(visible.findIndex((row) => row.id === historical.id));
  await form.getByLabel('Linked task').selectOption(target.id);
  await btn(form, 'Save Focus association').click();
  await committed(page);
  await nav(page, 'Progress');
  await expect(
    page.getByRole('rowheader', { name: 'Verified Focus seconds' }),
  ).toBeVisible();
  const path = await file(page);
  const exported = await decode(path);
  expect(exported.extensions).toEqual(baseline.extensions);
  const changed = exported.base.tasks.find((task) => task.id === target.id)!;
  expect({
    ...changed,
    title: target.title,
    updatedAt: target.updatedAt,
  }).toEqual(target);
  expect(
    exported.base.tasks
      .filter((task) => task.id !== target.id)
      .sort((a, b) => a.id.localeCompare(b.id)),
  ).toEqual(
    original!.model.base.tasks
      .filter((task) => task.id !== target.id)
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
  expect(
    exported.base.sessions.find((session) => session.id === historical.id),
  ).toEqual({
    ...historical,
    taskId: target.id,
    taskTitleSnapshot: 'Preserved advanced fields',
  });
  expect(
    await setup.evaluate(() => window.doopServiceFixture.local('draft')),
  ).toBe('Unpublished local draft');
  await setup.locator('input').setInputFiles(path);
  const recovered = await setup.evaluate(() =>
    window.doopServiceFixture.independentCopy(),
  );
  expect(recovered.identical).toBe(true);
  expect(recovered.model.extensions).toEqual(exported.extensions);
  expect(recovered.metrics).toEqual(metrics(exported));
});

test('H8-H checkpoints drafts across tabs, retries a failed save, and refuses stale generation', async ({
  context,
  page,
}) => {
  await source(page);
  await ready(page);
  await nav(page, 'Tasks');
  await page.getByLabel('Task title').fill('Draft witness');
  await btn(page, 'Create task').click();
  await committed(page);
  const peer = await context.newPage();
  await ready(peer);
  await nav(peer, 'Tasks');
  for (const client of [page, peer]) await btn(client, 'Draft witness').click();
  const draftStatus = page.locator('[aria-label="Task draft"]');
  await page.getByLabel('Task title').fill('');
  await expect(draftStatus).toContainText('Task draft kept');
  await peer.getByLabel('Task title').fill('Stale draft');
  await expect(peer.getByRole('alert')).toContainText('Task draft changed');
  await btn(peer, 'Refresh workspace').click();
  await btn(peer, 'Discard task draft').click();
  await expect(peer.locator('[aria-label="Task draft"]')).toHaveText(
    'Task draft discarded.',
  );
  await btn(page, 'Refresh workspace').click();
  await expect(page.getByLabel('Task title')).toHaveValue('Draft witness');

  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    let failed = false;
    IDBObjectStore.prototype.put = function (value, key) {
      if (!failed && this.name === 'control' && key === 'head') {
        failed = true;
        throw new DOMException(
          'Injected draft-save failure',
          'QuotaExceededError',
        );
      }
      return put.call(this, value, key);
    };
  });
  await page.getByLabel('Task title').fill('Autosave retry witness');
  await expect(page.getByRole('alert')).toContainText(
    'Injected draft-save failure',
  );
  expect(
    (await decode(await file(page))).base.tasks.some(
      (row) => row.title === 'Draft witness',
    ),
  ).toBe(true);
  await btn(page, 'Retry last save').click();
  await committed(page);
  await expect(page.getByLabel('Task title')).toHaveValue(
    'Autosave retry witness',
  );

  await page.getByLabel('Due date').fill('2026-12-16');
  await btn(page, 'Back to task list').click();
  await btn(page, 'Autosave retry witness').click();
  await expect(page.getByLabel('Due date')).toHaveValue('2026-12-16');

  const setup = await fixture(context);
  await setup.evaluate(() => window.doopServiceFixture.changeGeneration());
  await page.getByLabel('Task title').fill('Obsolete generation');
  await expect(page.getByRole('alert')).toContainText(
    'Workspace generation changed',
  );
  expect(
    await setup.evaluate(() => window.doopServiceFixture.local('draft')),
  ).toBeUndefined();
});

test('H8-G cross-tab conflict, native quota rollback, and stale generation do not overwrite state', async ({
  context,
  page,
}) => {
  const setup = await fixture(context);
  await setup.evaluate(
    (request) => window.doopServiceFixture.seed(request),
    requestId,
  );
  await ready(page);
  const peer = await context.newPage();
  await ready(peer);
  for (const p of [page, peer]) {
    await nav(p, 'Tasks');
    await p.getByLabel('Search tasks').fill('Reopened task');
    await btn(p, 'Reopened task').click();
  }
  await page.getByLabel('Task title').fill('Winning title');
  await btn(page, 'Save task details').click();
  await committed(page);
  await peer.getByLabel('Task title').fill('Stale title');
  await btn(peer, 'Save task details').click();
  await expect(peer.getByRole('alert')).toContainText('Workspace changed');
  await btn(peer, 'Refresh workspace').click();
  await expect(peer.getByLabel('Task title')).toHaveValue('Winning title');
  await peer.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    let injected = false;
    IDBObjectStore.prototype.put = function (value, key) {
      if (!injected && this.name === 'control' && key === 'head') {
        injected = true;
        throw new DOMException('Injected quota failure', 'QuotaExceededError');
      }
      return put.call(this, value, key);
    };
  });
  await peer.getByLabel('Task title').fill('Retry value');
  await btn(peer, 'Save task details').click();
  await expect(peer.getByRole('alert')).toContainText('Injected quota failure');
  await page.reload();
  await expect(status(page)).toContainText('Committed version 6');
  await nav(page, 'Tasks');
  await page.getByLabel('Search tasks').fill('Winning title');
  await expect(btn(page, 'Winning title')).toBeVisible();
  await btn(peer, 'Retry last save').click();
  await committed(peer);
  await expect(peer.getByLabel('Task title')).toHaveValue('Retry value');
  await setup.evaluate(() => window.doopServiceFixture.changeGeneration());
  await peer.getByLabel('Task title').fill('Unadmitted');
  await btn(peer, 'Save task details').click();
  await expect(peer.getByRole('alert')).toContainText(
    'Workspace generation changed',
  );
});

test('H8-G lost acknowledgement retries once and export cancellation preserves authority', async ({
  context,
  page,
}) => {
  const setup = await fixture(context);
  const original = await setup.evaluate(
    (request) => window.doopServiceFixture.seed(request),
    requestId,
  );
  await ready(page);
  await page.evaluate(() => {
    let failNextOpen = false;
    const put = IDBObjectStore.prototype.put;
    const open = IDBFactory.prototype.open;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'control' && key === 'head')
        this.transaction.addEventListener(
          'complete',
          () => {
            failNextOpen = true;
          },
          { once: true },
        );
      return put.call(this, value, key);
    };
    IDBFactory.prototype.open = function (name, version) {
      if (failNextOpen) {
        failNextOpen = false;
        throw new Error('Injected lost post-commit acknowledgement');
      }
      return open.call(this, name, version);
    };
  });
  await nav(page, 'Settings');
  await page.getByLabel('Appearance').selectOption('dark');
  await btn(page, 'Save Settings').click();
  await expect(page.getByRole('alert')).toContainText(
    'Injected lost post-commit acknowledgement',
  );
  await btn(page, 'Retry last save').click();
  await committed(page);
  const before = await decode(await file(page));
  expect(before.workspace.sourceRevision).toBe(
    original!.model.workspace.sourceRevision + 1,
  );
  await page.evaluate(() => {
    const property = Object.getOwnPropertyDescriptor(
      IDBRequest.prototype,
      'onsuccess',
    )!;
    let hold = true;
    Object.defineProperty(IDBRequest.prototype, 'onsuccess', {
      ...property,
      set(listener) {
        if (!hold || !(this instanceof IDBOpenDBRequest))
          return property.set!.call(this, listener);
        hold = false;
        property.set!.call(this, (event: Event) => {
          addEventListener(
            'h8g-release-open',
            () => listener.call(this, event),
            { once: true },
          );
        });
      },
    });
  });
  await btn(page, 'Prepare Backup v3').click();
  await btn(page, 'Cancel export').click();
  await expect(status(page)).toHaveText('Export cancelled.');
  await expect(
    page.getByRole('link', { name: 'Download Backup v3' }),
  ).toBeHidden();
  await page.evaluate(() => dispatchEvent(new Event('h8g-release-open')));
  expect(await decode(await file(page))).toEqual(before);
});

test('H8-G genuine Chromium termination rolls back a staged supported write', async ({
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium',
    'Native kill and restart use Chromium CDP',
  );
  const profile = info.outputPath('service-crash');
  const first = await chromium.launchPersistentContext(profile);
  let prior: Awaited<ReturnType<typeof window.doopServiceFixture.seed>>;
  let intended: 'dark' | 'light';
  try {
    const setup = await fixture(first);
    prior = await setup.evaluate(
      (request) => window.doopServiceFixture.seed(request),
      requestId,
    );
    intended =
      prior!.model.base.settings.preferences.appearance === 'dark'
        ? 'light'
        : 'dark';
    const page = await first.newPage();
    await ready(page);
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        const result = put.call(this, value, key);
        if (this.name === 'control' && key === 'head') {
          const next = () => {
            document.documentElement.dataset['stagedServiceWrite'] = 'true';
            this.get('head').onsuccess = next;
          };
          result.addEventListener('success', next, { once: true });
        }
        return result;
      };
    });
    await nav(page, 'Settings');
    await page.getByLabel('Appearance').selectOption(intended);
    await btn(page, 'Save Settings').click();
    await expect(page.locator('html')).toHaveAttribute(
      'data-staged-service-write',
      'true',
    );
    const closed = first.waitForEvent('close', { timeout: 15_000 });
    const cdp = await first.newCDPSession(page);
    await cdp.send('Browser.crash').catch(() => undefined);
    await closed;
  } finally {
    await first.close().catch(() => undefined);
  }
  const restarted = await chromium.launchPersistentContext(profile);
  try {
    const page = await restarted.newPage();
    await ready(page);
    await nav(page, 'Settings');
    await expect(page.getByLabel('Appearance')).toHaveValue(
      prior!.model.base.settings.preferences.appearance,
    );
    expect((await decode(await file(page))).workspace.sourceRevision).toBe(
      prior!.model.workspace.sourceRevision,
    );
    await page.getByLabel('Appearance').selectOption(intended);
    await btn(page, 'Save Settings').click();
    await committed(page);
    expect(
      (await decode(await file(page))).base.settings.preferences.appearance,
    ).toBe(intended);
  } finally {
    await restarted.close();
  }
});

test('H8-G persisted null week start uses the product default and accepts a compatible override', async ({
  context,
  page,
}) => {
  const seed = await fixture(context);
  await seed.evaluate(
    (request) => window.doopServiceFixture.seed(request, 'default-week'),
    requestId,
  );
  await ready(page);
  await nav(page, 'Settings');
  await expect(page.getByLabel('Week starts on')).toHaveValue('6');
  await page.getByLabel('Week starts on').selectOption('1');
  await btn(page, 'Save Settings').click();
  await committed(page);
  expect(
    (await decode(await file(page))).base.settings.workspace?.weekStartsOn,
  ).toBe(1);
});

test('H8-G missing marker, unknown critical record and future schema refuse startup', async ({
  browser,
}) => {
  for (const fault of ['missing', 'unknown', 'future'] as const) {
    const context = await browser.newContext();
    try {
      const seed = await fixture(context);
      await seed.evaluate(
        ({ id, fault }) => window.doopServiceFixture.seed(id, fault),
        { id: requestId, fault },
      );
      const page = await context.newPage();
      await page.goto(service());
      await expect(status(page)).toHaveText('Workspace unavailable.');
      await expect(page.getByRole('alert')).not.toBeEmpty();
      await expect(btn(page, 'Prepare Backup v3')).toBeDisabled();
      await expect(btn(page, 'Tasks')).toBeHidden();
    } finally {
      await context.close();
    }
  }
});

async function liveRuntime(setup: Page) {
  return setup.evaluate(() =>
    window.doopServiceFixture.local('focus-runtime:1'),
  ) as Promise<Runtime | undefined>;
}

async function watchTime(page: Page, setup: Page, milliseconds: number) {
  const mark = await liveRuntime(setup);
  await page.clock.fastForward(milliseconds);
  await expect
    .poll(async () => (await liveRuntime(setup))?.revision)
    .not.toBe(mark?.revision);
}

test('H8-I same-origin outage preserves live and saved Focus, portable metrics and pending long break', async ({
  page,
  context,
  request,
}) => {
  await source(page);
  stage.candidateAvailable(false);
  expect((await request.get(primary())).status()).toBe(503);
  const fallback = await context.newPage();
  await fallback.goto(origin(stage.paths.fallback) + '?lang=en');
  await expect(status(fallback)).toContainText('Read-only mode');
  const baseline = await decode(await file(fallback));
  const setup = await fixture(context);
  await page.clock.install();
  await ready(page);
  await nav(page, 'Tasks');
  await page.getByLabel('Task title').fill('Outage work');
  await btn(page, 'Create task').click();
  await committed(page);
  await nav(page, 'Habits');
  await page.getByLabel('Habit name').fill('Outage habit');
  await btn(page, 'Create binary habit').click();
  await committed(page);
  await btn(page, 'Complete Outage habit').click();
  await committed(page);
  await nav(page, 'Settings');
  await page.getByLabel('Week starts on').selectOption('1');
  await page.getByLabel('Pomodoros per long break').fill('1');
  await page.getByLabel('Short break minutes').fill('1');
  await page.getByLabel('Long break minutes').fill('1');
  await btn(page, 'Save Settings').click();
  await committed(page);
  await nav(page, 'Focus');
  await page.clock.setSystemTime(
    await page.evaluate(() => new Date(2026, 11, 18, 23, 58).getTime()),
  );
  await page.getByLabel('Pomodoro minutes').fill('5');
  await page
    .getByLabel('Focus task', { exact: true })
    .selectOption({ label: 'Outage work' });
  await btn(page, 'Start Pomodoro').click();
  const focus = page.getByRole('region', { name: 'Live Focus' });
  await expect(focus.getByText('Pomodoro running')).toBeVisible();
  await watchTime(page, setup, 20_000);
  await btn(page, 'Pause').click();
  await expect(focus.getByText('Pomodoro paused')).toBeVisible();
  await watchTimeByPause(page, setup);
  await btn(page, 'Resume').click();
  await expect(focus.getByText('Pomodoro running')).toBeVisible();
  for (let i = 0; i < 5; i++) await watchTime(page, setup, 51_000);
  await watchTime(page, setup, 40_000);
  await expect(focus.getByText('Long break pending')).toBeVisible();

  const saved = await decode(await file(page));
  const session = saved.base.sessions.find(
    (row) => row.taskTitleSnapshot === 'Outage work',
  );
  expect(session).toMatchObject({
    type: 'timer',
    status: 'completed',
    actualDurationSeconds: 300,
  });
  expect(saved.base.sessions).toHaveLength(baseline.base.sessions.length + 1);
  expect(saved.extensions.focusCycle).toEqual({
    completedFocusSessions: 1,
    pendingBreak: 'long',
  });
  const date = session!.completionLocalDate;
  const evidence = saved.extensions.focusEvidence.find(
    (row) => row.sessionId === session!.id,
  );
  expect([...new Set(evidence?.segments.map((span) => span.date))]).toEqual([
    '2026-12-18',
    '2026-12-19',
  ]);
  const report = focusRollup(saved, '1900-01-01', '2100-01-01');
  expect(report.pomodoros).toBe(
    focusRollup(baseline, '1900-01-01', '2100-01-01').pomodoros + 1,
  );
  expect(report.seconds).toBe(
    focusRollup(baseline, '1900-01-01', '2100-01-01').seconds + 300,
  );
  expect(saved.base.settings.workspace?.weekStartsOn).toBe(1);
  expect(saved.base.habits.some((row) => row.name === 'Outage habit')).toBe(
    true,
  );
  const path = await file(page);
  await setup.locator('input').setInputFiles(path);
  const restored = await setup.evaluate(() =>
    window.doopServiceFixture.independentCopy(false),
  );
  expect(restored.identical).toBe(true);
  expect(restored.model).toEqual(saved);
  expect(focusRollup(restored.model, date, date)).toEqual(
    focusRollup(saved, date, date),
  );

  await btn(page, 'Start Break').click();
  await expect(focus.getByText('Long break running')).toBeVisible();
  await btn(page, 'Pause').click();
  await expect(focus.getByText('Long break paused')).toBeVisible();
  const paused = await liveRuntime(setup);
  await fallback.reload();
  await expect(status(fallback)).toContainText('Read-only mode');
  const whileActive = await decode(await file(fallback));
  expect(whileActive.base.sessions).toEqual(saved.base.sessions);
  expect(await liveRuntime(setup)).toEqual(paused);

  stage.candidateAvailable(true);
  const returned = await context.newPage();
  await returned.goto(primary());
  await expect(returned.getByText('Long break paused')).toBeVisible();
  await btn(returned, 'Review saved Focus').click();
  await expect(btn(returned, 'Skip Break')).toBeVisible();
  expect((await liveRuntime(setup))?.active?.sessionId).toBe(
    paused!.active!.sessionId,
  );
  await btn(returned, 'Skip Break').click();
  await expect(returned.getByText('Completed in cycle: 0')).toBeVisible();
  await btn(returned, 'Write staging receipt').click();
  await expect(status(returned)).toContainText('Staging receipt committed.');
});

async function watchTimeByPause(page: Page, setup: Page) {
  const paused = await liveRuntime(setup);
  await page.clock.fastForward(35_000);
  expect(await liveRuntime(setup)).toEqual(paused);
}

test('H8-I blocks stale owners and clock jumps and saves a recovered Stopwatch only once', async ({
  page,
  context,
}) => {
  await source(page);
  const setup = await fixture(context);
  await page.clock.install();
  await ready(page);
  await nav(page, 'Focus');
  const peer = await context.newPage();
  await peer.clock.install();
  await ready(peer);
  await nav(peer, 'Focus');
  await Promise.all([
    btn(page, 'Start Stopwatch').click(),
    btn(peer, 'Start Stopwatch').click(),
  ]);
  await expect
    .poll(async () => (await liveRuntime(setup))?.active?.type)
    .toBe('stopwatch');
  const ownerRuntime = await liveRuntime(setup);
  expect(ownerRuntime?.active?.type).toBe('stopwatch');
  const winner = (await btn(page, 'Pause').isVisible()) ? page : peer;
  const other = winner === page ? peer : page;
  await expect(btn(winner, 'Pause')).toBeVisible();
  await watchTime(winner, setup, 35_000);
  await watchTime(winner, setup, 35_000);
  await expect(btn(other, 'Review saved Focus')).toBeVisible();
  await btn(other, 'Review saved Focus').click();
  await expect(other.getByText('Stopwatch paused')).toBeVisible();
  expect((await liveRuntime(setup))?.active?.sessionId).toBe(
    ownerRuntime?.active?.sessionId,
  );
  await winner.clock.fastForward(10_000);
  await expect(btn(winner, 'Review saved Focus')).toBeVisible();
  await winner.close();

  await other.evaluate(() => {
    const original = IDBObjectStore.prototype.add;
    let fail = true;
    IDBObjectStore.prototype.add = function (value, key) {
      if (this.name === 'sessions' && fail) {
        fail = false;
        throw new DOMException(
          'Injected Focus quota failure',
          'QuotaExceededError',
        );
      }
      return original.call(this, value, key);
    };
  });
  await btn(other, 'Save Stopwatch').click();
  await expect(other.getByText('Injected Focus quota failure')).toBeVisible();
  expect((await liveRuntime(setup))?.active?.sessionId).toBe(
    ownerRuntime?.active?.sessionId,
  );
  await other.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    const open = IDBFactory.prototype.open;
    let arm = true;
    let fail = false;
    IDBObjectStore.prototype.put = function (value, key) {
      const result = put.call(this, value, key);
      if (arm && this.name === 'control' && key === 'head') {
        arm = false;
        result.addEventListener(
          'success',
          () => {
            fail = true;
          },
          { once: true },
        );
      }
      return result;
    };
    IDBFactory.prototype.open = function (name, version) {
      if (fail) {
        fail = false;
        throw new Error('Injected lost Focus acknowledgement');
      }
      return open.call(this, name, version);
    };
  });
  await btn(other, 'Retry Focus save').click();
  await expect(
    other.getByText('Injected lost Focus acknowledgement'),
  ).toBeVisible();
  expect((await liveRuntime(setup))?.active).toBeNull();
  await btn(other, 'Retry Focus save').click();
  await expect(btn(other, 'Start Stopwatch')).toBeVisible();
  const first = await decode(await file(other));
  const rows = first.base.sessions.filter(
    (row) => row.id === ownerRuntime?.active?.sessionId,
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ type: 'stopwatch', status: 'completed' });
  expect(rows[0].actualDurationSeconds).toBeGreaterThanOrEqual(69);
  expect(first.extensions.focusCycle?.completedFocusSessions ?? 0).toBe(0);

  await btn(other, 'Start Stopwatch').click();
  await expect(other.getByText('Stopwatch running')).toBeVisible();
  await watchTime(other, setup, 10_000);
  const checkpoint = await liveRuntime(setup);
  await other.clock.fastForward(120_000);
  await expect(
    other.getByText('Review the time we could verify.', { exact: true }),
  ).toBeVisible();
  const uncertain = await liveRuntime(setup);
  expect(uncertain?.segments).toEqual(checkpoint?.segments);
  expect(uncertain?.uncertain).toBe(true);
  await expect(btn(other, 'Save Stopwatch')).toBeDisabled();
});

test('H8-I automatic short break queues the next task and a verified interruption preserves the cycle', async ({
  page,
  context,
}) => {
  await source(page);
  const setup = await fixture(context);
  await page.clock.install();
  await ready(page);
  await nav(page, 'Settings');
  await page.getByLabel('Break transition').selectOption('automatic');
  await page.getByLabel('Pomodoros per long break').fill('4');
  await btn(page, 'Save Settings').click();
  await committed(page);
  await nav(page, 'Tasks');
  await page.getByLabel('Task title').fill('Queued focus cleanup');
  await btn(page, 'Create task').click();
  await committed(page);
  await nav(page, 'Focus');
  await page.getByLabel('Pomodoro minutes').fill('475');
  await btn(page, 'Start Pomodoro').click();
  await btn(page, 'Add 5 minutes').click();
  await expect
    .poll(async () => (await liveRuntime(setup))?.active?.plannedDurationMs)
    .toBe(480 * 60_000);
  await expect(btn(page, 'Add 5 minutes')).toBeHidden();
  await watchTime(page, setup, 8000);
  await btn(page, 'Stop').click();
  await btn(page, 'Save Interrupted').click();
  await expect(btn(page, 'Start Pomodoro')).toBeVisible();
  await page.getByLabel('Pomodoro minutes').fill('5');
  await btn(page, 'Start Pomodoro').click();
  await expect(page.getByText('Pomodoro running')).toBeVisible();
  for (let i = 0; i < 6; i++) await watchTime(page, setup, 51_000);
  await expect(page.getByText('Short break running')).toBeVisible();
  const picker = page.getByLabel('Next Focus task');
  const queuedTitle = 'Queued focus cleanup';
  await picker.selectOption({ label: queuedTitle });
  const queued = await picker.inputValue();
  await btn(page, 'Queue task').click();
  await expect
    .poll(async () => (await liveRuntime(setup))?.queued)
    .toBe(queued);
  await btn(page, 'Skip Break').click();
  await expect(page.getByText('Completed in cycle: 1')).toBeVisible();
  await expect(page.getByLabel('Focus task', { exact: true })).toHaveValue(
    queued!,
  );
  await btn(page, 'Start Stopwatch').click();
  await expect
    .poll(async () => (await liveRuntime(setup))?.active?.taskId)
    .toBe(queued);
  await expect.poll(async () => (await liveRuntime(setup))?.queued).toBeNull();
  const stopwatch = await liveRuntime(setup);
  await nav(page, 'Tasks');
  await page.getByLabel('Search tasks').fill(queuedTitle!);
  await btn(page, queuedTitle!).click();
  page.once('dialog', (dialog) => dialog.accept());
  await btn(page, 'Delete task').click();
  await committed(page);
  expect((await liveRuntime(setup))?.active).toMatchObject({
    sessionId: stopwatch!.active!.sessionId,
    status: 'running',
    taskId: null,
  });
  await nav(page, 'Focus');
  await expect(page.getByText('Stopwatch running')).toBeVisible();
  await expect(page.getByLabel('Active Focus task')).toHaveValue('');
  const after = await decode(await file(page));
  expect(after.extensions.focusCycle).toEqual({
    completedFocusSessions: 1,
    pendingBreak: null,
  });
  const partial = after.base.sessions.find(
    (row) =>
      row.status === 'partial' && row.plannedDurationSeconds === 480 * 60,
  );
  expect(partial!.actualDurationSeconds).toBeGreaterThan(0);
  expect(
    after.extensions.focusEvidence.some(
      (row) =>
        row.sessionId === partial!.id && row.kind === 'verified/checkpoint',
    ),
  ).toBe(true);
});

test('H8-I genuine Chromium crash preserves the last Focus checkpoint without crediting downtime', async ({
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium',
    'Chromium CDP provides the native process crash fixture.',
  );
  const profile = info.outputPath('focus-browser-crash');
  const first = await chromium.launchPersistentContext(profile);
  let checkpoint: Runtime | undefined;
  try {
    const page = await first.newPage();
    await source(page);
    const setup = await fixture(first);
    await page.clock.install();
    await ready(page);
    await nav(page, 'Focus');
    await btn(page, 'Start Stopwatch').click();
    await expect(page.getByText('Stopwatch running')).toBeVisible();
    await watchTime(page, setup, 32_000);
    checkpoint = await liveRuntime(setup);
    const closed = first.waitForEvent('close', { timeout: 15_000 });
    const cdp = await first.newCDPSession(page);
    await cdp.send('Browser.crash').catch(() => undefined);
    await closed;
  } finally {
    await first.close().catch(() => undefined);
  }
  const restarted = await chromium.launchPersistentContext(profile);
  try {
    const page = await restarted.newPage();
    const setup = await fixture(restarted);
    await ready(page);
    await nav(page, 'Focus');
    expect(await liveRuntime(setup)).toEqual(checkpoint);
    await btn(page, 'Review saved Focus').click();
    await expect(page.getByText('Stopwatch paused')).toBeVisible();
    const reviewed = await liveRuntime(setup);
    expect(reviewed?.segments).toEqual(checkpoint?.segments);
    expect(reviewed?.uncertain).toBe(true);
    expect(
      (await decode(await file(page))).base.sessions.some(
        (row) => row.id === checkpoint?.active?.sessionId,
      ),
    ).toBe(false);
  } finally {
    await restarted.close();
  }
});
