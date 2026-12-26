import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { resolve, sep } from 'node:path';
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { build } from 'esbuild';
import { decodeRecoveryPortable } from '../portable-v3/codec';
import { metrics, mixedWorkspace } from '../portable-v3/fixture';
import type {} from './fixture-entry';

let lane: string;
let rollbackLane: string;
let rollbackAssets: Map<string, Buffer>;
const args = { stdio: 'pipe' as const };
const artifact = resolve('dist/doop-fallback/1.1.0');
const oldBuild = resolve('dist/h2c2d-history/compiled/browser');
const dbName = () => 'doop-h8a-' + randomUUID();
let server: Server;
let origin: string;
let manifest: {
  assets: Record<string, { sha256: string; bytes: number }>;
  buildId: string;
};
let assetBytes: Map<string, Buffer>;
let fixtureJs: string;

test.beforeAll(async () => {
  execFileSync(process.execPath, ['e2e/pinned-fallback/build.mjs'], args);
  manifest = JSON.parse(
    await readFile(resolve(artifact, 'manifest.json'), 'utf8'),
  );
  lane = '/recovery/1.1.0/' + manifest.buildId + '/';
  assetBytes = new Map(
    await Promise.all(
      Object.keys(manifest.assets).map(
        async (name) =>
          [
            name,
            await readFile(resolve(artifact, manifest.buildId, name)),
          ] as const,
      ),
    ),
  );
  const rollbackRoot = resolve('dist/doop-rollback/1.1.0-readonly');
  const rollback = JSON.parse(
    await readFile(resolve(rollbackRoot, 'manifest.json'), 'utf8').catch(
      () => 'null',
    ),
  ) as typeof manifest | null;
  if (rollback) {
    rollbackLane = '/rollback/' + rollback.buildId + '/';
    rollbackAssets = new Map(
      await Promise.all(
        Object.keys(rollback.assets).map(async (name) => {
          const bytes = await readFile(
            resolve(rollbackRoot, rollback.buildId, name),
          );
          if (
            createHash('sha256').update(bytes).digest('hex') !==
            rollback.assets[name].sha256
          )
            throw new Error(
              'Rollback manifest disagrees with the pinned asset',
            );
          return [name, bytes] as const;
        }),
      ),
    );
  }
  fixtureJs = (
    await build({
      bundle: true,
      write: false,
      platform: 'browser',
      entryPoints: ['e2e/pinned-fallback/fixture-entry.ts'],
    })
  ).outputFiles[0].text;
  const legacyHtml = await readFile(resolve(oldBuild, 'index.html'));
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', origin);
    const send = (
      status: number,
      content: string | Buffer,
      type = 'text/plain',
      cache = 'no-store',
    ) =>
      response
        .writeHead(status, { 'Content-Type': type, 'Cache-Control': cache })
        .end(content);
    const types: Record<string, string> = {
      js: 'text/javascript',
      css: 'text/css',
      html: 'text/html',
      woff2: 'font/woff2',
    };
    const assetLane = pathname.startsWith(lane)
      ? lane
      : rollbackLane && pathname.startsWith(rollbackLane)
        ? rollbackLane
        : null;
    if (assetLane) {
      const name = pathname.slice(assetLane.length) || 'index.html';
      const asset = (assetLane === lane ? assetBytes : rollbackAssets).get(
        name,
      );
      if (!asset) {
        send(404, 'Unpinned artifact');
        return;
      }
      send(
        200,
        asset,
        types[name.split('.').at(-1)!],
        'public, max-age=31536000, immutable',
      );
      return;
    }
    if (pathname.startsWith('/candidate')) {
      send(
        pathname.endsWith('.js') ? 404 : 503,
        'Candidate release unavailable',
      );
      return;
    }
    if (pathname === '/fixture') {
      send(
        200,
        '<!doctype html><meta name="doop-h7c" content="' +
          origin +
          '"><input type="file"><script src="/fixture.js"></script>',
        'text/html',
      );
      return;
    }
    if (pathname === '/fixture.js') {
      send(200, fixtureJs, 'text/javascript');
      return;
    }
    if (
      pathname === '/tasks' ||
      pathname === '/focus' ||
      pathname === '/overview'
    ) {
      send(200, legacyHtml, 'text/html');
      return;
    }
    const path = resolve(oldBuild, '.' + pathname);
    if (!path.startsWith(oldBuild + sep)) {
      send(404, 'Missing');
      return;
    }
    void readFile(path).then(
      (data) =>
        send(
          200,
          data,
          types[path.split('.').at(-1)!] ?? 'application/octet-stream',
        ),
      () => send(404, 'Missing'),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Expected loopback server');
  origin = 'http://127.0.0.1:' + address.port;
});
test.afterAll(async () => {
  server?.closeAllConnections();
  if (server)
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
});

async function fixture(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto(origin + '/fixture');
  return page;
}
const link = (name: string, language = 'en') =>
  origin + lane + '?db=' + name + '&lang=' + language;
const status = (page: Page) => page.getByRole('status');
const errors = (page: Page) => page.getByRole('alert');
const prepare = (page: Page) =>
  page.getByRole('button', { name: 'Prepare Backup v3' });
async function ready(page: Page, name: string) {
  await page.goto(link(name));
  await expect(status(page)).toHaveText(
    'Compatible workspace verified. Read-only mode.',
  );
}
async function getExport(page: Page) {
  await prepare(page).click();
  const download = page.getByRole('link', { name: 'Download Backup v3' });
  await expect(download).toBeVisible({ timeout: 45_000 });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    download.click(),
  ]);
  return file.path();
}
async function spy(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.defineProperty(window, '__fallbackAudit', { value: seen });
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) {
      seen.push(version === undefined ? 'open:existing' : 'open:versioned');
      return version === undefined
        ? open.call(this, name)
        : open.call(this, name, version);
    };
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      seen.push('tx:' + mode);
      if (mode !== 'readonly')
        throw new Error('Fallback attempted a write transaction');
      return transaction.call(this, stores, mode, options);
    };
    const remove = IDBFactory.prototype.deleteDatabase;
    IDBFactory.prototype.deleteDatabase = function (name) {
      seen.push('delete');
      return remove.call(this, name);
    };
    Storage.prototype.setItem = () => {
      seen.push('storage-write');
      throw Error('No storage writes allowed');
    };
  });
}
async function gateExport(page: Page) {
  await page.addInitScript(() => {
    const read = Blob.prototype.arrayBuffer;
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    Object.defineProperty(window, '__releaseFallback', { value: release });
    let once = true;
    Blob.prototype.arrayBuffer = async function () {
      if (once) {
        once = false;
        document.documentElement.dataset['validationPaused'] = 'true';
        await hold;
      }
      return read.call(this);
    };
  });
}
const paused = (page: Page) =>
  expect(page.locator('html')).toHaveAttribute(
    'data-validation-paused',
    'true',
  );
