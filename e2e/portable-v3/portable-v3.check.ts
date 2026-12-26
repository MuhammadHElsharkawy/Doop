import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium, expect, test, type Page } from '@playwright/test';
import { maxBackupBytes } from '../../src/app/core/persistence/backup';
import { origin } from './native-workspace';
import { baseCollections, encodePortable, extensionCollections } from './codec';
import { mixedWorkspace } from './fixture';
import type { Mixed } from '../read-only-recovery/mixed-contract';
import type {} from './entry';

let script: string;
test.beforeAll(async () => {
  const [artifact] = (
    await build({
      bundle: true,
      platform: 'browser',
      write: false,
      entryPoints: ['e2e/portable-v3/entry.ts'],
    })
  ).outputFiles;
  script = artifact.text;
});

async function open(page: Page) {
  await page.route(origin + '/fixture', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><meta name="doop-h8a" content="' +
        origin +
        '"><meta name="doop-h7c" content="' +
        origin +
        '"><title>Disposable Phase A fixture</title><input type="file">',
    }),
  );
  await page.goto(origin + '/fixture');
  await page.addScriptTag({ content: script });
}

test.beforeEach(async ({ page }) => open(page));

const capturedLegacy = resolve('dist/h8b-fixtures/genuine-v2.json');

for (const fixture of ['historical', 'mixed-large'] as const) {
  test(
    'converts and recovers every authoritative legacy record: ' + fixture,
    async ({ page }, info) => {
      test.setTimeout(240_000);
      if (fixture === 'historical') {
        test.skip(
          !existsSync(capturedLegacy),
          'Run the historical exporter capture first',
        );
        await page.locator('input').setInputFiles(capturedLegacy);
      }
      const outcome = await page.evaluate(async (kind) => {
        const {
          convertOversizedLegacy,
          decodeRecoveryPortable,
          decodePortable,
          openFixture,
          scanOriginalLegacy,
          mixedWorkspace,
          buildProgress,
          day,
        } = window.doopH8a;
        function normal(value: unknown): unknown {
          if (Array.isArray(value)) return value.map(normal);
          if (value instanceof Map)
            return [...value]
              .sort(([a], [b]) => String(a).localeCompare(String(b)))
              .map(normal);
          if (value instanceof Set) return [...value].sort();
          if (value === null || typeof value !== 'object') return value;
          return Object.fromEntries(
            Object.entries(value)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([key, child]) => [key, normal(child)]),
          );
        }
        const sameValue = (a: unknown, b: unknown) =>
          JSON.stringify(normal(a)) === JSON.stringify(normal(b));
        async function sameBytes(a: Blob, b: Blob) {
          if (a.size !== b.size) return false;
          for (let offset = 0; offset < a.size; offset += 65536) {
            const end = offset + 65536;
            const [left, right] = await Promise.all([
              a.slice(offset, end).arrayBuffer(),
              b.slice(offset, end).arrayBuffer(),
            ]);
            const bytes = new Uint8Array(right);
            if (
              !new Uint8Array(left).every(
                (value, index) => value === bytes[index],
              )
            )
              return false;
          }
          return true;
        }
        const model = mixedWorkspace();
        let file: Blob;
        if (kind === 'historical') {
          file = document.querySelector<HTMLInputElement>('input')!.files![0];
        } else {
          // Fixed-seed content includes differently sized rows and Unicode. Each
          // task retains its own exact value through stage and native materialization.
          let state = 0x3ce718ad;
          const alphabet =
            '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
          const { tasks, ...header } = model.base;
          const parts = [
            JSON.stringify(header).slice(0, -1),
            ',"tasks":[',
            ...tasks.flatMap((row, n) => [n ? ',' : '', JSON.stringify(row)]),
          ];
          for (let i = 0; i < 70; i++) {
            const block = Array.from({ length: 8192 }, () => {
              state ^= state << 13;
              state ^= state >>> 17;
              state ^= state << 5;
              return alphabet[state & 63];
            }).join('');
            parts.push(
              ',',
              JSON.stringify({
                ...tasks[1],
                id: 'large-' + i,
                title: 'مراجعة ' + i + ' ' + block.repeat(128),
              }),
            );
          }
          file = new Blob([...parts, ']}']);
        }
        const started = performance.now();
        const timings: Record<string, number> = {};
        const mark = (name: string) =>
          (timings[name] = Math.round(performance.now() - started));
        const estimate = async () =>
          (await navigator.storage?.estimate?.())?.usage ?? null;
        const before = await estimate();
        const portable = await convertOversizedLegacy(file, model.workspace, {
          afterStage: () => mark('verified legacy stage'),
        });
        mark('converted and decoded');
        const decoded = await decodeRecoveryPortable(portable);
        const name = 'doop-h8a-' + crypto.randomUUID();
        const target = await openFixture(name);
        const saved = await target.recover(
          portable,
          null,
          undefined,
          undefined,
          'recovery',
        );
        target.close();
        mark('native commit');
        const reopened = await openFixture(name);
        const recovered = await reopened.snapshot();
        const reexport = await reopened.export(saved, undefined, 'recovery');
        reopened.close();
        const byteEquality = await sameBytes(portable, reexport);
        mark('native re-export compared');
        const source = await scanOriginalLegacy(file);
        const collections = [
          'tasks',
          'habits',
          'schedules',
          'completions',
          'sessions',
        ] as const;
        const coverage: Record<string, number> = {};
        let exact = true;
        for (const key of collections) {
          const originals = new Map<string, unknown>(
            source[key].map((row) => [row.id, row]),
          );
          coverage[key] = originals.size;
          for (const base of [decoded.base, recovered.model.base]) {
            exact &&=
              base[key].length === originals.size &&
              base[key].every((row) => sameValue(row, originals.get(row.id)));
          }
        }
        exact &&= [decoded.base, recovered.model.base].every(
          (base) =>
            base.exportedAt === source.exportedAt &&
            sameValue(base.settings, source.settings),
        );
        const cutoff = day('2026-03-16');
        const range = { from: day('2026-03-06'), through: cutoff };
        // Progress preserves input order when activity timestamps tie. Compare
        // canonical input order after independently comparing every record.
        const ordered = (base: typeof source) => {
          const sorted = <T extends { id: string }>(records: T[]): T[] =>
            [...records].sort((a, b) =>
              a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
            );
          return {
            tasks: sorted(base.tasks),
            habits: sorted(base.habits),
            schedules: sorted(base.schedules),
            completions: sorted(base.completions),
            sessions: sorted(base.sessions),
          };
        };
        const sourceMetrics = buildProgress(ordered(source), range, cutoff);
        const metricsMatch = [decoded.base, recovered.model.base].every(
          (base) =>
            sameValue(
              sourceMetrics,
              buildProgress(ordered(base), range, cutoff),
            ),
        );
        const legacyOnly = Object.values(recovered.model.extensions).every(
          (value) =>
            value === null || (Array.isArray(value) && value.length === 0),
        );
        const databaseNames = (await indexedDB.databases()).map(
          (row) => row.name,
        );
        const normalRefusal = await decodePortable(portable).then(
          () => 'accepted',
          (error: Error) => error.message,
        );
        return {
          exact,
          byteEquality,
          metricsMatch,
          legacyOnly,
          coverage,
          normalRefusal,
          sourceBytes: file.size,
          portableBytes: portable.size,
          unchangedWorkspaceProvenance: sameValue(
            recovered.model.workspace,
            model.workspace,
          ),
          localGeneration: recovered.witness.generation,
          cleaned: !databaseNames.some((name) => name?.startsWith('doop-h7c-')),
          isolated: !databaseNames.includes('doop-workspace'),
          usage: { before, after: await estimate() },
          timing: timings,
          metrics: {
            focusSeconds: sourceMetrics.focusSeconds,
            timers: sourceMetrics.timers,
            tasksCompleted: sourceMetrics.tasksCompleted,
            habitCompleted: sourceMetrics.habitCompleted,
          },
        };
      }, fixture);
      await info.attach('conversion-observations', {
        body: JSON.stringify(outcome),
        contentType: 'application/json',
      });
      expect(outcome).toMatchObject({
        exact: true,
        byteEquality: true,
        metricsMatch: true,
        legacyOnly: true,
        unchangedWorkspaceProvenance: true,
        localGeneration: 1,
        cleaned: true,
        isolated: true,
        normalRefusal: 'file-limit',
      });
      if (fixture === 'historical') {
        expect(outcome.sourceBytes).toBe(67_123_436);
        expect(outcome.coverage).toEqual({
          tasks: 64,
          habits: 0,
          schedules: 0,
          completions: 0,
          sessions: 0,
        });
      } else {
        expect(outcome.sourceBytes).toBeGreaterThan(73_000_000);
        expect(outcome.coverage).toEqual({
          tasks: 74,
          habits: 5,
          schedules: 6,
          completions: 8,
          sessions: 5,
        });
      }
    },
  );
}

