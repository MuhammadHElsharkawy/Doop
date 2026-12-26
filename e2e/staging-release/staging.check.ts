import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { buildProgress } from '../../src/app/features/progress/domain/progress-report';
import { day } from '../measurable-backup/fixtures';
import {
  decodeRecoveryPortable,
  encodeRecoveryPortable,
} from '../portable-v3/codec';
import { startStage } from './server';
import type {} from '../legacy-cutover/focus-handoff-entry';

let stage: Awaited<ReturnType<typeof startStage>>;
test.beforeEach(async () => {
  stage = await startStage();
});
test.afterEach(async () => {
  await stage?.close();
});

const url = (path: string) => stage.origin + path;
const phase = (page: Page, expected: string) =>
  expect
    .poll(() => page.evaluate(() => window.doopPrepared.phase))
    .toBe(expected);
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const ownerState = (page: Page) =>
  page.evaluate(() => window.doopFocusHandoff.state());
const requestId = 'staged-release';

async function historical(page: Page, block = false, incompatible = false) {
  await page.addInitScript((block) => {
    const events: string[] = [];
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.dataset['openResult'] = events.join(',');
    });
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) {
      const attempt = open.call(this, name, version);
      if (name !== 'doop-workspace') return attempt;
      const note = (event: string) => {
        events.push(event);
        if (document.documentElement)
          document.documentElement.dataset['openResult'] = events.join(',');
      };
      attempt.addEventListener('error', () =>
        note(attempt.error?.name ?? 'unknown'),
      );
      attempt.addEventListener('success', () => {
        const db = attempt.result;
        note('opened:' + db.version);
        if (!block) return;
        const add = db.addEventListener.bind(db);
        db.addEventListener = ((
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | AddEventListenerOptions,
        ) => {
          if (type !== 'versionchange') add(type, listener, options);
        }) as typeof db.addEventListener;
      });
      return attempt;
    };
  }, block);
  await page.goto(url(stage.paths.historical));
  if (incompatible) {
    await expect(page.locator('html')).toHaveAttribute(
      'data-open-result',
      /VersionError/,
    );
    await expect(button(page, 'Add task')).toBeDisabled();
    return;
  }
  await expect(button(page, 'Add task')).toBeEnabled();
  await expect(page.locator('html')).toHaveAttribute(
    'data-open-result',
    /opened:5/,
  );
}
async function participant(context: BrowserContext, initial = false) {
  const page = await context.newPage();
  await page.goto(url(stage.paths.prepared));
  await page.waitForFunction(() => !!window.doopPrepared);
  if (initial) {
    await button(page, 'Enroll disposable workspace').click();
    await expect(page.getByRole('status')).toContainText(
      'Disposable workspace enrolled',
    );
  }
  await button(page, 'Join prepared clients').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText(
    'Prepared client joined',
  );
  return page;
}
const run = (
  page: Page,
  operation: Parameters<Window['doopPrepared']['application']>[0],
) =>
  page.evaluate(
    (key) =>
      window.doopPrepared.application(
        key,
        undefined,
        key === 'clear' ? 'stage-clear' : undefined,
      ),
    operation,
  );
async function exportCopy(context: BrowserContext, path: string) {
  const page = await context.newPage();
  const sources: string[] = [];
  page.on('request', (entry) => sources.push(entry.url()));
  await page.goto(url(path) + '?lang=en');
  await expect(page.getByRole('status')).toContainText('Read-only mode');
  await button(page, 'Prepare Backup v3').click();
  const link = page.getByRole('link', { name: 'Download Backup v3' });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    link.click(),
  ]);
  expect(sources.every((source) => source.startsWith(url(path)))).toBe(true);
  return readFile(await file.path(), 'utf8');
}
const canonical = async (model: Parameters<typeof encodeRecoveryPortable>[0]) =>
  (await encodeRecoveryPortable(model)).text();
const decode = (text: string) => decodeRecoveryPortable(new Blob([text]));
const date = day('2026-03-16');
const range = { from: day('2026-03-06'), through: date };
function metrics(model: Awaited<ReturnType<typeof decode>>) {
  const ordered = <T extends { id: string }>(values: T[]) =>
    [...values].sort((a, b) => a.id.localeCompare(b.id));
  const { tasks, habits, schedules, completions, sessions } = model.base;
  return buildProgress(
    {
      tasks: ordered(tasks),
      habits: ordered(habits),
      schedules: ordered(schedules),
      completions: ordered(completions),
      sessions: ordered(sessions),
    },
    range,
    date,
  );
}