const releaseExport = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { __releaseFallback: () => void }
    ).__releaseFallback(),
  );

test('rebuild is byte-identical and agrees with the manifest', async () => {
  execFileSync(process.execPath, ['e2e/pinned-fallback/build.mjs'], args);
  const rebuilt = JSON.parse(
    await readFile(resolve(artifact, 'manifest.json'), 'utf8'),
  );
  expect(rebuilt).toEqual(manifest);
  for (const [name, first] of assetBytes) {
    const second = await readFile(resolve(artifact, manifest.buildId, name));
    expect(second.equals(first)).toBe(true);
    expect(createHash('sha256').update(second).digest('hex')).toBe(
      manifest.assets[name].sha256,
    );
    expect(second.byteLength).toBe(manifest.assets[name].bytes);
  }
});

test('a mismatched release bundle is refused by Subresource Integrity', async ({
  context,
  page,
}) => {
  const producer = await fixture(context);
  const name = dbName();
  await producer.evaluate((name) => window.pinnedFixture.seed(name), name);
  await page.route('**/recovery-*.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "document.querySelector('#status').textContent = 'wrong release'",
    }),
  );
  await page.goto(link(name));
  await expect(status(page)).toContainText(
    'Waiting for the pinned recovery code',
  );
  await expect(prepare(page)).toBeDisabled();
  await expect(page.locator('#summary')).toBeHidden();
});

