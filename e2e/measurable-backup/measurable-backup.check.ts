import { build } from 'esbuild';
import { expect, test, type Page } from '@playwright/test';
import type { MeasurablePreview } from './store';
import type { encodeV3, outcome } from './contract';
import type { fixture, day } from './fixtures';
import type { WorkspaceDatabase } from '../../src/app/core/database/workspace-database';
import type { WorkspaceRepository } from '../../src/app/core/persistence/workspace.repository';
import type { decodeBackupFile } from '../../src/app/core/persistence/backup';
import type { buildProgress } from '../../src/app/features/progress/domain/progress-report';

declare global {
  interface Window {
    measurableEvidence: {
      MeasurablePreview: typeof MeasurablePreview;
      encodeV3: typeof encodeV3;
      outcome: typeof outcome;
      fixture: typeof fixture;
      day: typeof day;
      WorkspaceDatabase: typeof WorkspaceDatabase;
      WorkspaceRepository: typeof WorkspaceRepository;
      decodeBackupFile: typeof decodeBackupFile;
      buildProgress: typeof buildProgress;
    };
  }
}

const origin = 'http://127.0.0.1:4380';
let script: string;

test.beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: `
        import { MeasurablePreview } from './e2e/measurable-backup/store';
        import { encodeV3, outcome } from './e2e/measurable-backup/contract';
        import { fixture, day } from './e2e/measurable-backup/fixtures';
        import { WorkspaceDatabase } from './src/app/core/database/workspace-database';
        import { WorkspaceRepository } from './src/app/core/persistence/workspace.repository';
        import { decodeBackupFile } from './src/app/core/persistence/backup';
        import { buildProgress } from './src/app/features/progress/domain/progress-report';
        window.measurableEvidence = {
          MeasurablePreview, encodeV3, outcome, fixture, day,
          WorkspaceDatabase, WorkspaceRepository, decodeBackupFile, buildProgress
        };
      `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
  });
  script = result.outputFiles[0].text;
});

async function load(page: Page, url = origin) {
  await page.route(url + '/fixture', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Disposable measurable backup fixture</title>',
    }),
  );
  await page.goto(url + '/fixture');
  await page.addScriptTag({ content: script });
}

test('published v2 export restores all authority and Progress results in a separate native workspace', async ({
  page,
}) => {
  await load(page);
  const evidence = await page.evaluate(async () => {
    if (location.origin !== 'http://127.0.0.1:4380')
      throw new Error('Disposable origin required');
    const {
      fixture,
      WorkspaceDatabase,
      WorkspaceRepository,
      decodeBackupFile,
      buildProgress,
      day,
    } = window.measurableEvidence;
    const source = new WorkspaceDatabase(
      'doop-h7b-source-' + crypto.randomUUID(),
    );
    const target = new WorkspaceDatabase(
      'doop-h7b-target-' + crypto.randomUUID(),
    );
    const writer = new WorkspaceRepository(source);
    const reader = new WorkspaceRepository(target);
    const at = fixture.base.exportedAt;
    const today = day('2026-03-09');
    const range = { from: day('2026-03-06'), through: today };
    async function summarize(repository: WorkspaceRepository) {
      const { focusSeconds, stopwatches, timers, tasksCompleted, habitRate } =
        buildProgress(await repository.readProgress(), range, today);
      return { focusSeconds, stopwatches, timers, tasksCompleted, habitRate };
    }
    try {
      await writer.replaceWorkspace(fixture.base);
      await writer.cycle.save({
        id: 'cycle',
        completedFocusSessions: 1,
        pendingBreak: 'short',
      });
      const before = await writer.snapshot(at);
      const decoded = await decodeBackupFile(await writer.exportBackup(at));
      if (!decoded.ok) throw new Error(decoded.reason);
      await reader.replaceWorkspace(decoded.backup);
      return {
        before,
        after: await reader.snapshot(at),
        unchanged: await writer.snapshot(at),
        stats: await summarize(reader),
        sourceStats: await summarize(writer),
        sourceCycle: await writer.cycle.get('cycle'),
        targetCycle: await reader.cycle.get('cycle'),
        sourceVersion: (await source.open()).version,
        targetVersion: (await target.open()).version,
      };
    } finally {
      source.close();
      target.close();
    }
  });
  expect(evidence.after).toEqual(evidence.before);
  expect(evidence.unchanged).toEqual(evidence.before);
  expect(evidence.stats).toEqual(evidence.sourceStats);
  expect(evidence.stats).toMatchObject({
    focusSeconds: 60,
    stopwatches: 1,
    timers: 0,
    tasksCompleted: 1,
  });
  expect(evidence.sourceCycle).toMatchObject({ completedFocusSessions: 1 });
  expect(evidence.targetCycle).toBeUndefined();
  expect(evidence.sourceVersion).toBe(5);
  expect(evidence.targetVersion).toBe(5);
});

