import { build } from 'esbuild';
import { chromium, expect, test, type Page } from '@playwright/test';
import type {} from './entry';
import { mixedFixture } from './mixed-fixture';

const origin = 'http://127.0.0.1:4398';
let script: string;

test.beforeAll(async () => {
  const [bundle] = (
    await build({
      entryPoints: ['e2e/read-only-recovery/entry.ts'],
      platform: 'browser',
      bundle: true,
      write: false,
    })
  ).outputFiles;
  script = bundle.text;
});

async function open(page: Page) {
  await page.route(origin + '/fixture', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="doop-h7c" content="' +
        origin +
        '"><label>Backup file <input type="file"></label><output aria-live="polite"></output>',
    }),
  );
  await page.goto(origin + '/fixture');
  await page.addScriptTag({ content: script });
}

const at = '2026-03-09T09:00:00.000Z';
const base = {
  format: 'doop-backup',
  version: 2,
  exportedAt: at,
  tasks: [],
  habits: [],
  schedules: [],
  completions: [],
  sessions: [],
  settings: {
    preferences: { appearance: 'system', theme: 'emerald', language: 'en' },
    workspace: null,
  },
};

const task = {
  id: 'task',
  title: 'عربية 😀 "quote"',
  createdAt: at,
  updatedAt: at,
  completedAt: null,
  deletedAt: null,
  priority: 'medium',
  dueDate: null,
  expectedSessions: null,
  status: 'pending',
};

test('validates the historical boundary fixture and larger recovery-only data in bounded chunks', async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== 'chromium',
    'Desktop Chromium measures the large fixtures once',
  );
  await open(page);
  const result = await page.evaluate(
    async ({ base, task }) => {
      const { scanLegacy, stageLegacy, verifiedCopy } = window.doopRecovery;
      const limit = 64 * 1024 * 1024;
      const [start, end] = JSON.stringify(base).split('"tasks":[]');
      const file = (count: number) =>
        new Blob([
          start,
          '"tasks":[',
          ...Array.from({ length: count }, (_, i) => {
            const prefix = 'Task ' + i + ' ';
            return (
              (i ? ',' : '') +
              JSON.stringify({
                ...task,
                id: 'h7b-task-' + i,
                title: prefix + 'a'.repeat(1024 * 1024 - prefix.length),
              })
            );
          }),
          ']',
          end,
        ]);
      const near = file(63);
      const exact = new Blob([near, ' '.repeat(limit - near.size)]);
      const over = file(64);
      const larger = file(72);
      let exactCount = 0;
      await scanLegacy(exact, async () => {
        exactCount++;
      });
      const started = performance.now();
      const measurements = [];
      for (const input of [over, larger]) {
        const name = 'doop-h7c-' + crypto.randomUUID();
        const begin = performance.now();
        const head = await stageLegacy(input, name);
        const copy = await verifiedCopy(name, input);
        let count = 0;
        await scanLegacy(copy.file, async ({ value }) => {
          const prefix = 'Task ' + count + ' ';
          if (
            !('title' in value) ||
            value.id !== 'h7b-task-' + count ||
            value.title !== prefix + 'a'.repeat(1024 * 1024 - prefix.length)
          )
            throw new Error('Recovered task mismatch');
          count++;
        });
        measurements.push({
          rows: head.rows,
          bytes: head.bytes,
          count,
          copyBytes: copy.file.size,
          exceedsNormalLimit: copy.exceedsNormalLimit,
          elapsedMs: Math.round(performance.now() - begin),
        });
      }
      return {
        near: near.size,
        exact: exact.size,
        exactCount,
        measurements,
        elapsedMs: Math.round(performance.now() - started),
      };
    },
    { base, task },
  );
  expect(result).toMatchObject({
    near: 66_074_636,
    exact: 67_108_864,
    exactCount: 63,
    measurements: [
      {
        rows: 64,
        bytes: 67_123_436,
        count: 64,
        copyBytes: 67_123_436,
        exceedsNormalLimit: true,
      },
      { rows: 72, count: 72, exceedsNormalLimit: true },
    ],
  });
  expect(result.measurements[1].count).toBe(72);
  expect(result.measurements[1].bytes).toBe(result.measurements[1].copyBytes);
  console.log(JSON.stringify(result));
});