test('fresh same-origin outage load exports exact records offline without storage writes', async ({
  context,
  page,
  request,
}) => {
  const producer = await fixture(context);
  const name = dbName();
  const sourceHash = await producer.evaluate(
    (name) => window.pinnedFixture.seed(name, 0, false, true),
    name,
  );
  const original = await producer.evaluate(
    (name) => window.pinnedFixture.inspectRaw(name),
    name,
  );
  expect((await request.get(origin + '/candidate')).status()).toBe(503);
  expect((await request.get(origin + '/candidate-main.js')).status()).toBe(404);
  await spy(page);
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await ready(page, name);
  expect(urls.length).toBeGreaterThan(2);
  expect(urls.every((url) => url.startsWith(origin + lane))).toBe(true);
  expect(
    await page.evaluate(
      () =>
        navigator.serviceWorker
          ?.getRegistrations()
          .then((rows) => rows.length) ?? 0,
    ),
  ).toBe(0);
  await context.setOffline(true);
  const file = await getExport(page);
  await context.setOffline(false);
  expect(
    createHash('sha256')
      .update(await readFile(file))
      .digest('hex'),
  ).toBe(sourceHash);
  const model = await decodeRecoveryPortable(
    new Blob([new Uint8Array(await readFile(file))]),
  );
  expect(model.base.tasks).toHaveLength(4);
  expect(model.extensions.focusEvidence.length).toBeGreaterThan(0);
  const testLane = await fixture(context);
  await testLane.locator('input').setInputFiles(file);
  expect(
    await testLane.evaluate(
      (name) => window.pinnedFixture.restoreFile(name),
      dbName(),
    ),
  ).toEqual({ identical: true, tasks: 4 });
  expect(
    await producer.evaluate(
      (name) => window.pinnedFixture.inspectRaw(name),
      name,
    ),
  ).toEqual(original);
  const audit = await page.evaluate(
    () => (window as unknown as { __fallbackAudit: string[] }).__fallbackAudit,
  );
  const other = await context.newPage();
  const separateOrigin = 'http://127.0.0.1:4398';
  await other.route(separateOrigin + lane + '**', (route) => {
    const path =
      new URL(route.request().url()).pathname.slice(lane.length) ||
      'index.html';
    const body = assetBytes.get(path);
    const type = path.endsWith('.js')
      ? 'text/javascript'
      : path.endsWith('.css')
        ? 'text/css'
        : 'text/html';
    return body ? route.fulfill({ body, contentType: type }) : route.abort();
  });
  await other.goto(separateOrigin + lane + '?db=' + name);
  await expect(errors(other)).toContainText('No existing workspace');
  expect(audit).toEqual([
    'open:existing',
    'tx:readonly',
    'open:existing',
    'tx:readonly',
    'tx:readonly',
  ]);
  expect(
    await page.evaluate(() =>
      Object.keys(window).filter((key) =>
        /^(pinnedFixture|doopFallback)/.test(key),
      ),
    ),
  ).toEqual([]);
});