test('H8-F independent same-origin release drains writes, migrates and reopens after candidate asset outage', async ({
  context,
  page,
  request,
}, info) => {
  await historical(page, true);
  const leader = await participant(context, true);
  const peer = await participant(context);
  await leader.evaluate(() => window.doopPrepared.seedMixed());
  await leader.evaluate(() => window.doopPrepared.seedScale(120));
  await run(peer, 'create-task');
  const beforeMarker = await context.newPage();
  await beforeMarker.goto(url(stage.paths.candidate) + '?request=' + requestId);
  await expect(beforeMarker.getByRole('alert')).toContainText(
    'does not have compatible committed',
  );
  await expect(button(beforeMarker, 'Write staging receipt')).toBeDisabled();
  await beforeMarker.close();

  await peer.evaluate(() => {
    void window.doopPrepared.writeTitle('Drained task edit', true);
  });
  await expect
    .poll(() => peer.evaluate(() => window.doopPrepared.ordinaryStaged))
    .toBe(true);
  await button(leader, 'Request preparation').click();
  await button(peer, 'Confirm this tab is ready').click();
  await expect(peer.getByRole('alert')).toContainText('still in flight');
  await peer.evaluate(() => window.doopPrepared.releaseOrdinary());
  await expect(leader.getByRole('status')).toContainText('Admission closed');
  for (const operation of [
    'create-task',
    'autosave',
    'complete-task',
    'delete-task',
    'draft',
    'complete-habit',
    'correct-habit',
    'edit-habit',
    'archive-habit',
    'edit-history',
    'settings',
    'preferences',
    'clear',
  ] as const)
    await expect(run(peer, operation)).rejects.toThrow(
      'Ordinary admission is closed',
    );
  expect(await run(peer, 'snapshot')).toMatchObject({ version: 2 });
  await expect(
    peer.evaluate(() =>
      window.doopFocusHandoff.command('start', 'late-session'),
    ),
  ).rejects.toThrow('Focus command refused');

  await button(peer, 'Confirm this tab is ready').click();
  await expect(peer.getByRole('status')).toContainText('Prepared.');
  await button(leader, 'Confirm this tab is ready').click();
  await expect(leader.getByRole('status')).toContainText('Prepared.');
  const source = await leader.evaluate(
    (request) => window.doopPrepared.prepare(request),
    requestId,
  );
  const cutover = leader.evaluate(
    (request) => window.doopPrepared.begin(request),
    requestId,
  );
  void cutover.catch(() => undefined);
  await phase(leader, 'blocked');
  await page.close();
  await cutover;
  await phase(leader, 'committed');

  const reopenedOld = await context.newPage();
  await historical(reopenedOld, false, true);
  await reopenedOld.close();
  const app = await context.newPage();
  const appUrl = url(stage.paths.candidate) + '?request=' + requestId;
  await app.goto(appUrl);
  await expect(app.getByRole('status')).toHaveText(
    'Committed version 6 workspace verified.',
  );
  await button(app, 'Write staging receipt').click();
  await expect(app.getByRole('status')).toHaveText(
    'Staging receipt committed.',
  );
  const snapshot = await leader.evaluate(() => window.doopPrepared.canonical());
  expect(snapshot).toBe(await canonical(source.model));
  await app.close();

  stage.candidateAvailable(false);
  expect((await request.get(appUrl)).status()).toBe(503);
  expect((await request.get(url(stage.candidateAsset))).status()).toBe(503);
  expect(
    (await request.get(url(stage.paths.fallback + 'manifest.json'))).headers()[
      'cache-control'
    ],
  ).toContain('immutable');
  const fallback = await exportCopy(context, stage.paths.fallback);
  const rollback = await exportCopy(context, stage.paths.rollback);
  expect(fallback).toBe(snapshot);
  expect(rollback).toBe(fallback);
  expect(metrics(await decode(rollback))).toEqual(metrics(source.model));
  expect(
    source.model.base.tasks.some((task) => task.title === 'Drained task edit'),
  ).toBe(true);

  stage.candidateAvailable(true);
  const restored = await context.newPage();
  await restored.goto(appUrl);
  await expect(restored.getByRole('status')).toHaveText(
    'Committed version 6 workspace verified.',
  );
  expect(await leader.evaluate(() => window.doopPrepared.canonical())).toBe(
    snapshot,
  );
  await info.attach('representative-release', {
    body: JSON.stringify({
      tasks: source.model.base.tasks.length,
      bytes: Buffer.byteLength(snapshot),
      exclusiveMs: await leader.evaluate(() => window.doopPrepared.exclusiveMs),
    }),
    contentType: 'application/json',
  });
});