test('stages valid v1 and v2 inputs, reopens read-only, and refuses a different copy', async ({
  page,
}) => {
  await open(page);
  await page.getByLabel('Backup file').setInputFiles({
    name: 'legacy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(base)),
  });
  await expect(page.locator('output')).toHaveText(
    'Verified 0 records. Recovery is read-only. Original workspace unchanged.',
  );
  const names = await page.evaluate(
    async ({ base, task }) => {
      const padding =
        64 * 1024 -
        new TextEncoder().encode(
          JSON.stringify({
            ...base,
            tasks: [{ ...task, title: '😀quote' }],
          }).split('😀')[0],
        ).length -
        1;
      const source = JSON.stringify({
        ...base,
        tasks: [{ ...task, title: 'a'.repeat(padding) + '😀quote' }],
      });
      const legacy = JSON.parse(source);
      legacy.version = 1;
      legacy.habits = [
        {
          id: 'old-habit',
          name: 'Historical habit',
          description: null,
          startDate: '2026-03-08',
          status: 'active',
          createdAt: base.exportedAt,
          updatedAt: base.exportedAt,
          deletedAt: base.exportedAt,
          archivedAt: null,
          archivePeriods: [],
        },
      ];
      const files = [new Blob([source]), new Blob([JSON.stringify(legacy)])];
      let legacyHabitVerified = false;
      const names = [];
      for (const file of files) {
        const name = 'doop-h7c-' + crypto.randomUUID();
        await window.doopRecovery.stageLegacy(file, name);
        const copy = await window.doopRecovery.verifiedCopy(name, file);
        if (
          copy.exceedsNormalLimit ||
          (await copy.file.text()) !== (await file.text())
        )
          throw new Error('Lossy copy');
        const changed = new Blob([
          (await file.text()).replace('quote', 'other'),
        ]);
        const wrongCopy = await window.doopRecovery
          .verifiedCopy(name, changed)
          .then(
            () => 'accepted',
            (error: Error) => error.message,
          );
        if (wrongCopy !== 'corrupt')
          throw new Error('Changed input was not rejected');
        await window.doopRecovery.scanLegacy(
          copy.file,
          async ({ collection, value }) => {
            if (
              collection === 'habits' &&
              'deletedLocalDate' in value &&
              value.deletedLocalDate === 'unknown'
            )
              legacyHabitVerified = true;
          },
        );
        names.push(name);
      }
      if (!legacyHabitVerified)
        throw new Error('Legacy deletion date was inferred or lost');
      return names;
    },
    { base, task },
  );
  await open(page);
  const records = await page.evaluate(async (names) => {
    return Promise.all(
      names.map((name) => window.doopRecovery.inspectStage(name)),
    );
  }, names);
  expect(records.map(({ header, rows }) => [header.version, rows])).toEqual([
    [2, 1],
    [1, 2],
  ]);
});