test('H8-E rollback preserves native mixed v6 records, denies writes, and refuses future or incomplete authority', async ({
  context,
  page,
}) => {
  expect(rollbackLane).toMatch(/^[/]rollback[/][0-9a-f]{64}[/]$/);
  const producer = await fixture(context);
  const name = dbName();
  const hash = await producer.evaluate(
    (name) => window.pinnedFixture.seed(name, 0, false, true),
    name,
  );
  const before = await producer.evaluate(
    (name) => window.pinnedFixture.inspectRaw(name),
    name,
  );
  await spy(page);
  await page.goto(origin + rollbackLane + '?db=' + name + '&lang=en');
  await expect(status(page)).toContainText('Compatible workspace verified');
  const file = await getExport(page);
  expect(
    createHash('sha256')
      .update(await readFile(file))
      .digest('hex'),
  ).toBe(hash);
  const model = await decodeRecoveryPortable(
    new Blob([new Uint8Array(await readFile(file))]),
  );
  expect(metrics(model)).toEqual(metrics(mixedWorkspace()));
  await producer.locator('input').setInputFiles(file);
  expect(
    await producer.evaluate(
      (target) => window.pinnedFixture.restoreFile(target),
      dbName(),
    ),
  ).toEqual({ identical: true, tasks: 4 });
  expect(
    await producer.evaluate(
      (name) => window.pinnedFixture.inspectRaw(name),
      name,
    ),
  ).toEqual(before);
  for (const kind of ['future', 'missingMarker'] as const) {
    const invalid = dbName();
    await producer.evaluate(
      ({ kind, invalid }) => window.pinnedFixture[kind](invalid),
      { kind, invalid },
    );
    const original = await producer.evaluate(
      (db) => window.pinnedFixture.inspectRaw(db),
      invalid,
    );
    await page.goto(origin + rollbackLane + '?db=' + invalid);
    await expect(errors(page)).toContainText(
      kind === 'future' ? 'version is unsupported' : 'no verifiable committed',
    );
    await expect(prepare(page)).toBeDisabled();
    expect(
      await producer.evaluate(
        (db) => window.pinnedFixture.inspectRaw(db),
        invalid,
      ),
    ).toEqual(original);
  }
  expect(
    await page.evaluate(() =>
      (
        window as unknown as { __fallbackAudit: string[] }
      ).__fallbackAudit.every(
        (event) => event === 'open:existing' || event === 'tx:readonly',
      ),
    ),
  ).toBe(true);
});

test('large packed candidate remains exportable and Arabic keyboard layout works', async ({
  context,
  page,
}) => {
  const producer = await fixture(context);
  const name = dbName();
  await producer.evaluate(
    (name) => window.pinnedFixture.seed(name, 4600, true),
    name,
  );
  await page.setViewportSize({ width: 320, height: 700 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(link(name, 'ar'));
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('#tasks')).toHaveText(
    new Intl.NumberFormat('ar').format(4604),
  );
  await expect(page.locator('#prepare')).toBeEnabled();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await page.locator('#prepare').focus();
  await page.keyboard.press('Enter');
  const download = page.locator('#download');
  await expect(download).toBeVisible({ timeout: 45_000 });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    download.click(),
  ]);
  const model = await decodeRecoveryPortable(
    new Blob([new Uint8Array(await readFile(await file.path()))]),
  );
  expect(model.base.tasks).toHaveLength(4604);
  expect(
    model.base.tasks.find((task) => task.id === 'synthetic-4599')?.title.length,
  ).toBeGreaterThan(2100);
});

test('missing, future, incompatible, incomplete and corrupt workspaces fail closed', async ({
  context,
  page,
}) => {
  const producer = await fixture(context);
  const missing = dbName();
  await page.goto(link(missing));
  await expect(errors(page)).toContainText('No existing workspace');
  expect(
    await producer.evaluate(
      async (name) =>
        (await indexedDB.databases()).some((db) => db.name === name),
      missing,
    ),
  ).toBe(false);
  for (const kind of [
    'future',
    'layout',
    'missingMarker',
    'marker',
    'record',
    'owner',
    'receipt',
  ] as const) {
    const name = dbName();
    await producer.evaluate(
      async ({ name, kind }) => {
        const f = window.pinnedFixture;
        if (kind === 'future' || kind === 'missingMarker') {
          await f[kind](name);
          return;
        }
        if (kind !== 'layout') await f.seed(name);
        await f.fault(name, kind);
      },
      { kind, name },
    );
    const before = await producer.evaluate(
      (name) => window.pinnedFixture.inspectRaw(name),
      name,
    );
    await page.goto(link(name));
    const expected = {
      future: 'version is unsupported',
      layout: 'layout is unsupported',
      missingMarker: 'no verifiable committed',
      marker: 'no verifiable committed',
      record: 'records could not be verified',
      owner: 'unsupported or unresolved',
      receipt: 'unsupported or unresolved',
    };
    await expect(errors(page)).toContainText(expected[kind]);
    await expect(prepare(page)).toBeDisabled();
    await expect(page.locator('#summary')).toBeHidden();
    expect(
      await producer.evaluate(
        (name) => window.pinnedFixture.inspectRaw(name),
        name,
      ),
    ).toEqual(before);
  }
});