test('H8-F Focus review preserves uncertainty and explicitly reconciles an exact lost receipt', async ({
  context,
  page,
}) => {
  await historical(page);
  await page.close();
  const owner = await participant(context, true);
  const lead = await participant(context);
  await lead.setViewportSize({ width: 390, height: 844 });
  expect(
    await lead.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await owner.evaluate(async () => {
    await window.doopPrepared.seedFocusSettings(false);
    await window.doopFocusHandoff.command('start', 'stage-focus');
    await window.doopFocusHandoff.command('pause', 'stage-focus');
  });
  await button(lead, 'Request preparation').click();
  await expect(lead.getByRole('status')).toContainText('Admission closed');
  const held = await ownerState(owner);
  await button(lead, 'Review Focus').click();
  await expect(lead.getByRole('status')).toContainText('Focus requires review');
  await expect(button(lead, 'Reconcile verified completion')).toBeHidden();
  await button(lead, 'Attempt migration').click();
  await expect(lead.getByRole('alert')).toContainText('not verified idle');
  expect(await ownerState(owner)).toEqual(held);
  await button(lead, 'Cancel preparation').click();
  await expect(lead.getByRole('status')).toContainText('Preparation cancelled');
  await owner.evaluate(async () => {
    await window.doopFocusHandoff.command('resume', 'stage-focus');
    await window.doopFocusHandoff.latch('stage-focus');
  });
  await button(lead, 'Request preparation').click();
  await expect(lead.getByRole('status')).toContainText('Admission closed');
  await expect(
    owner.evaluate(() =>
      window.doopFocusHandoff.command('checkpoint', 'stage-focus', 'lost'),
    ),
  ).rejects.toThrow('lost completion acknowledgement');
  await button(lead, 'Review Focus').click();
  await expect(lead.getByRole('status')).toContainText(
    'A committed completion was verified',
  );
  await button(lead, 'Reconcile verified completion').focus();
  await lead.keyboard.press('Enter');
  await expect(lead.getByRole('status')).toContainText(
    'acknowledgement reconciled',
  );
  await expect(
    owner.evaluate(() => window.doopFocusHandoff.confirm('stage-focus')),
  ).rejects.toThrow('eligible participant');
  expect((await ownerState(lead)).cycle).toMatchObject([
    { completedFocusSessions: 1, pendingBreak: 'long' },
  ]);
  await button(lead, 'Confirm this tab is ready').click();
  await expect(lead.getByRole('status')).toContainText('Prepared.');
  await button(lead, 'Attempt migration').click();
  await phase(lead, 'committed');
  expect(
    (await decode(await exportCopy(context, stage.paths.fallback))).extensions
      .focusCycle,
  ).toEqual({ completedFocusSessions: 1, pendingBreak: 'long' });
});

test('H8-F staging controls announce a native blocker and cancel without changing v5', async ({
  context,
  page,
}) => {
  await historical(page, true);
  const leader = await participant(context, true);
  await button(leader, 'Request preparation').click();
  await expect(leader.getByRole('status')).toContainText('Admission closed');
  await button(leader, 'Confirm this tab is ready').click();
  await expect(leader.getByRole('status')).toContainText('Prepared.');
  await button(leader, 'Attempt migration').click();
  await expect(leader.getByRole('status')).toContainText(
    'Waiting for other tabs',
  );
  await button(leader, 'Cancel preparation').focus();
  await leader.keyboard.press('Enter');
  await expect(leader.getByRole('status')).toContainText(
    'Cancellation requested',
  );
  await page.close();
  await expect(leader.getByRole('status')).toContainText(
    'Cancelled. Version 5 is still authoritative.',
  );
  await expect(leader.getByRole('alert')).toBeEmpty();
  await run(leader, 'autosave');
  expect(await leader.evaluate(() => window.doopPrepared.taskTitle())).toBe(
    'Saved title',
  );
});

test('H8-F incomplete marker refuses candidate and pinned recovery and leaves retryable v5', async ({
  context,
  page,
}) => {
  await historical(page);
  await page.close();
  const lead = await participant(context, true);
  await lead.evaluate(async () => {
    await window.doopPrepared.request('marker-failure');
    await window.doopPrepared.acknowledge('marker-failure');
    await window.doopPrepared.prepare('marker-failure');
  });
  const before = await lead.evaluate(() => window.doopPrepared.v5Image());
  await expect(
    lead.evaluate(() =>
      window.doopPrepared.begin('marker-failure', 'missing-marker'),
    ),
  ).rejects.toThrow('Committed marker required');
  expect(await lead.evaluate(() => window.doopPrepared.v5Image())).toEqual(
    before,
  );
  const candidate = await context.newPage();
  await candidate.goto(url(stage.paths.candidate) + '?request=marker-failure');
  await expect(candidate.getByRole('alert')).toContainText(
    'compatible committed migration evidence',
  );
  for (const path of [stage.paths.fallback, stage.paths.rollback]) {
    const recovery = await context.newPage();
    await recovery.goto(url(path));
    await expect(recovery.getByRole('alert')).toContainText('unsupported');
    await expect(button(recovery, 'Prepare Backup v3')).toBeDisabled();
  }
  await lead.evaluate(() => window.doopPrepared.decline('marker-failure'));
  await run(lead, 'autosave');
});

test('H8-F repeated 4601-task staging migration remains within the Chromium desktop threshold', async ({
  browser,
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium',
    'Desktop scale threshold is Chromium-qualified',
  );
  for (let round = 0; round < 2; round++) {
    const context = await browser.newContext();
    try {
      const initial = await context.newPage();
      await historical(initial);
      await initial.close();
      const lead = await participant(context, true);
      await lead.evaluate(() => window.doopPrepared.seedScale(4600));
      const source = await lead.evaluate(async () => {
        await window.doopPrepared.request('scale');
        await window.doopPrepared.acknowledge('scale');
        return window.doopPrepared.prepare('scale');
      });
      const started = Date.now();
      await lead.evaluate(() => window.doopPrepared.begin('scale'));
      const admittedMs = Date.now() - started;
      expect(admittedMs).toBeLessThan(60_000);
      const copy = await exportCopy(context, stage.paths.rollback);
      expect(copy).toBe(await canonical(source.model));
      expect((await decode(copy)).base.tasks).toHaveLength(4601);
      await info.attach('stage-scale-' + round, {
        body: JSON.stringify({
          admittedMs,
          nativeMs: await lead.evaluate(() => window.doopPrepared.exclusiveMs),
          backupBytes: Buffer.byteLength(copy),
        }),
        contentType: 'application/json',
      });
    } finally {
      await context.close();
    }
  }
});

test('H8-F candidate-scoped worker and failed integrity do not intercept pinned recovery', async ({
  context,
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'Native worker scope rehearsal uses Chromium',
  );
  await historical(page);
  await page.close();
  const lead = await participant(context, true);
  await lead.evaluate(async () => {
    await window.doopPrepared.request('worker');
    await window.doopPrepared.acknowledge('worker');
    await window.doopPrepared.prepare('worker');
    await window.doopPrepared.begin('worker');
  });
  const app = await context.newPage();
  const target = url(stage.paths.candidate) + '?request=worker';
  await app.goto(target);
  await expect(app.getByRole('status')).toContainText('Committed version 6');
  const workerURL = url(stage.paths.candidate + 'outage-worker.js');
  await app.evaluate(async (workerURL) => {
    await navigator.serviceWorker.register(workerURL);
    await navigator.serviceWorker.ready;
  }, workerURL);
  expect((await app.reload())?.status()).toBe(503);
  expect(await exportCopy(context, stage.paths.fallback)).toBe(
    await lead.evaluate(() => window.doopPrepared.canonical()),
  );
  await lead.evaluate(async () => {
    for (const registration of await navigator.serviceWorker.getRegistrations())
      await registration.unregister();
  });
  await app.close();
  await context.route(url(stage.candidateAsset), (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'document.documentElement.dataset.badBundle = "executed";',
    }),
  );
  const mismatched = await context.newPage();
  await mismatched.goto(target);
  await expect(mismatched.getByRole('status')).toHaveText(
    'Waiting for candidate code. If it fails to load, open pinned recovery.',
  );
  await expect(mismatched.locator('html')).not.toHaveAttribute(
    'data-bad-bundle',
    'executed',
  );
  await expect(button(mismatched, 'Write staging receipt')).toBeDisabled();
  await context.unroute(url(stage.candidateAsset));
  await mismatched.reload();
  await expect(mismatched.getByRole('status')).toContainText(
    'Committed version 6',
  );
});