test('conversion terminates malformed, cancelled and quota-injected staging without leaving a usable stage', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { mixedWorkspace, convertOversizedLegacy } = window.doopH8a;
    const model = mixedWorkspace();
    const valid = new Blob([JSON.stringify(model.base)]);
    const run = (
      file: Blob,
      options?: Parameters<typeof convertOversizedLegacy>[2],
    ) =>
      convertOversizedLegacy(file, model.workspace, options).then(
        () => 'accepted',
        (err: Error) => err.name + ':' + err.message,
      );
    const missing = structuredClone(model.base);
    missing.schedules[0].habitId = 'missing';
    const controller = new AbortController();
    const toAbort = new AbortController();
    const cancel = new DOMException('fixture cancelled', 'AbortError');
    const padding = new Blob([' '.repeat(1024 * 1024)]);
    const cases = [
      await run(valid.slice(0, valid.size - 1)),
      await run(new Blob([valid, ...Array<Blob>(96).fill(padding)])),
      await run(
        new Blob(['{"other":' + '['.repeat(20) + '0' + ']'.repeat(20) + '}']),
      ),
      await run(new Blob([JSON.stringify({ ...model.base, version: 8 })])),
      await run(new Blob([JSON.stringify(missing)])),
      await run(valid, {
        beforeWrite: () => {
          throw new DOMException('injected', 'QuotaExceededError');
        },
      }),
      await run(valid, {
        signal: controller.signal,
        beforeWrite: async (count) => {
          if (count === 1) controller.abort(cancel);
        },
      }),
      await run(valid, {
        signal: toAbort.signal,
        afterStage: () => toAbort.abort(cancel),
      }),
    ];
    const clean = !(await indexedDB.databases()).some((row) =>
      row.name?.startsWith('doop-h7c-'),
    );
    const retry = await run(valid);
    return { cases, clean, retry };
  });
  expect(result).toEqual({
    cases: [
      'Error:corrupt',
      'Error:file-limit',
      'Error:resource-limit',
      'Error:unsupported',
      'Error:references',
      'QuotaExceededError:injected',
      'AbortError:fixture cancelled',
      'AbortError:fixture cancelled',
    ],
    clean: true,
    retry: 'accepted',
  });
});