test('browser storage denial and injected quota failure leave no export', async ({
  context,
  page,
}) => {
  const producer = await fixture(context);
  const name = dbName();
  await producer.evaluate((name) => window.pinnedFixture.seed(name), name);
  const original = await producer.evaluate(
    (name) => window.pinnedFixture.inspectRaw(name),
    name,
  );
  const denied = await context.newPage();
  await denied.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('Denied', 'SecurityError');
    };
  });
  await denied.goto(link(name));
  await expect(errors(denied)).toContainText('storage is unavailable');
  await page.addInitScript(() => {
    const getAll = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (...args) {
      if (document.documentElement.dataset['quota'])
        throw new DOMException('Injected quota pressure', 'QuotaExceededError');
      return getAll.apply(this, args);
    };
  });
  await ready(page, name);
  await page.evaluate(() => {
    document.documentElement.dataset['quota'] = 'true';
  });
  await prepare(page).click();
  await expect(errors(page)).toContainText('backup could not be prepared');
  await expect(page.locator('#download')).toBeHidden();
  expect(
    await producer.evaluate(
      (name) => window.pinnedFixture.inspectRaw(name),
      name,
    ),
  ).toEqual(original);
});

for (const outcome of ['edit', 'reset', 'versionchange', 'cancel'] as const) {
  test('export admission under ' + outcome, async ({ context, page }) => {
    const peer = await fixture(context);
    const name = dbName();
    await peer.evaluate((name) => window.pinnedFixture.seed(name), name);
    await gateExport(page);
    await ready(page, name);
    await prepare(page).click();
    await paused(page);
    await expect(prepare(page)).toBeDisabled();
    if (outcome === 'cancel')
      await page.getByRole('button', { name: 'Cancel export' }).click();
    else if (outcome === 'versionchange') {
      await peer.evaluate(
        (name) => window.pinnedFixture.requestUpgrade(name, 7, 'upgrade'),
        name,
      );
      await expect(peer.locator('html')).toHaveAttribute(
        'data-upgrade',
        'committed',
      );
    } else
      await peer.evaluate(
        ({ name, outcome }) =>
          window.pinnedFixture.change(name, outcome === 'reset'),
        { name, outcome },
      );
    await releaseExport(page);
    if (outcome === 'cancel')
      await expect(status(page)).toContainText('Export cancelled');
    else await expect(errors(page)).toContainText('workspace changed');
    await expect(page.locator('#download')).toBeHidden();
    if (outcome === 'edit' || outcome === 'reset') {
      await page.getByRole('button', { name: 'Check again' }).click();
      await expect(status(page)).toContainText('Compatible workspace');
      expect(await getExport(page)).toBeTruthy();
    }
  });
}

test('connection closure during validation prevents a download', async ({
  context,
  page,
}) => {
  const producer = await fixture(context);
  const name = dbName();
  await producer.evaluate((name) => window.pinnedFixture.seed(name), name);
  await gateExport(page);
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    let current: IDBDatabase | undefined;
    Object.defineProperty(window, '__closeFallback', {
      value: () => current?.close(),
    });
    IDBFactory.prototype.open = function (name, version) {
      const request =
        version === undefined
          ? open.call(this, name)
          : open.call(this, name, version);
      request.addEventListener('success', () => {
        current = request.result;
      });
      return request;
    };
  });
  await ready(page, name);
  await prepare(page).click();
  await paused(page);
  await page.evaluate(() =>
    (window as unknown as { __closeFallback: () => void }).__closeFallback(),
  );
  await releaseExport(page);
  await expect(errors(page)).toContainText('backup could not be prepared');
  await expect(page.locator('#download')).toBeHidden();
});