test('independently reconstructs and re-exports the mixed v3 proposal fixture', async ({
  page,
}) => {
  await open(page);
  const proof = await page.evaluate(async (source) => {
    const { openMixed, verifiedMixedCopy, fixtureResults } =
      window.doopRecovery;
    const first = await verifiedMixedCopy(source);
    const reconstructed = await openMixed(first);
    const second = await verifiedMixedCopy(reconstructed);
    const reopened = await openMixed(second);
    const broken = structuredClone(source);
    broken.extensions.habitDayTotals[0].total = 20.5;
    const invalidQuantity = await openMixed(
      new Blob([JSON.stringify(broken)]),
    ).then(
      () => 'accepted',
      (error: Error) => error.message,
    );
    broken.extensions.habitDayTotals[0].total = 20_500;
    broken.extensions.habitDayTotals[0].ruleId =
      broken.extensions.habitRules[1].id;
    const invalidTarget = await openMixed(
      new Blob([JSON.stringify(broken)]),
    ).then(
      () => 'accepted',
      (error: Error) => error.message,
    );
    return {
      reopened,
      before: fixtureResults(source),
      after: fixtureResults(reopened),
      byteIdentical: (await first.text()) === (await second.text()),
      invalidQuantity,
      invalidTarget,
    };
  }, mixedFixture);
  expect(proof.reopened).toEqual(mixedFixture);
  expect(proof.byteIdentical).toBe(true);
  expect(proof.before).toEqual(proof.after);
  expect(proof.after).toEqual({
    flexibleClosedWeek: {
      from: '2026-03-09',
      completed: 2,
      target: 2,
      achieved: true,
    },
    dateCredits: [
      ['2026-03-08', 300_000],
      ['2026-03-09', 1_320_000],
    ],
    pomodoros: 1,
    taskCount: 1,
    measured: [
      { date: '2026-03-07', actual: 20_500, target: 20_125, done: true },
      { date: '2026-03-09', actual: 12_250, target: 25_375, done: false },
    ],
    completedGoalDays: 1,
    eligibleGoalDays: 3,
    averageMs: 540_000,
  });
  expect(proof.invalidQuantity).toBe('Unsupported mixed recovery fixture');
  expect(proof.invalidTarget).toBe('Unsupported mixed recovery fixture');
});

test('rejects invalid structure, unsupported version, duplicate records and broken references', async ({
  page,
}) => {
  await open(page);
  const outcomes = await page.evaluate(
    async ({ base, task }) => {
      const json = JSON.stringify({ ...base, tasks: [task] });
      const quotaChunk = new Blob([' '.repeat(1024 * 1024)]);
      const invalid = [
        new Blob([json.slice(0, -1)]),
        new Blob([json + '{}']),
        new Blob([json.replace('"version":2', '"version":3')]),
        new Blob([json.replace('"id":"task"', '"id":"task","id":"task"')]),
        new Blob([
          json.replace('"expectedSessions":null', '"expectedSessions":1 2'),
        ]),
        new Blob([JSON.stringify({ ...base, tasks: [task, task] })]),
        new Blob([
          JSON.stringify({
            ...base,
            schedules: [
              {
                id: 'schedule',
                habitId: 'absent',
                weekdays: [1],
                effectiveFrom: '2026-03-09',
                effectiveTo: null,
                createdAt: base.exportedAt,
              },
            ],
          }),
        ]),
        new Blob([
          json.replace(
            '"workspace":null',
            '"workspace":' + '['.repeat(17) + '0' + ']'.repeat(17),
          ),
        ]),
        new Blob([json.replace('quote', 'x'.repeat(2 * 1024 * 1024))]),
        new Blob([new Uint8Array([0xc3, 0x28])]),
        new Blob(Array.from({ length: 97 }, () => quotaChunk)),
      ];
      const outcomes = [];
      for (const input of invalid) {
        const name = 'doop-h7c-' + crypto.randomUUID();
        const result = await window.doopRecovery.stageLegacy(input, name).then(
          () => 'accepted',
          (error: Error) => error.message,
        );
        outcomes.push(result);
        const database = (await indexedDB.databases()).find(
          (entry) => entry.name === name,
        );
        if (database) throw new Error('Failed stage still exists');
      }
      return outcomes;
    },
    { base, task },
  );
  expect(outcomes).toEqual([
    'corrupt',
    'corrupt',
    'unsupported',
    'corrupt',
    'corrupt',
    'corrupt',
    'references',
    'resource-limit',
    'record-limit',
    'corrupt',
    'file-limit',
  ]);
});