function compareRecords(actual: Mixed, expected: Mixed) {
  for (const [scope, keys] of [
    ['base', baseCollections],
    ['extensions', extensionCollections],
  ] as const) {
    const left: Record<string, unknown> = { ...actual[scope] };
    const right: Record<string, unknown> = { ...expected[scope] };
    for (const [collection, key] of Object.entries(keys)) {
      const keyRows = (rows: unknown) =>
        new Map(
          (rows as Record<string, unknown>[]).map((row) => [row[key], row]),
        );
      expect(keyRows(left[collection])).toEqual(keyRows(right[collection]));
      delete left[collection];
      delete right[collection];
    }
    expect(left).toEqual(right);
  }
  expect(actual.workspace).toEqual(expected.workspace);
}

test('native mixed records round-trip and derive the same values after reopening', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const {
      mixedWorkspace,
      metrics,
      openFixture,
      encodePortable,
      decodePortable,
    } = window.doopH8a;
    const initial = mixedWorkspace();
    const source = await openFixture('doop-h8a-' + crypto.randomUUID());
    await source.recover(encodePortable(initial), null);
    await source.putDeviceLocalDraft('excluded draft');
    const before = await source.snapshot();
    const exported = await source.export(before.witness);
    const decoded = await decodePortable(exported);
    const targetName = 'doop-h8a-' + crypto.randomUUID();
    let target = await openFixture(targetName);
    await target.recover(exported, null);
    target.close();
    target = await openFixture(targetName);
    const recovered = await target.snapshot();
    const reexported = await target.export(recovered.witness);
    const originalText = await exported.text();
    const answers = {
      originalText,
      sourceMatchesFixture:
        originalText === (await encodePortable(initial).text()),
      exact:
        originalText === (await encodePortable(decoded).text()) &&
        originalText === (await encodePortable(recovered.model).text()),
      deterministic: originalText === (await reexported.text()),
      independentIncarnation:
        before.witness.incarnation !== recovered.witness.incarnation,
      draftExcluded:
        (await target.deviceLocalDraft()) === undefined &&
        (await source.deviceLocalDraft()) === 'excluded draft' &&
        !originalText.includes('excluded draft'),
      reorderedInput:
        (await encodePortable({
          ...initial,
          base: { ...initial.base, tasks: [...initial.base.tasks].reverse() },
        }).text()) === originalText,
      initial,
      source: before.model,
      decoded,
      recovered: recovered.model,
      before: metrics(before.model),
      after: metrics(recovered.model),
    };
    target.close();
    source.close();
    return answers;
  });
  expect(result).toMatchObject({
    sourceMatchesFixture: true,
    exact: true,
    deterministic: true,
    independentIncarnation: true,
    draftExcluded: true,
    reorderedInput: true,
  });
  compareRecords(result.source, result.initial);
  compareRecords(result.decoded, result.initial);
  compareRecords(result.recovered, result.initial);
  expect(result.originalText).toBe(
    await encodePortable(mixedWorkspace()).text(),
  );
  expect(result.after).toEqual(result.before);
  expect(result.after).toMatchObject({
    taskCount: 3,
    pomodoros: 1,
    dateCredits: [
      ['2026-03-08', 300000],
      ['2026-03-09', 1320000],
    ],
    flexibleClosedWeek: { completed: 2, target: 2, achieved: true },
    achievementRate: 1 / 3,
    averageFocusedHours: 0.15,
    streaks: [
      { id: 'daily-binary', current: 0, longest: 2 },
      { id: 'weekday-binary', current: 2, longest: 2 },
      { id: 'daily-measurable', current: 0, longest: 1 },
    ],
  });
  expect(result.after.measured).toContainEqual({
    date: '2026-03-09',
    actual: 1525,
    target: 1250,
    done: true,
  });
  expect(result.after.taskAssignments).toContainEqual(['pomodoro', 'pending']);
  expect(result.recovered.extensions.durationGoals).toMatchObject([
    { from: '2026-03-08', until: '2026-03-11', targetMinutes: 15 },
    { from: '2026-03-11', until: null, targetMinutes: 120 },
  ]);
});

