import { createServer, type Server } from 'node:http';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import type {} from './browser-entry';

let server: Server;
let origin: string;

test.beforeAll(async () => {
  const [script] = (
    await build({
      entryPoints: [resolve('e2e/protected-replace/browser-entry.ts')],
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'iife',
    })
  ).outputFiles;
  server = createServer((request, response) => {
    if (request.url === '/api-probe') {
      response
        .writeHead(200, { 'Content-Type': 'text/html' })
        .end('<!doctype html><title>Storage API probe</title>');
      return;
    }
    if (request.url === '/harness.js') {
      response
        .writeHead(200, { 'Content-Type': 'text/javascript' })
        .end(script.text);
      return;
    }
    const marker =
      request.url === '/'
        ? '<meta name="doop-h2c2" content="' + origin + '">'
        : '';
    response
      .writeHead(200, { 'Content-Type': 'text/html' })
      .end(
        '<!doctype html><html lang="en">' +
          marker +
          '<button type="button">Save safety file</button><output aria-live="polite"></output>' +
          '<script src="/harness.js"></script></html>',
      );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Expected a loopback port');
  origin = 'http://127.0.0.1:' + address.port;
});

test('probes secure-context file APIs independently of Doop and its test harness', async ({
  page,
}, testInfo) => {
  await page.goto(origin + '/api-probe');
  const result = await page.evaluate(async () => {
    const browser = globalThis as typeof globalThis & {
      showSaveFilePicker?: unknown;
    };
    let opfs = 'absent';
    if (typeof navigator.storage?.getDirectory === 'function') {
      try {
        await navigator.storage.getDirectory();
        opfs = 'opened';
      } catch (error) {
        opfs = error instanceof DOMException ? error.name : 'unexpected-error';
      }
    }
    return {
      secureContext: globalThis.isSecureContext,
      picker: typeof browser.showSaveFilePicker === 'function',
      userActivationApi:
        typeof navigator.userActivation?.isActive === 'boolean',
      opfs,
      databases: (await indexedDB.databases()).length,
    };
  });
  const json = JSON.stringify(result);
  await testInfo.attach('native-capabilities.json', {
    body: json,
    contentType: 'application/json',
  });
  console.log(testInfo.project.name + ' native capability probe ' + json);
  expect(result.secureContext).toBe(true);
  expect(result.databases).toBe(0);
});

test.afterAll(async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

test('binds verified bytes from a click and fences a peer draft without a notification', async ({
  page,
  context,
}) => {
  const name = 'doop-h2c2-' + randomUUID();
  await page.goto(origin);
  await page.evaluate(async (name) => {
    window.prototypeWorkspace = await window.protectedReplaceTest.open(name);
  }, name);
  const peer = await context.newPage();
  await peer.goto(origin);
  const stale = await peer.evaluate(async (name) => {
    window.prototypeWorkspace = await window.protectedReplaceTest.open(name);
    return (await window.prototypeWorkspace.view()).stamp;
  }, name);
  await page.evaluate(async () => {
    const kit = window.protectedReplaceTest;
    const workspace = window.prototypeWorkspace;
    const plan = await workspace.prepare(kit.inputFile(kit.backupFixture(), 1));
    const button = document.querySelector('button');
    const output = document.querySelector('output');
    if (!button || !output) throw new Error('fixture not rendered');
    let stage = 'picker';
    // The OS picker is replaced by a real disposable OPFS handle. The trusted
    // click, writable stream, close and readback execute in the browser.
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => {
        if (!navigator.userActivation.isActive)
          throw new Error('missing-click-activation');
        stage = 'getDirectory';
        const directory = await navigator.storage.getDirectory();
        stage = 'getFileHandle';
        const file = await directory.getFileHandle('synthetic-safety.json', {
          create: true,
        });
        return {
          async createWritable() {
            stage = 'createWritable';
            const writer = await file.createWritable();
            return {
              async write(blob: Blob) {
                stage = 'write';
                await writer.write(blob);
              },
              async close() {
                stage = 'close';
                await writer.close();
              },
              abort: () => writer.abort(),
            };
          },
          getFile: () => {
            stage = 'getFile';
            return file.getFile();
          },
        };
      },
    });
    button.addEventListener(
      'click',
      () => {
        void workspace
          .verifySafetyFile(plan, kit.browserPicker)
          .then(() => {
            stage = 'replace';
            return workspace.replace(plan);
          })
          .then((result) => {
            output.textContent = result;
          })
          .catch((error: unknown) => {
            output.textContent = stage + ': ' + String(error);
          });
      },
      { once: true },
    );
  });
  await page.getByRole('button', { name: 'Save safety file' }).click();
  await expect(page.locator('output')).toHaveText('committed');

  await peer.reload();
  const result = await peer.evaluate(
    async ({ name, stale }) => {
      const kit = window.protectedReplaceTest;
      const workspace = await kit.open(name);
      try {
        await workspace.edit(
          stale,
          'tasks',
          kit.backupFixture('stale').tasks[0],
        );
        return { error: '', tasks: [] };
      } catch (error) {
        const view = await workspace.view();
        return {
          error: String(error),
          tasks: view.tasks.map((task) => task.id),
          generation: view.stamp.generation,
        };
      } finally {
        workspace.close();
      }
    },
    { name, stale },
  );
  expect(result).toEqual({
    error: 'Error: stale-write',
    tasks: ['import-task'],
    generation: 1,
  });
});

test('reconciles a lost commit after the initiating tab closes and notifies the watching peer', async ({
  page,
  context,
}) => {
  const name = 'doop-h2c2-' + randomUUID();
  await page.goto(origin);
  const operation = await page.evaluate(async (name) => {
    const kit = window.protectedReplaceTest;
    const workspace = await kit.open(name, (point) => {
      if (point === 'after-commit') throw new Error('test response loss');
    });
    const plan = await workspace.prepare(kit.inputFile());
    await workspace.verifySafetyFile(plan, kit.mockFile().picker);
    return { id: plan.id, outcome: await workspace.replace(plan) };
  }, name);
  expect(operation.outcome).toBe('unknown');
  await page.close();

  const watcher = await context.newPage();
  await watcher.goto(origin);
  await watcher.evaluate(async (name) => {
    window.prototypeWorkspace = await window.protectedReplaceTest.open(name);
    window.prototypeWorkspace.onCommit((generation) => {
      window.prototypeNotification = generation;
    });
  }, name);
  const recovery = await context.newPage();
  await recovery.goto(origin);
  const recovered = await recovery.evaluate(
    async ({ name, id }) => {
      const kit = window.protectedReplaceTest;
      const workspace = await kit.open(name);
      let pending = '';
      try {
        await workspace.prepare(kit.inputFile());
      } catch (error) {
        pending = String(error);
      }
      const outcome = await workspace.reconcile(id);
      const plan = await workspace.prepare(kit.inputFile(), id);
      const retry = await workspace.replace(plan);
      const view = await workspace.view();
      workspace.close();
      return { pending, outcome, retry, generation: view.stamp.generation };
    },
    { name, id: operation.id },
  );
  expect(recovered).toEqual({
    pending: 'Error: restore-pending',
    outcome: 'committed',
    retry: 'committed',
    generation: 1,
  });
  await expect
    .poll(() => watcher.evaluate(() => window.prototypeNotification))
    .toBe(1);
});

test('rejects non-harness storage and fails closed without the save picker', async ({
  page,
}) => {
  await page.goto(origin + '/no-marker');
  const wrongOrigin = await page.evaluate(async () => {
    const kit = window.protectedReplaceTest;
    try {
      await kit.open(kit.disposableName());
      return 'opened';
    } catch (error) {
      return String(error);
    }
  });
  expect(wrongOrigin).toBe('Error: unexpected-storage-origin');
  await page.goto(origin);
  const result = await page.evaluate(async () => {
    const kit = window.protectedReplaceTest;
    const name = kit.disposableName();
    const workspace = await kit.open(name);
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: undefined,
    });
    const plan = await workspace.prepare(kit.inputFile());
    const errors: string[] = [];
    for (const action of [
      () => workspace.verifySafetyFile(plan, kit.browserPicker),
      () => workspace.replace(plan),
    ]) {
      try {
        await action();
      } catch (error) {
        errors.push(String(error));
      }
    }
    const databases = await indexedDB.databases();
    workspace.close();
    return { errors, databases };
  });
  expect(result.errors).toEqual([
    'Error: save-picker-unavailable',
    'Error: safety-file-not-verified',
  ]);
  expect(result.databases).toEqual([
    { name: expect.stringMatching(/^doop-h2c2-/), version: 5 },
  ]);
});