test('native IndexedDB preserves exact v3 records and derived results across two disposable workspaces', async ({
  page,
}) => {
  await load(page);
  const result = await page.evaluate(async () => {
    const { MeasurablePreview, fixture, day, encodeV3, outcome } =
      window.measurableEvidence;
    const today = day('2026-03-09');
    const name = 'doop-h4d-' + crypto.randomUUID();
    const source = await MeasurablePreview.open(name);
    const peer = await MeasurablePreview.open(name);
    const restored = await MeasurablePreview.open(
      'doop-h4d-' + crypto.randomUUID(),
    );
    try {
      await source.restore(await encodeV3(fixture), 0);
      const command = {
        operation: 'increment-a',
        fence: 1,
        habitId: 'reading',
        date: today,
        scheduleId: 'current',
        targetId: 'target-b',
        amount: 100,
        mode: { kind: 'add' } as const,
      };
      await Promise.all([
        source.log(command, today),
        peer.log({ ...command, amount: 200, operation: 'increment-b' }, today),
      ]);
      const receipt = await peer.log(command, today);
      await source.setTarget(
        1,
        {
          ...fixture.targets[1],
          id: 'target-c',
          revision: 3,
          from: today,
          target: 300,
        },
        today,
      );
      const before = (await source.snapshot()).backup;
      await restored.restore(await source.export(), 0);
      const after = (await restored.snapshot()).backup;
      return {
        before,
        after,
        current: outcome(after, 'reading', today),
        original: outcome(before, 'reading', today),
        binary: outcome(after, 'walk', today),
        amount: after.totals.find((row) => row.date === today)?.total,
        receipt: receipt.id,
      };
    } finally {
      source.close();
      peer.close();
      restored.close();
    }
  });
  expect(result.after).toEqual(result.before);
  expect(result.current).toEqual(result.original);
  expect(result.current).toEqual({
    eligible: 4,
    completed: 3,
    current: 2,
    longest: 2,
    partial: false,
  });
  expect(result.binary).toMatchObject({ completed: 2, longest: 2 });
  expect(result.amount).toBe(300);
  expect(result.receipt).toBeTruthy();
});

test('native rollback and reset fence outdated writes, and an explicit v5 open is rejected', async ({
  page,
}) => {
  await load(page);
  const result = await page.evaluate(async () => {
    const { MeasurablePreview, fixture, day, encodeV3 } =
      window.measurableEvidence;
    const name = 'doop-h4d-' + crypto.randomUUID();
    const db = await MeasurablePreview.open(name);
    const failure = (promise: Promise<unknown>) =>
      promise.then(
        () => 'unexpected success',
        (error: Error) => error.message,
      );
    let before;
    let unchanged;
    let stale;
    let aborted;
    let reset;
    try {
      const file = await encodeV3(fixture);
      await db.restore(file, 0);
      before = await db.snapshot();
      aborted = await failure(db.restore(file, 1, true));
      unchanged = await db.snapshot();
      await db.reset(1);
      stale = await failure(
        db.log(
          {
            operation: 'late',
            fence: 1,
            habitId: 'reading',
            date: day('2026-03-09'),
            scheduleId: 'current',
            targetId: 'target-b',
            amount: 100,
            mode: { kind: 'add' },
          },
          day('2026-03-09'),
        ),
      );
      reset = await db.snapshot();
    } finally {
      db.close();
    }
    const olderOpen = await new Promise<string>((resolve) => {
      const request = indexedDB.open(name, 5);
      request.onerror = () => resolve(request.error?.name ?? 'unknown error');
      request.onsuccess = () => {
        request.result.close();
        resolve('unexpected success');
      };
    });
    const productionName = await failure(
      MeasurablePreview.open('doop-workspace'),
    );
    return {
      before,
      unchanged,
      stale,
      aborted,
      reset,
      olderOpen,
      productionName,
    };
  });
  expect(result.unchanged).toEqual(result.before);
  expect(result.aborted).toBe('Injected transaction abort');
  expect(result.stale).toBe('Stale workspace');
  expect(result.reset).toMatchObject({
    fence: 2,
    backup: { targets: [], totals: [], base: { habits: [] } },
  });
  expect(result.olderOpen).toBe('VersionError');
  expect(result.productionName).toBe('Disposable name required');
});

test('prototype refuses storage access outside its test origin', async ({
  page,
}) => {
  await load(page, 'http://127.0.0.1:4381');
  const rejection = await page.evaluate(async () => {
    try {
      const db = await window.measurableEvidence.MeasurablePreview.open(
        'doop-h4d-' + crypto.randomUUID(),
      );
      db.close();
      return 'unexpected success';
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  });
  expect(rejection).toBe('Disposable origin required');
});