test('published v1/v2 base survives adoption and native recovery without adding historical facts', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { mixedWorkspace, adoptLegacy, encodePortable, openFixture } =
      window.doopH8a;
    const model = mixedWorkspace();
    const store = await openFixture('doop-h8a-' + crypto.randomUUID());
    let expected = null;
    const assertions = [];
    for (const version of [1, 2]) {
      const habits =
        version === 1
          ? model.base.habits.map((habit, index) => {
              const row = Object.fromEntries(
                Object.entries(habit).filter(
                  ([key]) => key !== 'deletedLocalDate',
                ),
              );
              return index ? row : { ...row, deletedAt: model.base.exportedAt };
            })
          : model.base.habits;
      const file = new Blob([
        JSON.stringify({ ...model.base, version, habits }),
      ]);
      const adopted = await adoptLegacy(file, model.workspace);
      expected = await store.recover(encodePortable(adopted), expected);
      const { model: restored } = await store.snapshot();
      assertions.push({
        version,
        normalized: restored.base.version,
        equal:
          (await encodePortable(restored).text()) ===
          (await encodePortable(adopted).text()),
        oldEvidence:
          restored.extensions.taskCompletionEvents.length +
          restored.extensions.focusEvidence.length +
          restored.extensions.habitRules.length +
          restored.extensions.durationGoals.length,
        count: restored.base.tasks.length,
        legacyDeletion: restored.base.habits.find(
          (row) => row.id === 'reading',
        )!.deletedLocalDate,
        retainedDeletion:
          restored.base.tasks.find((row) => row.id === 'task')?.deletedAt ===
          model.base.tasks[0].deletedAt,
      });
    }
    store.close();
    return assertions;
  });
  expect(result).toEqual(
    [1, 2].map((version) => ({
      version,
      normalized: 2,
      equal: true,
      oldEvidence: 0,
      count: 4,
      legacyDeletion: version === 1 ? 'unknown' : null,
      retainedDeletion: true,
    })),
  );
});

