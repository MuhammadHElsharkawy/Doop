import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, test } from '@playwright/test';
import { origin } from './native-workspace';
import type {} from './entry';

test('dedicated worker stages and converts the genuine oversized legacy file', async ({
  page,
}, info) => {
  const input = resolve('dist/h8b-fixtures/genuine-v2.json');
  test.skip(!existsSync(input), 'Run the historical exporter capture first');
  test.setTimeout(240_000);
  const [app, worker] = await Promise.all([
    build({
      bundle: true,
      platform: 'browser',
      write: false,
      entryPoints: ['e2e/portable-v3/entry.ts'],
    }),
    build({
      bundle: true,
      platform: 'browser',
      write: false,
      stdin: {
        resolveDir: resolve('e2e/portable-v3'),
        contents: `
          import { convertOversizedLegacy } from './legacy-conversion';
          self.addEventListener('message', async ({ data }) => {
            try {
              const file = await convertOversizedLegacy(data.file, data.workspace);
              self.postMessage({ file });
            } catch (error) {
              self.postMessage({ error: String(error) });
            }
          }, { once: true });
        `,
      },
    }),
  ]);
  await page.route(origin + '/h8b-recovery-worker.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: worker.outputFiles[0].text,
    }),
  );
  await page.route(origin + '/worker-fixture', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><meta name="doop-h8a" content="' +
        origin +
        '"><input type="file">',
    }),
  );
  await page.goto(origin + '/worker-fixture');
  await page.locator('input').setInputFiles(input);
  await page.addScriptTag({ content: app.outputFiles[0].text });
  const result = await page.evaluate(async () => {
    const { mixedWorkspace, openFixture } = window.doopH8a;
    const workspace = mixedWorkspace().workspace;
    const input = document.querySelector<HTMLInputElement>('input')!.files![0];
    const started = performance.now();
    const worker = new Worker('/h8b-recovery-worker.js');
    let file: Blob;
    try {
      file = await new Promise((resolve, reject) => {
        worker.onmessage = ({
          data,
        }: MessageEvent<{ file?: Blob; error?: string }>) => {
          if (data.file) resolve(data.file);
          else reject(new Error(data.error ?? 'Missing worker output'));
        };
        worker.onerror = (event) => reject(new Error(event.message));
        worker.postMessage({ file: input, workspace });
      });
    } finally {
      worker.terminate();
    }
    const workerMs = Math.round(performance.now() - started);
    const target = await openFixture('doop-h8a-' + crypto.randomUUID());
    await target.recover(file, null, undefined, undefined, 'recovery');
    const { model } = await target.snapshot();
    target.close();
    return {
      workerMs,
      taskCount: model.base.tasks.length,
      titlesExact: model.base.tasks.every((task) => {
        const prefix = 'Task ' + task.id.slice('h7b-task-'.length) + ' ';
        return task.title === prefix + 'a'.repeat(1024 * 1024 - prefix.length);
      }),
      sourceBytes: input.size,
      outputBytes: file.size,
      stageDeleted: !(await indexedDB.databases()).some((row) =>
        row.name?.startsWith('doop-h7c-'),
      ),
    };
  });
  await info.attach('worker-observation', {
    body: JSON.stringify(result),
    contentType: 'application/json',
  });
  expect(result).toMatchObject({
    taskCount: 64,
    titlesExact: true,
    sourceBytes: 67_123_436,
    stageDeleted: true,
  });
  expect(result.outputBytes).toBeGreaterThan(result.sourceBytes);
});