test('an opening queued behind an upgrade reports a bounded busy state', async ({
  context,
  page,
}) => {
  const blocker = await fixture(context);
  const upgrader = await fixture(context);
  const name = dbName();
  await blocker.evaluate(async (name) => {
    await window.pinnedFixture.seed(name);
    await window.pinnedFixture.hold(name);
  }, name);
  await upgrader.evaluate(
    (name) => window.pinnedFixture.requestUpgrade(name, 7, 'upgrade'),
    name,
  );
  await expect(upgrader.locator('html')).toHaveAttribute(
    'data-upgrade',
    'blocked',
  );
  await page.goto(link(name));
  await expect(errors(page)).toContainText('Storage is busy', {
    timeout: 12_000,
  });
  await expect(prepare(page)).toBeDisabled();
  await blocker.evaluate(() => window.pinnedFixture.release());
  await expect(upgrader.locator('html')).toHaveAttribute(
    'data-upgrade',
    'committed',
  );
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(errors(page)).toContainText('version is unsupported');
});

async function oldClient(page: Page, keepOpen: boolean) {
  await page.addInitScript((keepOpen) => {
    const events: string[] = [];
    Object.defineProperty(window, '__historical', { value: events });
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) {
      const request = open.call(this, name, version);
      if (name === 'doop-workspace') {
        request.addEventListener('error', () =>
          events.push(request.error?.name ?? 'error'),
        );
        request.addEventListener('success', () => {
          const db = request.result;
          events.push('open:' + db.version);
          if (keepOpen) {
            const listen = db.addEventListener.bind(db);
            db.addEventListener = ((
              type: string,
              listener: EventListenerOrEventListenerObject,
              options?: AddEventListenerOptions,
            ) => {
              if (type !== 'versionchange') listen(type, listener, options);
            }) as typeof db.addEventListener;
          }
        });
      }
      return request;
    };
  }, keepOpen);
  await page.goto(origin + '/tasks');
}
test('real v5 client blocks the disposable transpose and cannot restart after committed v6', async ({
  context,
  page,
}) => {
  const old = await context.newPage();
  await oldClient(old, true);
  await expect(old.getByRole('button', { name: 'Add task' })).toBeEnabled();
  await old.getByRole('button', { name: 'Add task' }).click();
  await old.getByLabel('Task title').fill('Historical task survives');
  await old.getByRole('button', { name: 'Save task' }).click();
  await expect(
    old.getByText('Historical task survives', { exact: true }),
  ).toBeVisible();
  await page.goto(origin + lane);
  await expect(errors(page)).toContainText('version is unsupported');
  const runner = await fixture(context);
  await runner.evaluate(() => window.pinnedFixture.transposeLegacy());
  await expect(runner.locator('html')).toHaveAttribute(
    'data-transpose',
    'blocked',
  );
  await old.close();
  await expect(runner.locator('html')).toHaveAttribute(
    'data-transpose',
    'committed',
  );
  await ready(page, 'doop-workspace');
  const file = await getExport(page);
  const backup = await decodeRecoveryPortable(
    new Blob([new Uint8Array(await readFile(file))]),
  );
  expect(backup.base.tasks.map((task) => task.title)).toEqual([
    'Historical task survives',
  ]);
  const restarted = await context.newPage();
  await oldClient(restarted, false);
  await expect
    .poll(() =>
      restarted.evaluate(
        () => (window as unknown as { __historical: string[] }).__historical,
      ),
    )
    .toContain('VersionError');
});

test('a pending legacy Focus session blocks transposition and survives fallback refusal', async ({
  context,
  page,
}, info) => {
  const old = await context.newPage();
  await old.goto(origin + '/focus');
  await old.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(
    old.getByRole('button', { name: 'Pause', exact: true }),
  ).toBeVisible();
  const runner = await fixture(context);
  const original = await runner.evaluate(() =>
    window.pinnedFixture.inspectRaw('doop-workspace'),
  );
  await old.close();
  const phases: string[] = [];
  runner.on('console', (message) => {
    if (message.text().startsWith('Legacy transpose '))
      phases.push(message.text());
  });
  try {
    await runner.evaluate(() => window.pinnedFixture.transposeLegacy());
    await expect(runner.locator('html')).toHaveAttribute(
      'data-transpose',
      'aborted',
    );
  } finally {
    await info.attach('legacy-transpose-phases', {
      body: phases.join('\n'),
      contentType: 'text/plain',
    });
  }
  await page.goto(origin + lane);
  await expect(errors(page)).toContainText('version is unsupported');
  expect(
    await runner.evaluate(() =>
      window.pinnedFixture.inspectRaw('doop-workspace'),
    ),
  ).toEqual(original);
});