test('rejects malformed, unsupported and inconsistent records before a destination changes', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { mixedWorkspace, encodePortable, openFixture } = window.doopH8a;
    const model = mixedWorkspace();
    const clean = encodePortable(model);
    const text = await clean.text();
    const target = await openFixture('doop-h8a-' + crypto.randomUUID());
    const expected = await target.recover(clean, null);
    const rejects: Blob[] = [
      clean.slice(0, clean.size - 5),
      new Blob(['{"version":3,' + text.slice(1)]),
      new Blob(['['.repeat(20) + '0' + ']'.repeat(20)]),
      new Blob([JSON.stringify({ ...model, version: 4 })]),
      new Blob([
        JSON.stringify({
          ...model,
          extensions: { ...model.extensions, unsupported: [] },
        }),
      ]),
      new Blob([text, new Uint8Array([255])]),
      new Blob([text.replace('"total":20500', '"total":20500.000000000001')]),
      new Blob([text.replace('"sourceRevision":23', '"sourceRevision":-0')]),
    ];
    for (const alter of [
      (bad: typeof model) => {
        bad.extensions.taskOrders[0].ids.push('missing');
      },
      (bad: typeof model) => {
        bad.extensions.focusEvidence[0].sessionId = 'missing';
      },
      (bad: typeof model) => {
        bad.extensions.habitDayTotals[0].total = 1.001;
      },
      (bad: typeof model) => {
        bad.extensions.habitDayTotals[0].total = 1_000_000_000_000;
      },
      (bad: typeof model) => {
        bad.extensions.habitDayTotals[0].ruleId =
          bad.extensions.habitRules[1].id;
      },
      (bad: typeof model) => {
        bad.extensions.focusEvidence[0].segments[1].date =
          bad.extensions.focusEvidence[0].segments[0].date;
      },
      (bad: typeof model) => {
        bad.extensions.taskCompletionEvents.push(
          bad.extensions.taskCompletionEvents[0],
        );
      },
      (bad: typeof model) => {
        bad.extensions.durationGoals[0].targetMinutes = 13;
      },
    ]) {
      const bad = structuredClone(model);
      alter(bad);
      rejects.push(new Blob([JSON.stringify(bad)]));
    }
    const results = [];
    for (const file of rejects) {
      try {
        await target.recover(file, expected);
        results.push('accepted');
      } catch (error) {
        results.push((error as Error).message);
      }
    }
    const unchanged = (await (await target.export(expected)).text()) === text;
    target.close();
    return { results, unchanged };
  });
  expect(result.unchanged).toBe(true);
  expect(result.results).toHaveLength(16);
  expect(result.results).not.toContain('accepted');
});