test('process termination before sealing never admits a partial recovery after restart', async ({
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium',
    'Chromium process termination uses CDP',
  );
  const profile = info.outputPath('disposable-recovery-profile');
  const name = 'doop-h7c-00000000-0000-4000-8000-000000000001';
  let browser = await chromium.launchPersistentContext(profile);
  try {
    const page = browser.pages()[0];
    await open(page);
    await page.evaluate(
      ({ base, task, name }) => {
        const input = new Blob([
          JSON.stringify({ ...base, tasks: [task, { ...task, id: 'second' }] }),
        ]);
        void window.doopRecovery.stageLegacy(input, name, {
          async beforeWrite(count) {
            if (count === 1) {
              document.querySelector('output')!.textContent =
                'One provisional row staged';
              await new Promise(() => undefined);
            }
          },
        });
      },
      { base, task, name },
    );
    await expect(page.locator('output')).toHaveText(
      'One provisional row staged',
    );
    const disconnected = browser.waitForEvent('close', { timeout: 15_000 });
    const cdp = await browser.newCDPSession(page);
    await cdp.send('Browser.crash').catch(() => undefined);
    await disconnected;
    await browser.close().catch(() => undefined);
    browser = await chromium.launchPersistentContext(profile);
    const restarted = browser.pages()[0];
    await open(restarted);
    const evidence = await restarted.evaluate(
      async (name) => ({
        result: await window.doopRecovery.inspectStage(name).then(
          () => 'accepted',
          (error: Error) => error.message,
        ),
        production: (await indexedDB.databases()).some(
          (entry) => entry.name === 'doop-workspace',
        ),
      }),
      name,
    );
    expect(evidence).toEqual({ result: 'incomplete', production: false });
  } finally {
    await browser.close().catch(() => undefined);
  }
});

test('keeps interrupted and quota-failed stages unreadable and fences concurrent creation', async ({
  page,
}) => {
  await open(page);
  const result = await page.evaluate(
    async ({ base, task }) => {
      const { stageLegacy, inspectStage } = window.doopRecovery;
      const name = 'doop-h7c-' + crypto.randomUUID();
      const abortedName = 'doop-h7c-' + crypto.randomUUID();
      const input = new Blob([
        JSON.stringify({ ...base, tasks: [task, { ...task, id: 'second' }] }),
      ]);
      const abort = new AbortController();
      const failure = (promise: Promise<unknown>) =>
        promise.then(
          () => 'accepted',
          (error: Error) =>
            error.name === 'Error' ? error.message : error.name,
        );

      let reached!: () => void;
      let proceed!: () => void;
      const held = new Promise<void>((resolve) => {
        proceed = resolve;
      });
      const entered = new Promise<void>((resolve) => {
        reached = resolve;
      });
      const inProgress = stageLegacy(input, name, {
        async beforeWrite(count) {
          if (count === 1) {
            reached();
            await held;
          }
        },
      });
      await entered;
      try {
        const incomplete = await failure(inspectStage(name));
        const collision = await failure(stageLegacy(input, name));
        const quotaName = 'doop-h7c-' + crypto.randomUUID();
        const quota = await failure(
          stageLegacy(input, quotaName, {
            async beforeWrite(count) {
              if (count === 1)
                throw new DOMException('Injected quota', 'QuotaExceededError');
            },
          }),
        );
        const aborted = await failure(
          stageLegacy(input, abortedName, {
            signal: abort.signal,
            async beforeWrite(count) {
              if (count === 1) abort.abort();
            },
          }),
        );
        const names = (await indexedDB.databases()).map(({ name }) => name);
        return {
          incomplete,
          collision,
          quota,
          aborted,
          failedStages:
            names.includes(quotaName) || names.includes(abortedName),
        };
      } finally {
        proceed();
        await inProgress;
      }
    },
    { base, task },
  );
  expect(result).toEqual({
    incomplete: 'incomplete',
    collision: 'incomplete',
    quota: 'QuotaExceededError',
    aborted: 'AbortError',
    failedStages: false,
  });
});