test('above-cap candidate export matches the qualified oversized conversion', async ({
  context,
  page,
}, info) => {
  test.skip(
    info.project.name !== 'chromium',
    'Separate oversized artifact benchmark uses Chromium',
  );
  const legacy = resolve('dist/h8b-fixtures/genuine-v2.json');
  test.skip(
    !existsSync(legacy),
    'Capture the genuine historical export with the H8-B harness',
  );
  test.setTimeout(180_000);
  const producer = await fixture(context);
  await producer.locator('input').setInputFiles(legacy);
  const name = dbName();
  const expected = await producer.evaluate(
    (name) => window.pinnedFixture.seedOversized(name),
    name,
  );
  await ready(page, name);
  const file = await getExport(page);
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  expect((await stat(file)).size).toBe(expected.size);
  expect(expected.size).toBeGreaterThan(64 * 1024 * 1024);
  expect(digest.digest('hex')).toBe(expected.hash);
  expect(
    (await producer.evaluate(async () => indexedDB.databases())).some((row) =>
      row.name?.startsWith('doop-h7c-'),
    ),
  ).toBe(false);
});

test('Chromium startup crash leaves the pinned fallback on the legacy version barrier', async ({
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium',
    'Browser process termination uses Chromium CDP',
  );
  const profile = info.outputPath('startup-profile');
  let browser = await chromium.launchPersistentContext(profile);
  try {
    const historical = await browser.newPage();
    await oldClient(historical, false);
    await expect(
      historical.getByRole('button', { name: 'Add task' }),
    ).toBeEnabled();
    const runner = await fixture(browser);
    const before = await runner.evaluate(() =>
      window.pinnedFixture.inspectRaw('doop-workspace'),
    );
    await historical.close();
    await runner.evaluate(() => window.pinnedFixture.transposeLegacy(true));
    await expect(runner.locator('html')).toHaveAttribute(
      'data-transpose',
      'staged',
    );
    const closed = browser.waitForEvent('close', { timeout: 15_000 });
    const cdp = await browser.newCDPSession(runner);
    await cdp.send('Browser.crash').catch(() => undefined);
    await closed;
    browser = await chromium.launchPersistentContext(profile);
    const recovery = await browser.newPage();
    await recovery.goto(origin + lane);
    await expect(errors(recovery)).toContainText('version is unsupported');
    await expect(prepare(recovery)).toBeDisabled();
    const probe = await fixture(browser);
    expect(
      await probe.evaluate(() =>
        window.pinnedFixture.inspectRaw('doop-workspace'),
      ),
    ).toEqual(before);
  } finally {
    await browser.close().catch(() => undefined);
  }
});

test('Chromium process termination during export preserves the committed workspace', async ({
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium',
    'Browser process termination uses Chromium CDP',
  );
  const profile = info.outputPath('disposable-profile');
  const name = dbName();
  let browser = await chromium.launchPersistentContext(profile);
  try {
    const producer = await fixture(browser);
    await producer.evaluate((name) => window.pinnedFixture.seed(name), name);
    const before = await producer.evaluate(
      (name) => window.pinnedFixture.inspectRaw(name),
      name,
    );
    const page = await browser.newPage();
    await gateExport(page);
    await ready(page, name);
    await prepare(page).click();
    await paused(page);
    const closed = browser.waitForEvent('close', { timeout: 15_000 });
    const cdp = await browser.newCDPSession(page);
    await cdp.send('Browser.crash').catch(() => undefined);
    await closed;
    browser = await chromium.launchPersistentContext(profile);
    const reopened = await browser.newPage();
    await ready(reopened, name);
    expect(await getExport(reopened)).toBeTruthy();
    const probe = await fixture(browser);
    expect(
      await probe.evaluate(
        (name) => window.pinnedFixture.inspectRaw(name),
        name,
      ),
    ).toEqual(before);
  } finally {
    await browser.close().catch(() => undefined);
  }
});