test('fences stale sources and concurrent recovery, and rolls back an aborted or failed transaction', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { mixedWorkspace, encodePortable, openFixture } = window.doopH8a;
    const original = mixedWorkspace();
    const clean = encodePortable(original);
    const name = 'doop-h8a-' + crypto.randomUUID();
    const target = await openFixture(name);
    const initial = await target.recover(clean, null);
    const peer = await openFixture(name);
    const outcome = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return 'committed';
      } catch (error) {
        return (error as Error).name + ': ' + (error as Error).message;
      }
    };
    const next = structuredClone(original);
    next.workspace.sourceRevision++;
    next.workspace.snapshotId = crypto.randomUUID();
    next.base.tasks.find((row) => row.id === 'pending')!.title =
      'Committed concurrent edit';
    const amended = encodePortable(next);
    const aborted = await outcome(target.recover(amended, initial, 'abort'));
    const quota = await outcome(target.recover(amended, initial, 'quota'));
    const unchanged =
      (await (await target.export(initial)).text()) === (await clean.text());
    const cancelled = new AbortController();
    cancelled.abort();
    const cancelledRead = await outcome(
      target.recover(amended, initial, undefined, cancelled.signal),
    );
    const interruptedExport = await outcome(
      target.export(initial, () => {
        throw new Error('serialization interrupted');
      }),
    );
    const concurrent = await Promise.all([
      outcome(target.recover(amended, initial)),
      outcome(peer.recover(amended, initial)),
    ]);
    const after = await target.snapshot();
    const staleSource = await outcome(peer.export(initial));
    const fresh = await openFixture('doop-h8a-' + crypto.randomUUID());
    const failedSeed = await outcome(fresh.recover(clean, null, 'abort'));
    const hiddenSeed = await outcome(fresh.snapshot());
    target.close();
    peer.close();
    fresh.close();
    return {
      aborted,
      quota,
      unchanged,
      cancelledRead,
      interruptedExport,
      concurrent,
      generation: after.witness.generation,
      staleSource,
      failedSeed,
      hiddenSeed,
    };
  });
  expect(result.aborted).toContain('AbortError');
  expect(result.quota).toContain('QuotaExceededError');
  expect(result.unchanged).toBe(true);
  expect(result.cancelledRead).toContain('AbortError');
  expect(result.interruptedExport).toContain('serialization interrupted');
  expect(result.concurrent.sort()).toEqual([
    'Error: Stale workspace',
    'committed',
  ]);
  expect(result.generation).toBe(2);
  expect(result.staleSource).toContain('Stale workspace');
  expect(result.failedSeed).toContain('AbortError');
  expect(result.hiddenSeed).toContain('No committed fixture workspace');
});

test('same-generation task and measurable conflicts require revalidation and completion receipts are idempotent', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { mixedWorkspace, encodePortable, openFixture } = window.doopH8a;
    const base = mixedWorkspace();
    const name = 'doop-h8a-' + crypto.randomUUID();
    const source = await openFixture(name);
    const first = await source.recover(encodePortable(base), null);
    const peer = await openFixture(name);
    const advance = (model: typeof base) => {
      const next = structuredClone(model);
      next.workspace.snapshotId = crypto.randomUUID();
      next.workspace.sourceRevision++;
      return next;
    };
    const task = advance(base);
    task.base.tasks.find((row) => row.id === 'pending')!.title =
      'Other tab title';
    const measured = advance(base);
    measured.extensions.habitDayTotals[0].total += 250;
    measured.extensions.habitDayTotals[0].revision++;
    await peer.mutate(first, task, 'task-1', 'title: Other tab title');
    const stale = await source.mutate(first, measured, 'add-1', 'add:250').then(
      () => false,
      () => true,
    );
    const live = await source.snapshot();
    const add = advance(live.model);
    const total = add.extensions.habitDayTotals.find(
      (row) => row.total === 20500,
    )!;
    total.total += 250;
    total.revision++;
    const afterAdd = await source.mutate(live.witness, add, 'add-1', 'add:250');
    const secondStale = advance(live.model);
    secondStale.extensions.habitDayTotals.find(
      (row) => row.total === 20500,
    )!.total += 125;
    const lostAddPrevented = await peer
      .mutate(live.witness, secondStale, 'add-2', 'add:125')
      .then(
        () => false,
        () => true,
      );
    const completed = advance((await source.snapshot()).model);
    const session = structuredClone(
      completed.base.sessions.find((row) => row.id === 'pomodoro')!,
    );
    session.id = 'synthetic-completion';
    completed.base.sessions.push(session);
    const evidence = structuredClone(
      completed.extensions.focusEvidence.find(
        (row) => row.sessionId === 'pomodoro',
      )!,
    );
    completed.extensions.focusEvidence.push({
      ...evidence,
      sessionId: session.id,
    });
    completed.extensions.focusCycle!.completedFocusSessions++;
    const applied = await source.mutate(
      afterAdd,
      completed,
      'focus-1',
      'complete:synthetic-completion',
    );
    const replay = await peer.mutate(
      afterAdd,
      completed,
      'focus-1',
      'complete:synthetic-completion',
    );
    const mismatchedReplay = await peer
      .mutate(afterAdd, completed, 'focus-1', 'complete:other')
      .then(
        () => false,
        () => true,
      );
    const tombstone = advance((await source.snapshot()).model);
    tombstone.extensions.focusTombstones.push({
      sessionId: session.id,
      revision: 1,
      deletedAt: tombstone.base.exportedAt,
    });
    await source
      .mutate(
        applied,
        tombstone,
        'history-1',
        'delete:synthetic-completion',
        'abort',
      )
      .catch(() => undefined);
    const final = await source.snapshot();
    source.close();
    peer.close();
    return {
      stale,
      lostAddPrevented,
      mismatchedReplay,
      title: final.model.base.tasks.find((row) => row.id === 'pending')!.title,
      total: final.model.extensions.habitDayTotals.find(
        (row) => row.id === total.id,
      )!.total,
      cycles: final.model.extensions.focusCycle!.completedFocusSessions,
      sessions: final.model.base.sessions.filter((row) => row.id === session.id)
        .length,
      tombstones: final.model.extensions.focusTombstones.filter(
        (row) => row.sessionId === session.id,
      ).length,
      replayed:
        applied.revision === replay.revision &&
        replay.revision === final.witness.revision,
    };
  });
  expect(result).toEqual({
    stale: true,
    lostAddPrevented: true,
    mismatchedReplay: true,
    title: 'Other tab title',
    total: 20750,
    cycles: 2,
    sessions: 1,
    tombstones: 0,
    replayed: true,
  });
});

