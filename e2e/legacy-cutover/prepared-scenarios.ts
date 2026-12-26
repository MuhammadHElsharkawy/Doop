import { readFile } from 'node:fs/promises';
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { buildProgress } from '../../src/app/features/progress/domain/progress-report';
import { day } from '../measurable-backup/fixtures';
import {
  decodeRecoveryPortable,
  encodeRecoveryPortable,
} from '../portable-v3/codec';
import type {} from './focus-handoff-entry';

const pinned =
  '/pinned/6143874f566395b008ec9adec0a7f6402ac83539edab3e121e7f8500a786183e/';
interface Historical {
  origin(): string;
  rollback(): string;
  openLegacy(page: Page, ignoreVersionChange?: boolean): Promise<void>;
  createLegacyTask(page: Page, title: string): Promise<void>;
  observeLegacy(page: Page, ignoreVersionChange?: boolean): Promise<void>;
  expectLegacyReopenRejected(page: Page): Promise<void>;
}
const phase = (page: Page, expected: string) =>
  expect
    .poll(() => page.evaluate(() => window.doopPrepared.phase))
    .toBe(expected);

export function registerPreparedScenarios(legacy: Historical) {
  async function participant(context: BrowserContext, initialize = false) {
    const page = await context.newPage();
    await page.goto(legacy.origin() + '/__prepared');
    await page.waitForFunction(() => !!window.doopPrepared);
    if (initialize)
      await page.evaluate(() => window.doopFocusHandoff.enroll(true));
    const identity = await page.evaluate(() => window.doopPrepared.attach());
    return { page, identity };
  }
  const request = (page: Page, id: string) =>
    page.evaluate((id) => window.doopPrepared.request(id), id);
  const ack = (page: Page, id: string) =>
    page.evaluate((id) => window.doopPrepared.acknowledge(id), id);
  const plan = (page: Page, id: string) =>
    page.evaluate((id) => window.doopPrepared.prepare(id), id);
  const begin = (
    page: Page,
    id: string,
    fault?: Parameters<Window['doopPrepared']['begin']>[1],
  ) =>
    page.evaluate(
      ({ id, fault }) => {
        void window.doopPrepared.begin(id, fault).catch((error) => {
          document.documentElement.dataset['failure'] = String(error);
        });
      },
      { id, fault },
    );
  async function fallback(context: BrowserContext, artifact = pinned) {
    const recovery = await context.newPage();
    const urls: string[] = [];
    recovery.on('request', (value) => urls.push(value.url()));
    await recovery.goto(legacy.origin() + artifact);
    await expect(recovery.getByRole('status')).toContainText(
      'Compatible workspace verified',
    );
    await recovery.getByRole('button', { name: 'Prepare Backup v3' }).click();
    const action = recovery.getByRole('link', { name: 'Download Backup v3' });
    await expect(action).toBeVisible();
    const [file] = await Promise.all([
      recovery.waitForEvent('download'),
      action.click(),
    ]);
    expect(
      urls.every((url) => url.startsWith(legacy.origin() + artifact)),
    ).toBe(true);
    return readFile(await file.path());
  }
  const state = (page: Page) =>
    page.evaluate(() => window.doopFocusHandoff.state());

  test('H8-E persistence fence covers repositories, drafts, reset and raw writes', async ({
    context,
    page,
  }) => {
    await legacy.openLegacy(page);
    await page.close();
    const { page: coordinator } = await participant(context, true);
    const { page: peer } = await participant(context);
    await coordinator.evaluate(() => window.doopPrepared.seedMixed());
    const run = (
      target: Page,
      kind: Parameters<Window['doopPrepared']['application']>[0],
      generation?: number,
      value?: string,
      baseline?: string,
    ) =>
      target.evaluate(
        ({ kind, generation, value, baseline }) =>
          window.doopPrepared.application(kind, generation, value, baseline),
        { kind, generation, value, baseline },
      );
    const initial = (await state(coordinator)).workspace.generation;
    const originalTitle = await peer.evaluate(() =>
      window.doopPrepared.taskTitle(),
    );
    await run(peer, 'autosave', initial, 'Newer title', originalTitle);
    expect(
      await run(coordinator, 'autosave', initial, 'Stale title', originalTitle),
    ).toBeUndefined();
    await run(peer, 'draft', initial, 'Recoverable typing');
    await run(peer, 'delete-task', initial);
    await request(coordinator, 'all-writers');
    const before = await state(coordinator);
    for (const kind of [
      'autosave',
      'draft',
      'discard-draft',
      'complete-habit',
      'edit-habit',
      'settings',
      'preferences',
      'startup-preferences',
      'undo-task',
      'clear',
      'replace',
    ] as const)
      await expect(run(peer, kind, initial, 'clear-race')).rejects.toThrow(
        'Ordinary admission is closed',
      );
    await expect(run(peer, 'raw')).rejects.toThrow(
      'generation-fenced write API',
    );
    expect(await state(coordinator)).toEqual(before);
    await coordinator.evaluate(() =>
      window.doopPrepared.decline('all-writers'),
    );
    const restored = await run(peer, 'undo-task', initial);
    expect(restored).toMatchObject({ title: 'Newer title', deletedAt: null });
    await request(coordinator, 'draft-review');
    await ack(peer, 'draft-review');
    await ack(coordinator, 'draft-review');
    await expect(plan(coordinator, 'draft-review')).rejects.toThrow(
      'Review device-local task drafts',
    );
    await coordinator.evaluate(() =>
      window.doopPrepared.decline('draft-review'),
    );
    await run(peer, 'discard-draft', initial);
    await run(peer, 'seed-habit', initial);
    await run(peer, 'complete-habit', initial);
    await run(peer, 'edit-habit', initial);
    await run(peer, 'settings', initial);
    await run(peer, 'preferences', initial);
    await run(peer, 'clear', initial, 'reset-after-cancel');
    await expect(run(coordinator, 'preferences', initial)).rejects.toThrow(
      'Workspace changed',
    );
    expect((await state(coordinator)).workspace.generation).toBe(initial + 1);
    await run(coordinator, 'preferences', initial + 1);
    await request(coordinator, 'after-clear');
    await ack(peer, 'after-clear');
    await ack(coordinator, 'after-clear');
    await plan(coordinator, 'after-clear');
    await begin(coordinator, 'after-clear');
    await phase(coordinator, 'committed');
    const resetReceipt = await coordinator.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const opening = indexedDB.open('doop-workspace', 6);
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error);
      });
      try {
        return await new Promise<unknown>((resolve, reject) => {
          const read = db
            .transaction('deviceLocal')
            .objectStore('deviceLocal')
            .get('receipt:receipt:clear:reset-after-cancel');
          read.onsuccess = () => resolve(read.result);
          read.onerror = () => reject(read.error);
        });
      } finally {
        db.close();
      }
    });
    expect(resetReceipt).toMatchObject({
      intent: expect.stringContaining('clear-workspace'),
    });
  });

  test('H8-E compatible rollback opens committed authority during an independent outage', async ({
    context,
    page,
    request: http,
  }) => {
    await legacy.openLegacy(page);
    await page.close();
    const route = legacy.rollback();
    expect(route).toMatch(/^[/]rollback[/][0-9a-f]{64}[/]$/);
    const { page: coordinator } = await participant(context, true);
    const recovery = await context.newPage();
    await recovery.goto(legacy.origin() + route);
    await expect(recovery.getByRole('alert')).toContainText('unsupported');
    await expect(
      recovery.getByRole('button', { name: 'Prepare Backup v3' }),
    ).toBeDisabled();
    await coordinator.evaluate(() => window.doopPrepared.seedMixed());
    await request(coordinator, 'rollback');
    await ack(coordinator, 'rollback');
    const before = await plan(coordinator, 'rollback');
    await begin(coordinator, 'rollback');
    await phase(coordinator, 'committed');
    expect(
      (await http.get(legacy.origin() + '/candidate-unavailable')).status(),
    ).toBe(503);
    const reference = await fallback(context);
    const rollback = await fallback(context, route);
    expect(reference.equals(rollback)).toBe(true);
    expect(rollback.toString()).toBe(
      await (await encodeRecoveryPortable(before.model)).text(),
    );
    await recovery.getByRole('button', { name: 'Check again' }).click();
    await expect(recovery.getByRole('status')).toContainText('Read-only mode');
    await expect(recovery.locator('footer')).toContainText(
      'Doop Compatibility Rollback',
    );
    await expect(
      recovery.getByRole('button', { name: 'Prepare Backup v3' }),
    ).toBeEnabled();
    await expect(
      recovery.getByRole('button', { name: 'Check again' }),
    ).toBeEnabled();
    await expect(
      recovery.getByRole('button', {
        name: /Save|Delete|Restore|Replace|Merge/,
      }),
    ).toHaveCount(0);
    const reopened = await fallback(context, route);
    expect(reopened.equals(reference)).toBe(true);
  });

  test('H8-E a returning Focus owner can review uncertainty and cannot replay a transferred result', async ({
    context,
    page,
  }) => {
    await legacy.openLegacy(page);
    await page.close();
    const { page: owner, identity } = await participant(context, true);
    const { page: coordinator } = await participant(context);
    await owner.evaluate(() => window.doopPrepared.seedFocusSettings(false));
    await owner.evaluate(() =>
      window.doopFocusHandoff.command('start', 'review-focus'),
    );
    await request(coordinator, 'uncertain');
    const before = await state(coordinator);
    expect(
      await coordinator.evaluate(() =>
        window.doopPrepared.reviewOwner('uncertain'),
      ),
    ).toMatchObject({
      owner: identity,
      disposition: 'review-required',
    });
    await expect(coordinator.getByRole('status')).toContainText(
      'Focus requires review',
    );
    await expect(plan(coordinator, 'uncertain')).rejects.toThrow(
      'not verified idle',
    );
    expect(await state(coordinator)).toEqual(before);
    await coordinator.evaluate(() => window.doopPrepared.decline('uncertain'));
    await owner.evaluate(() => window.doopFocusHandoff.latch('review-focus'));
    await request(coordinator, 'verified-receipt');
    await expect(
      owner.evaluate(() =>
        window.doopFocusHandoff.command('checkpoint', 'review-focus', 'lost'),
      ),
    ).rejects.toThrow('lost completion acknowledgement');
    const evidence = await coordinator.evaluate(() =>
      window.doopPrepared.reviewOwner('verified-receipt'),
    );
    expect(evidence).toMatchObject({
      disposition: 'committed-receipt',
      session: 'review-focus',
      owner: identity,
    });
    await coordinator.evaluate(
      (identity) =>
        window.doopFocusHandoff.recoverCommitted(
          'review-focus',
          'verified-receipt',
          identity,
        ),
      identity,
    );
    await expect(
      owner.evaluate(() =>
        window.doopFocusHandoff.command('checkpoint', 'review-focus'),
      ),
    ).rejects.toThrow('eligible participant');
    await expect(
      owner.evaluate(() => window.doopFocusHandoff.confirm('review-focus')),
    ).rejects.toThrow('eligible participant');
    expect((await state(coordinator)).history).toHaveLength(1);
    expect((await state(coordinator)).cycle).toMatchObject([
      { completedFocusSessions: 1, pendingBreak: 'long' },
    ]);
  });

  test('H8-D prepared writes drain, durable acknowledgements close handles, and pinned recovery survives candidate outage', async ({
    context,
    page,
    request: http,
  }) => {
    test.setTimeout(95_000);
    await legacy.openLegacy(page, true);
    const { page: coordinator } = await participant(context, true);
    const { page: peer } = await participant(context);
    await coordinator.evaluate(() => window.doopPrepared.seedMixed());
    await peer.evaluate(() => {
      void window.doopPrepared.writeTitle('Committed in-flight title', true);
    });
    await expect
      .poll(() => peer.evaluate(() => window.doopPrepared.ordinaryStaged))
      .toBe(true);
    await coordinator.evaluate(() => {
      void window.doopPrepared.request('coordinated').then(() => {
        document.documentElement.dataset['admissionClosed'] = 'true';
      });
    });
    await expect(ack(peer, 'coordinated')).rejects.toThrow('still in flight');
    await expect(coordinator.locator('html')).not.toHaveAttribute(
      'data-admission-closed',
      'true',
    );
    await peer.evaluate(() => window.doopPrepared.releaseOrdinary());
    await expect(coordinator.locator('html')).toHaveAttribute(
      'data-admission-closed',
      'true',
    );
    await expect(ack(peer, 'a stale request')).rejects.toThrow('Stale');
    await expect(
      peer.evaluate(() =>
        window.doopPrepared.writeTitle('incompatible new write'),
      ),
    ).rejects.toThrow('Ordinary admission is closed');
    // The old client still has write authority before the native upgrade commits.
    await legacy.createLegacyTask(
      page,
      'Historical write before native exclusion',
    );
    await ack(coordinator, 'coordinated');
    await expect(plan(coordinator, 'coordinated')).rejects.toThrow(
      'not verified idle',
    );
    await ack(peer, 'coordinated');
    const before = await plan(coordinator, 'coordinated');
    expect(before.model.base.tasks.map((task) => task.title)).toEqual(
      expect.arrayContaining([
        'Committed in-flight title',
        'Historical write before native exclusion',
      ]),
    );
    await expect(
      coordinator.evaluate(() => window.doopPrepared.writerProbe()),
    ).rejects.toThrow('Writer not admitted');
    await begin(coordinator, 'coordinated');
    await phase(coordinator, 'blocked');
    await expect(
      coordinator.evaluate(() => window.doopPrepared.writerProbe()),
    ).rejects.toThrow('Writer not admitted');
    await page.close();
    await phase(coordinator, 'committed');
    await coordinator.evaluate(() => window.doopPrepared.writerProbe());
    expect(
      (await http.get(legacy.origin() + '/candidate-unavailable')).status(),
    ).toBe(503);
    const output = await fallback(context);
    expect(output.toString()).toBe(
      await (await encodeRecoveryPortable(before.model)).text(),
    );
    const after = await decodeRecoveryPortable(
      new Blob([new Uint8Array(output)]),
    );
    const today = day('2026-03-16');
    const range = { from: day('2026-03-06'), through: today };
    // Canonical ID order removes presentation-only tie ordering.
    const ordered = (base: typeof after.base) => {
      const byId = <T extends { id: string }>(items: T[]) =>
        [...items].sort((a, b) => a.id.localeCompare(b.id));
      return {
        tasks: byId(base.tasks),
        habits: byId(base.habits),
        schedules: byId(base.schedules),
        completions: byId(base.completions),
        sessions: byId(base.sessions),
      };
    };
    expect(buildProgress(ordered(after.base), range, today)).toEqual(
      buildProgress(ordered(before.model.base), range, today),
    );
    expect(after.extensions.taskCompletionEvents).toEqual([]);
    expect(after.extensions.habitRules).toEqual([]);
    expect(after.extensions.durationGoals).toEqual([]);
    const old = await context.newPage();
    await legacy.observeLegacy(old);
    await legacy.expectLegacyReopenRejected(old);
  });

  test('H8-D late historical write aborts the sealed upgrade and a new request migrates the retained data', async ({
    page,
    context,
  }) => {
    await legacy.openLegacy(page, true);
    const { page: leader } = await participant(context, true);
    await request(leader, 'sealed');
    await ack(leader, 'sealed');
    await plan(leader, 'sealed');
    await begin(leader, 'sealed');
    await phase(leader, 'blocked');
    await legacy.createLegacyTask(page, 'Late legacy record retained');
    await page.close();
    await phase(leader, 'failed');
    expect(await leader.locator('html').getAttribute('data-failure')).toMatch(
      /not verified idle|Late historical write/,
    );
    const readOnly = await context.newPage();
    await readOnly.goto(legacy.origin() + pinned);
    await expect(readOnly.getByRole('alert')).toContainText(
      'version is unsupported',
    );
    const historical = await context.newPage();
    await legacy.openLegacy(historical);
    await expect(
      historical.getByText('Late legacy record retained', { exact: true }),
    ).toBeVisible();
    await historical.close();
    await leader.evaluate(() => window.doopPrepared.decline('sealed'));
    await request(leader, 'fresh');
    await ack(leader, 'fresh');
    const reviewed = await plan(leader, 'fresh');
    expect(reviewed.model.base.tasks.map((task) => task.title)).toContain(
      'Late legacy record retained',
    );
    await begin(leader, 'fresh');
    await phase(leader, 'committed');
  });

  test('H8-D cancellation while historically blocked leaves v5 writable and the old request unusable', async ({
    page,
    context,
  }) => {
    await legacy.openLegacy(page, true);
    const { page: leader } = await participant(context, true);
    await request(leader, 'blocked-cancel');
    await ack(leader, 'blocked-cancel');
    await plan(leader, 'blocked-cancel');
    await begin(leader, 'blocked-cancel');
    await phase(leader, 'blocked');
    await leader.evaluate(() =>
      window.doopPrepared.cancelPending('blocked-cancel'),
    );
    await phase(leader, 'cancelling');
    await page.close();
    await expect(leader.getByRole('status')).toContainText(
      'Version 5 is still authoritative',
    );
    expect((await state(leader)).state.request).toBeNull();
    await leader.evaluate(() =>
      window.doopPrepared.writeTitle('Cancelled and writable'),
    );
    await expect(plan(leader, 'blocked-cancel')).rejects.toThrow(
      'not verified idle',
    );
  });

  test('H8-D quota, invalid data, missing marker, version mismatch and stale generation abort atomically', async ({
    page,
    context,
  }) => {
    test.setTimeout(100_000);
    await legacy.openLegacy(page);
    await page.close();
    const { page: leader } = await participant(context, true);
    for (const fault of [
      'quota',
      'invalid',
      'missing-marker',
      'version',
      'stale',
    ] as const) {
      await request(leader, fault);
      await ack(leader, fault);
      await plan(leader, fault);
      if (fault === 'stale')
        await leader.evaluate(() =>
          window.doopFocusHandoff.advanceGenerationForTest(),
        );
      const before = await leader.evaluate(() => window.doopPrepared.v5Image());
      await begin(leader, fault, fault === 'stale' ? 'none' : fault);
      await phase(leader, 'failed');
      expect(
        await leader.evaluate(() => window.doopPrepared.v5Image()),
      ).toEqual(before);
      await expect(
        leader.evaluate(() => window.doopPrepared.writerProbe()),
      ).rejects.toThrow('Writer not admitted');
      await leader.evaluate((id) => window.doopPrepared.decline(id), fault);
    }
    await request(leader, 'retry');
    await ack(leader, 'retry');
    await plan(leader, 'retry');
    await begin(leader, 'retry', 'verification');
    await phase(leader, 'failed');
    await expect(
      leader.evaluate(() => window.doopPrepared.writerProbe()),
    ).rejects.toThrow('Writer not admitted');
    await expect(
      leader.evaluate(() => window.doopPrepared.verify('wrong')),
    ).rejects.toThrow('receipt');
    await leader.evaluate(() => window.doopPrepared.verify('retry'));
    await phase(leader, 'committed');
  });

  test('H8-D declined and abandoned preparations allow safe v5 retry without accepting stale acknowledgements', async ({
    page,
    context,
  }) => {
    await legacy.openLegacy(page);
    await page.close();
    const { page: leader } = await participant(context, true);
    const { page: peer } = await participant(context);
    await request(leader, 'declined');
    await expect(
      peer.evaluate(() => window.doopPrepared.decline('different-request')),
    ).rejects.toThrow('cancellation');
    await peer.evaluate(() => window.doopPrepared.decline('declined'));
    await peer.evaluate(() =>
      window.doopPrepared.writeTitle('Normal after decline'),
    );
    await leader.evaluate(() => window.doopPrepared.request('expired', 800));
    await leader.close();
    const resolver = await context.newPage();
    await resolver.goto(legacy.origin() + '/__prepared');
    await resolver.waitForFunction(() => !!window.doopPrepared);
    await expect
      .poll(async () =>
        resolver.evaluate(async () => {
          try {
            await window.doopPrepared.decline('expired');
            return 'recovered';
          } catch {
            return 'waiting';
          }
        }),
      )
      .toBe('recovered');
    await expect(
      peer.evaluate(() =>
        window.doopPrepared.writeTitle('Retired lease writer'),
      ),
    ).rejects.toThrow('eligible participant');
    await peer.evaluate(() => window.doopPrepared.attach());
    await request(peer, 'retry');
    await expect(ack(peer, 'expired')).rejects.toThrow('Stale');
    await ack(peer, 'retry');
    await plan(peer, 'retry');
    await peer.evaluate(() => window.doopPrepared.decline('retry'));
    await peer.evaluate(() =>
      window.doopPrepared.writeTitle('Writable after retry cancellation'),
    );
  });

  test('H8-D committed Focus receipt reconciles without replay and preserves the pending long break', async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    await legacy.openLegacy(page);
    await page.close();
    const { page: owner, identity } = await participant(context, true);
    const { page: coordinator } = await participant(context);
    await owner.evaluate(() => window.doopPrepared.seedFocusSettings(false));
    await owner.evaluate(() =>
      window.doopFocusHandoff.command('start', 'focus-receipt'),
    );
    await owner.evaluate(() => window.doopFocusHandoff.latch('focus-receipt'));
    await request(coordinator, 'finish');
    await expect(ack(owner, 'finish')).rejects.toThrow(
      'cannot acknowledge idle',
    );
    const original = await state(owner);
    await expect(
      owner.evaluate(() =>
        window.doopFocusHandoff.command('checkpoint', 'focus-receipt', 'abort'),
      ),
    ).rejects.toThrow('Injected completion failure');
    expect(await state(owner)).toEqual(original);
    await expect(
      owner.evaluate(() =>
        window.doopFocusHandoff.command('checkpoint', 'focus-receipt', 'lost'),
      ),
    ).rejects.toThrow('lost completion acknowledgement');
    await owner.close();
    const proof = await coordinator.evaluate(
      (id) =>
        window.doopFocusHandoff.recoverCommitted('focus-receipt', 'finish', id),
      identity,
    );
    expect(proof.history.actualDurationSeconds).toBe(1500);
    expect(proof.cycle).toMatchObject({
      completedFocusSessions: 1,
      pendingBreak: 'long',
    });
    await expect(
      coordinator.evaluate(
        (id) =>
          window.doopFocusHandoff.recoverCommitted(
            'focus-receipt',
            'finish',
            id,
          ),
        identity,
      ),
    ).rejects.toThrow('not recoverable');
    await ack(coordinator, 'finish');
    const before = await plan(coordinator, 'finish');
    await begin(coordinator, 'finish');
    await phase(coordinator, 'committed');
    const file = await fallback(context);
    expect(file.toString()).toBe(
      await (await encodeRecoveryPortable(before.model)).text(),
    );
    const after = await decodeRecoveryPortable(
      new Blob([new Uint8Array(file)]),
    );
    expect(after.base.sessions).toEqual([proof.history]);
    expect(after.extensions.focusCycle).toEqual({
      completedFocusSessions: 1,
      pendingBreak: 'long',
    });
  });

  for (const activity of [
    'running',
    'paused',
    'manual-short',
    'manual-long',
    'automatic',
    'stopwatch',
    'deleted-task',
  ] as const) {
    test(
      'H8-D Focus preparation preserves ' + activity,
      async ({ page, context }) => {
        await legacy.openLegacy(page);
        await page.close();
        const { page: owner } = await participant(context, true);
        const { page: peer } = await participant(context);
        await owner.evaluate(async (activity) => {
          const h = window.doopFocusHandoff;
          await window.doopPrepared.seedFocusSettings(
            activity === 'automatic',
            activity !== 'manual-short',
          );
          await h.command(
            activity === 'stopwatch' ? 'start-stopwatch' : 'start',
            'focus-active',
          );
          if (activity === 'paused') await h.command('pause', 'focus-active');
          if (activity === 'deleted-task')
            await window.doopPrepared.deleteLinkedTask();
          if (activity.startsWith('manual') || activity === 'automatic') {
            await h.latch('focus-active');
            await h.command('checkpoint', 'focus-active');
            await h.confirm('focus-active');
            if (activity.startsWith('manual'))
              await h.command('start-break', 'active-break');
          }
        }, activity);
        const before = await state(owner);
        expect(before.active).toHaveLength(1);
        if (activity === 'deleted-task')
          expect(before.active[0]).toMatchObject({
            taskId: null,
            taskTitleSnapshot: null,
          });
        await request(peer, 'active');
        await ack(peer, 'active');
        await expect(ack(owner, 'active')).rejects.toThrow(
          'cannot acknowledge idle',
        );
        await expect(plan(peer, 'active')).rejects.toThrow('not verified idle');
        await peer.evaluate(() => window.doopPrepared.decline('active'));
        const after = await state(owner);
        expect(after.active).toEqual(before.active);
        expect(after.cycle).toEqual(before.cycle);
        expect(after.history).toEqual(before.history);
      },
    );
  }

  test('H8-D queued task and uncertain abandoned Focus do not create idle proof', async ({
    page,
    context,
  }) => {
    await legacy.openLegacy(page);
    await page.close();
    const { page: owner } = await participant(context, true);
    const { page: coordinator } = await participant(context);
    await owner.evaluate(() =>
      window.doopPrepared.queueForTest('handoff-task'),
    );
    await request(coordinator, 'queued');
    await expect(ack(owner, 'queued')).rejects.toThrow('Queued next task');
    await coordinator.evaluate(() => window.doopPrepared.decline('queued'));
    expect(await owner.evaluate(() => window.doopPrepared.queuedNextTask)).toBe(
      'handoff-task',
    );
    await owner.evaluate(async () => {
      window.doopPrepared.queueForTest('');
      await window.doopFocusHandoff.command('start', 'uncertain-active');
      await window.doopFocusHandoff.corruptTimingForTest();
    });
    const before = await state(owner);
    await owner.close();
    await request(coordinator, 'abandoned');
    await ack(coordinator, 'abandoned');
    await expect(plan(coordinator, 'abandoned')).rejects.toThrow(
      'not verified idle',
    );
    await coordinator.evaluate(() => window.doopPrepared.decline('abandoned'));
    const after = await state(coordinator);
    expect(after.active).toEqual(before.active);
    expect(after.history).toEqual([]);
  });

  test('H8-D large candidate transposition verifies complete records and measures the exclusive window', async ({
    page,
    context,
    browserName,
  }, info) => {
    test.skip(
      browserName !== 'chromium',
      'Large cutover qualification is scoped to Chromium desktop',
    );
    test.setTimeout(180_000);
    await legacy.openLegacy(page);
    await page.close();
    const { page: leader } = await participant(context, true);
    await leader.evaluate(() => window.doopPrepared.seedScale(4600));
    await request(leader, 'large');
    await ack(leader, 'large');
    const reviewed = await plan(leader, 'large');
    const started = Date.now();
    await begin(leader, 'large');
    await phase(leader, 'committed');
    const elapsedMs = Date.now() - started;
    const exclusiveMs = await leader.evaluate(
      () => window.doopPrepared.exclusiveMs,
    );
    const output = await fallback(context);
    const decoded = await decodeRecoveryPortable(
      new Blob([new Uint8Array(output)]),
    );
    expect(decoded.base.tasks).toHaveLength(4601);
    expect(output.toString()).toBe(
      await (await encodeRecoveryPortable(reviewed.model)).text(),
    );
    expect(elapsedMs).toBeLessThan(60_000);
    await info.attach('cutover-scale', {
      contentType: 'application/json',
      body: JSON.stringify({
        tasks: decoded.base.tasks.length,
        bytes: output.length,
        exclusiveMs,
        elapsedMs,
      }),
    });
  });

  for (const action of ['running', 'paused'] as const) {
    test(
      'H8-D historical ' +
        action +
        ' Focus prevents the blocked upgrade from committing',
      async ({ page, context }) => {
        await legacy.observeLegacy(page, true);
        await page.goto(legacy.origin() + '/focus');
        const startFocus = page.getByRole('button', {
          name: 'Start',
          exact: true,
        });
        await expect(startFocus).toBeEnabled();
        const { page: leader } = await participant(context, true);
        await request(leader, 'late-focus');
        await ack(leader, 'late-focus');
        await plan(leader, 'late-focus');
        await begin(leader, 'late-focus');
        await phase(leader, 'blocked');
        await startFocus.click();
        const pause = page.getByRole('button', { name: 'Pause', exact: true });
        await expect(pause).toBeVisible();
        if (action === 'paused') {
          await pause.click();
          await expect(
            page.getByRole('button', { name: 'Resume', exact: true }),
          ).toBeVisible();
        }
        await page.close();
        await phase(leader, 'failed');
        const after = await state(leader);
        expect(after.active).toEqual([
          expect.objectContaining({ type: 'timer', status: action }),
        ]);
        expect(after.history).toEqual([]);
        await leader.evaluate(() => window.doopPrepared.decline('late-focus'));
        expect((await state(leader)).active).toEqual(after.active);
      },
    );
  }

  test('H8-D a suspended prepared tab cannot acknowledge until it resumes', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Tab suspension uses Chromium CDP');
    await legacy.openLegacy(page);
    await page.close();
    const { page: leader } = await participant(context, true);
    const { page: peer } = await participant(context);
    const cdp = await context.newCDPSession(peer);
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
    await request(leader, 'frozen');
    await ack(leader, 'frozen');
    await expect(plan(leader, 'frozen')).rejects.toThrow('not verified idle');
    await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    await ack(peer, 'frozen');
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
    await plan(leader, 'frozen');
    await begin(leader, 'frozen');
    await phase(leader, 'committed');
    await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    await expect(
      peer.evaluate(() =>
        window.doopPrepared.writeTitle('Stale resumed writer'),
      ),
    ).rejects.toThrow();
  });

  test('H8-D historical process loss during blocked admission leaves the last v5 task intact', async ({
    browserName,
  }, info) => {
    test.skip(
      browserName !== 'chromium',
      'Uses Chromium CDP process termination',
    );
    const profile = info.outputPath('historical-blocked');
    let browser = await chromium.launchPersistentContext(profile);
    try {
      const old = await browser.newPage();
      await legacy.openLegacy(old, true);
      await legacy.createLegacyTask(old, 'Historical task before process loss');
      const { page: leader } = await participant(browser, true);
      await leader.evaluate(() =>
        window.doopPrepared.request('lost-coordinator', 6000),
      );
      await ack(leader, 'lost-coordinator');
      await plan(leader, 'lost-coordinator');
      await begin(leader, 'lost-coordinator');
      await phase(leader, 'blocked');
      const closed = browser.waitForEvent('close', { timeout: 15_000 });
      const cdp = await browser.newCDPSession(old);
      await cdp.send('Browser.crash').catch(() => undefined);
      await closed;
      browser = await chromium.launchPersistentContext(profile);
      const restarted = await browser.newPage();
      await legacy.openLegacy(restarted);
      await expect(
        restarted.getByText('Historical task before process loss', {
          exact: true,
        }),
      ).toBeVisible();
      const resolver = await browser.newPage();
      await resolver.goto(legacy.origin() + '/__prepared');
      await resolver.waitForFunction(() => !!window.doopPrepared);
      await expect
        .poll(
          () =>
            resolver.evaluate(async () => {
              try {
                await window.doopPrepared.decline('lost-coordinator');
                return 'released';
              } catch {
                return 'waiting';
              }
            }),
          { timeout: 12_000 },
        )
        .toBe('released');
      await resolver.evaluate(() => window.doopPrepared.attach());
      await resolver.evaluate(() =>
        window.doopPrepared.writeTitle('Recovered ordinary writer'),
      );
    } finally {
      await browser.close().catch(() => undefined);
    }
  });

  test('H8-D native process termination rolls back candidate stores and permits lease recovery', async ({
    browserName,
  }, info) => {
    test.skip(
      browserName !== 'chromium',
      'Uses Chromium CDP process termination',
    );
    test.setTimeout(100_000);
    const browser = await chromium.launchPersistentContext(
      info.outputPath('prepared-crash'),
    );
    try {
      const old = await browser.newPage();
      await legacy.openLegacy(old);
      await old.close();
      const { page: leader } = await participant(browser, true);
      await leader.evaluate(() => window.doopPrepared.request('crash', 8000));
      await ack(leader, 'crash');
      await plan(leader, 'crash');
      await begin(leader, 'crash', 'hold');
      await phase(leader, 'staged');
      const closed = browser.waitForEvent('close', { timeout: 15_000 });
      const cdp = await browser.newCDPSession(leader);
      await cdp.send('Browser.crash').catch(() => undefined);
      await closed;
    } finally {
      await browser.close().catch(() => undefined);
    }
    const restarted = await chromium.launchPersistentContext(
      info.outputPath('prepared-crash'),
    );
    try {
      const old = await restarted.newPage();
      await legacy.openLegacy(old);
      expect(await old.evaluate(() => window.doopLegacyEvents)).toContain(
        'opened:5',
      );
      const recovery = await restarted.newPage();
      await recovery.goto(legacy.origin() + pinned);
      await expect(recovery.getByRole('alert')).toContainText(
        'version is unsupported',
      );
      const newDocument = await restarted.newPage();
      await newDocument.goto(legacy.origin() + '/__prepared');
      await newDocument.waitForFunction(() => !!window.doopPrepared);
      await expect
        .poll(
          () =>
            newDocument.evaluate(async () => {
              try {
                await window.doopPrepared.decline('crash');
                return 'expired lease recovered';
              } catch {
                return 'lease still owned';
              }
            }),
          { timeout: 15_000 },
        )
        .toBe('expired lease recovered');
      await newDocument.evaluate(async () => {
        await window.doopPrepared.attach();
        await window.doopPrepared.writeTitle('After browser restart');
      });
      await expect(
        recovery.getByRole('button', { name: 'Prepare Backup v3' }),
      ).toBeDisabled();
    } finally {
      await restarted.close();
    }
  });
}