test('checks an interrupted claim after reload and rolls back a native IndexedDB transaction', async ({
  page,
}) => {
  const name = 'doop-h2c2-' + randomUUID();
  await page.goto(origin);
  const operation = await page.evaluate(async (name) => {
    const kit = window.protectedReplaceTest;
    const workspace = await kit.open(name, (point) => {
      if (point === 'after-claim')
        throw new Error('page interrupted before commit');
    });
    const original = kit.backupFixture('original');
    await workspace.edit(
      (await workspace.view()).stamp,
      'tasks',
      original.tasks[0],
    );
    const plan = await workspace.prepare(kit.inputFile());
    await workspace.verifySafetyFile(plan, kit.mockFile().picker);
    const outcome = await workspace.replace(plan);
    return { id: plan.id, outcome };
  }, name);
  expect(operation.outcome).toBe('unknown');
  await page.reload();
  const restored = await page.evaluate(
    async ({ name, id }) => {
      const kit = window.protectedReplaceTest;
      const workspace = await kit.open(name, (point) => {
        if (point === 'before-receipt')
          throw new DOMException('abort before receipt', 'AbortError');
      });
      const reconciliation = await workspace.reconcile(id);
      const before = await workspace.view();
      const plan = await workspace.prepare(kit.inputFile(), id);
      await workspace.verifySafetyFile(plan, kit.mockFile().picker);
      const retry = await workspace.replace(plan);
      const after = await workspace.view();
      workspace.close();
      return {
        reconciliation,
        retry,
        unchanged: JSON.stringify(before) === JSON.stringify(after),
        generation: after.stamp.generation,
      };
    },
    { name, id: operation.id },
  );
  expect(restored).toEqual({
    reconciliation: 'aborted',
    retry: 'aborted',
    unchanged: true,
    generation: 0,
  });
});