for (const [label, tasks, titleLength] of [
  ['typical', 240, 80],
  ['large', 4600, 2100],
] as const) {
  test(label + ' native workspace round-trip', async ({ page }, info) => {
    const observations: string[] = [];
    page.on('console', (message) => {
      if (message.text().startsWith('H8-A timing '))
        observations.push(message.text());
    });
    try {
      const result = await page.evaluate(
        async ({ tasks, titleLength }) => {
          const { mixedWorkspace, encodePortable, openFixture } =
            window.doopH8a;
          const file = encodePortable(mixedWorkspace(tasks, titleLength));
          const started = performance.now();
          const sourceName = 'doop-h8a-' + crypto.randomUUID();
          const source = await openFixture(sourceName);
          const report = (phase: string) =>
            console.info(
              'H8-A timing ' +
                phase +
                ' ' +
                Math.round(performance.now() - started) +
                ' ms',
            );
          const first = await source.recover(
            file,
            null,
            undefined,
            undefined,
            'normal',
            (phase) => report('source ' + phase),
          );
          report('source committed');
          source.close();
          const reopenedSource = await openFixture(sourceName);
          const exported = await reopenedSource.export(first);
          reopenedSource.close();
          report('source exported');
          const recovered = await openFixture(
            'doop-h8a-' + crypto.randomUUID(),
          );
          await recovered.recover(
            exported,
            null,
            undefined,
            undefined,
            'normal',
            (phase) => report('target ' + phase),
          );
          report('target committed');
          const reexported = await recovered.export();
          report('target exported');
          const equal = (await file.text()) === (await reexported.text());
          recovered.close();
          return {
            equal,
            bytes: file.size,
            milliseconds: Math.round(performance.now() - started),
          };
        },
        { tasks, titleLength },
      );
      expect(result.equal).toBe(true);
      await info.attach('resource-observation', {
        body: JSON.stringify(result),
        contentType: 'application/json',
      });
    } finally {
      await info.attach('native-stage-timings', {
        body: observations.join('\n'),
        contentType: 'text/plain',
      });
    }
  });
}

test('Chromium terminates an in-flight recovery and reopens the prior committed snapshot', async ({
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium',
    'Browser process termination uses Chromium CDP',
  );
  const profile = info.outputPath('disposable-profile');
  const name = 'doop-h8a-00000000-0000-4000-8000-000000000008';
  let browser = await chromium.launchPersistentContext(profile);
  try {
    const page = browser.pages()[0];
    await open(page);
    await page.evaluate(async (fixtureName) => {
      const { mixedWorkspace, encodePortable, openFixture } = window.doopH8a;
      const store = await openFixture(fixtureName);
      const input = mixedWorkspace();
      const previous = await store.recover(encodePortable(input), null);
      input.base.tasks[0].title = 'Interrupted replacement should never appear';
      void store
        .recover(encodePortable(input), previous, 'hold-for-process-test')
        .catch(() => undefined);
    }, name);
    await expect(page.locator('html')).toHaveAttribute(
      'data-open-write',
      'true',
    );
    const disconnected = browser.waitForEvent('close', { timeout: 15_000 });
    const cdp = await browser.newCDPSession(page);
    await cdp.send('Browser.crash').catch(() => undefined);
    await disconnected;
    browser = await chromium.launchPersistentContext(profile);
    const restarted = browser.pages()[0];
    await open(restarted);
    const result = await restarted.evaluate(async (fixtureName) => {
      const { mixedWorkspace, encodePortable, openFixture } = window.doopH8a;
      const store = await openFixture(fixtureName);
      const { witness } = await store.snapshot();
      const equal =
        (await (await store.export(witness)).text()) ===
        (await encodePortable(mixedWorkspace()).text());
      store.close();
      return {
        equal,
        generation: witness.generation,
        revision: witness.revision,
      };
    }, name);
    expect(result).toEqual({ equal: true, generation: 1, revision: 1 });
  } finally {
    await browser.close().catch(() => undefined);
  }
});

test('native IndexedDB preserves a near-limit payload of actual record data', async ({
  page,
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium',
    'Near-limit record payload qualified on desktop Chromium',
  );
  const evidence = await page.evaluate(async (limit) => {
    const { mixedWorkspace, encodePortable, openFixture } = window.doopH8a;
    const model = mixedWorkspace(63, 1024 * 1024);
    const file = encodePortable(model);
    const started = performance.now();
    const source = await openFixture('doop-h8a-' + crypto.randomUUID());
    await source.recover(file, null);
    const sourceBlob = await source.export();
    const target = await openFixture('doop-h8a-' + crypto.randomUUID());
    await target.recover(sourceBlob, null);
    const exported = await target.export();
    const equal = (await exported.text()) === (await file.text());
    source.close();
    target.close();
    return {
      equal,
      near: file.size > limit - 1024 * 1024 && file.size < limit,
      bytes: file.size,
      milliseconds: Math.round(performance.now() - started),
    };
  }, maxBackupBytes);
  expect(evidence).toMatchObject({ equal: true, near: true });
  await info.attach('resource-observation', {
    body: JSON.stringify(evidence),
    contentType: 'application/json',
  });
});

test('tests byte bounds immediately below, at and above 64 MiB', async ({
  page,
}, info) => {
  const result = await page.evaluate(async (limit) => {
    const { mixedWorkspace, encodePortable, decodePortable, openFixture } =
      window.doopH8a;
    const file = encodePortable(mixedWorkspace());
    const started = performance.now();
    const pad = (size: number) =>
      new Blob([file, ' '.repeat(size - file.size)]);
    const below = await decodePortable(pad(limit - 1));
    const target = await openFixture('doop-h8a-' + crypto.randomUUID());
    const atLimit = await target.recover(pad(limit), null);
    const over = await decodePortable(pad(limit + 1)).then(
      () => 'accepted',
      (error: Error) => error.message,
    );
    const equal =
      (await (await target.export(atLimit)).text()) === (await file.text());
    target.close();
    return {
      equal,
      over,
      count: below.base.tasks.length,
      milliseconds: Math.round(performance.now() - started),
    };
  }, maxBackupBytes);
  expect(result).toMatchObject({ equal: true, over: 'file-limit', count: 4 });
  await info.attach('resource-observation', {
    body: JSON.stringify(result),
    contentType: 'application/json',
  });
});
