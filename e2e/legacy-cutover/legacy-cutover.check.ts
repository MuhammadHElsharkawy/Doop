import { createServer, type Server } from 'node:http';
import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { build } from 'esbuild';
import { chromium, expect, test, type Page } from '@playwright/test';
import {
  decodeBackupFile,
  maxBackupBytes,
} from '../../src/app/core/persistence/backup';
import { registerPreparedScenarios } from './prepared-scenarios';
import { openSettings } from '../shell-actions';
import type {} from '../read-only-recovery/entry';
import type { Fault } from './browser-entry';

let server: Server;
let origin: string;
let rollbackBase = '';
const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

test.beforeAll(async () => {
  const root = resolve('dist/h2c2d-history/compiled/browser');
  const index = await readFile(resolve(root, 'index.html'));
  const rollback = await readFile(
    resolve('dist/doop-rollback/1.0.0-readonly/manifest.json'),
    'utf8',
  ).catch(() => null);
  if (rollback) {
    const { buildId } = JSON.parse(rollback);
    if (!/^[0-9a-f]{64}$/.test(buildId))
      throw new Error('Invalid rollback build identity');
    rollbackBase = '/rollback/' + buildId + '/';
  }
  const scripts = new Map(
    await Promise.all(
      ['cutover', 'rehearsal', 'fallback', 'focus-handoff'].map(
        async (entry) => {
          const [script] = (
            await build({
              entryPoints: [
                resolve('e2e/legacy-cutover/' + entry + '-entry.ts'),
              ],
              bundle: true,
              write: false,
              platform: 'browser',
              format: 'iife',
            })
          ).outputFiles;
          return ['/__' + entry, script.text] as const;
        },
      ),
    ),
  );
  server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    const url = request.url;
    if (request.headers.host !== new URL(origin).host || !url) {
      response.writeHead(400).end();
      return;
    }
    const entry =
      url === '/__focus-participation' || url === '/__prepared'
        ? '/__focus-handoff'
        : url;
    if (scripts.has(entry)) {
      const body =
        url === '/__fallback'
          ? '<main><h1>Doop recovery</h1><p id="fallback-status" role="status"></p><p id="workspace-summary"></p><button id="retry-storage">Retry storage</button><button id="export-recovery" disabled>Download verified v2 copy</button></main>'
          : url === '/__rehearsal'
            ? '<main><h1>Doop migration rehearsal</h1><p id="rollout-status" role="status"></p></main>'
            : url === '/__prepared'
              ? '<main><h1>Prepared-client rehearsal</h1><p id="admission-status" role="status">Checking workspace</p></main>'
              : '';
      response
        .writeHead(200, { 'Content-Type': 'text/html' })
        .end(
          '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="doop-h2c2d" content="' +
            origin +
            '"><title>Disposable Doop cutover</title>' +
            body +
            '<script defer src="' +
            entry +
            '.js"></script></html>',
        );
      return;
    }
    const pinned =
      '/pinned/6143874f566395b008ec9adec0a7f6402ac83539edab3e121e7f8500a786183e/';
    if (url === '/candidate-unavailable') {
      response.writeHead(503).end('Candidate release unavailable');
      return;
    }
    const artifact = url.startsWith(pinned)
      ? pinned
      : rollbackBase && url.startsWith(rollbackBase)
        ? rollbackBase
        : null;
    if (artifact) {
      const name =
        new URL(url, origin).pathname.slice(artifact.length) || 'index.html';
      if (!/^(?:index[.]html|recovery-[0-9a-f]+[.](?:js|css))$/.test(name)) {
        response.writeHead(404).end();
        return;
      }
      const root = resolve(
        artifact === pinned
          ? 'dist/doop-fallback/1.0.0'
          : 'dist/doop-rollback/1.0.0-readonly',
        artifact.split('/')[2],
      );
      void readFile(resolve(root, name)).then(
        (bytes) =>
          response
            .writeHead(200, {
              'Content-Type': types[extname(name)] ?? 'text/css',
              'Cache-Control': 'public, max-age=31536000, immutable',
            })
            .end(bytes),
        () => response.writeHead(404).end(),
      );
      return;
    }
    const script = url.endsWith('.js')
      ? scripts.get(
          url === '/__prepared.js' ? '/__focus-handoff' : url.slice(0, -3),
        )
      : undefined;
    if (script) {
      response.writeHead(200, { 'Content-Type': types['.js'] }).end(script);
      return;
    }
    if (
      url === '/' ||
      url === '/tasks' ||
      url === '/overview' ||
      url === '/focus'
    ) {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end(index);
      return;
    }
    const path = resolve(root, '.' + new URL(url, origin).pathname);
    if (!path.startsWith(root + sep)) {
      response.writeHead(404).end();
      return;
    }
    void readFile(path).then(
      (file) =>
        response
          .writeHead(200, {
            'Content-Type': types[extname(path)] ?? 'application/octet-stream',
          })
          .end(file),
      () => response.writeHead(404).end(),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Expected loopback TCP listener');
  origin = 'http://127.0.0.1:' + address.port;
});

test.afterAll(async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

async function observeLegacy(page: Page, ignoreVersionChange = false) {
  await page.addInitScript((ignore) => {
    window.doopLegacyEvents = [];
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) {
      const request = open.call(this, name, version);
      if (name !== 'doop-workspace') return request;
      window.doopLegacyEvents.push('open:' + version);
      request.addEventListener('error', () => {
        window.doopLegacyEvents.push(request.error?.name ?? 'unknown');
      });
      request.addEventListener('success', () => {
        const db = request.result;
        window.doopLegacyEvents.push('opened:' + db.version);
        const listen = db.addEventListener.bind(db);
        listen('versionchange', (event: IDBVersionChangeEvent) => {
          window.doopLegacyEvents.push(
            'versionchange:' + event.oldVersion + ':' + event.newVersion,
          );
        });
        if (ignore) {
          db.addEventListener = ((
            type: string,
            listener: EventListenerOrEventListenerObject,
            options?: boolean | AddEventListenerOptions,
          ) => {
            if (type !== 'versionchange') listen(type, listener, options);
          }) as typeof db.addEventListener;
        }
        const close = db.close.bind(db);
        db.close = () => {
          window.doopLegacyEvents.push('closed:' + db.version);
          close();
        };
      });
      return request;
    };
  }, ignoreVersionChange);
}

async function openLegacy(page: Page, ignoreVersionChange = false) {
  await observeLegacy(page, ignoreVersionChange);
  await page.goto(origin + '/tasks');
  await expect(page.getByRole('button', { name: 'Add task' })).toBeEnabled();
  expect(await events(page)).toContain('opened:5');
}

async function createLegacyTask(page: Page, title: string) {
  await page.getByRole('button', { name: 'Add task' }).click();
  const editor = page.getByRole('dialog', { name: 'Add task' });
  await editor.getByLabel('Task title').fill(title);
  await editor.getByRole('button', { name: 'Save task' }).click();
  await expect(editor).toBeHidden();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
}

const events = (page: Page) => page.evaluate(() => window.doopLegacyEvents);
const phase = (page: Page) => page.evaluate(() => window.doopCutover.phase);
const expectPhase = (page: Page, value: string) =>
  expect
    .poll(() => phase(page), {
      message: 'cutover phase ' + value,
    })
    .toBe(value);
async function openProbe(page: Page) {
  await page.goto(origin + '/__cutover');
  await page.waitForFunction(() => !!window.doopCutover);
}
const prepare = (page: Page) =>
  page.evaluate(() => window.doopCutover.prepare());
const start = (page: Page, fault: Fault = 'none') =>
  page.evaluate((fault) => {
    void window.doopCutover.begin(fault);
  }, fault);
const snapshot = (page: Page) =>
  page.evaluate(() => window.doopCutover.snapshot());

async function handoffPage(page: Page) {
  await page.goto(origin + '/__focus-handoff');
  await page.waitForFunction(() => !!window.doopFocusHandoff);
  return page;
}

async function participationPage(page: Page) {
  await page.goto(origin + '/__focus-participation');
  await page.waitForFunction(() => !!window.doopFocusHandoff);
  return page;
}

test('participation browser termination rolls back staged completion and keeps durable intent', async ({
  browserName,
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Uses Chromium process termination');
  const profile = testInfo.outputPath('participation-staged-profile');
  let context = await chromium.launchPersistentContext(profile, {
    headless: true,
  });
  try {
    const legacy = await context.newPage();
    await openLegacy(legacy);
    await legacy.close();
    const tab = await participationPage(await context.newPage());
    const former = await tab.evaluate(async () => {
      const h = window.doopFocusHandoff;
      await h.enroll(true);
      const former = await h.register();
      await h.command('start', 'staged');
      await h.latch('staged');
      await h.request('staged');
      return former;
    });
    const before = await tab.evaluate(() => window.doopFocusHandoff.state());
    await tab.evaluate(() => {
      void window.doopFocusHandoff
        .command('checkpoint', 'staged', 'hold')
        .catch(() => undefined);
    });
    await tab.waitForFunction(() => window.doopFocusHandoff.completionStaged);
    const cdp = await context.newCDPSession(tab);
    const closed = context.waitForEvent('close', { timeout: 15_000 });
    await cdp.send('Browser.crash').catch(() => undefined);
    await closed;
    context = await chromium.launchPersistentContext(profile, {
      headless: true,
    });
    const reopened = await participationPage(await context.newPage());
    expect(
      await reopened.evaluate(() => window.doopFocusHandoff.state()),
    ).toEqual(before);
    await expect(
      reopened.evaluate(
        (former) =>
          window.doopFocusHandoff.recoverCommitted('staged', 'staged', former),
        former,
      ),
    ).rejects.toThrow('No verified completion receipt');
    await expect(
      reopened.evaluate(() => window.doopFocusHandoff.prepare('staged')),
    ).rejects.toThrow('not verified idle');
  } finally {
    await context.close();
  }
});

test('participation ledger requires every enrolled idle tab and then verifies v6 writes', async ({
  page,
  context,
}) => {
  await openLegacy(page);
  await page.close();
  const candidate = await participationPage(await context.newPage());
  const peer = await participationPage(await context.newPage());
  await candidate.evaluate(async () => {
    const h = window.doopFocusHandoff;
    await h.enroll(true);
    await h.register();
  });
  const participant = await peer.evaluate(() =>
    window.doopFocusHandoff.register(),
  );
  await candidate.evaluate(async () => {
    const h = window.doopFocusHandoff;
    await h.request('complete-cohort');
    await h.acknowledge();
  });
  await expect(
    candidate.evaluate(() =>
      window.doopFocusHandoff.prepare('complete-cohort'),
    ),
  ).rejects.toThrow('not verified idle');
  const late = await participationPage(await context.newPage());
  await expect(
    late.evaluate(() => window.doopFocusHandoff.register()),
  ).rejects.toThrow('registration closed');
  await expect(
    peer.evaluate(() =>
      window.doopFocusHandoff.command('start', 'queued-before-handoff'),
    ),
  ).rejects.toThrow('refused');
  await peer.evaluate(() => window.doopFocusHandoff.acknowledge());
  const snapshotV5 = await candidate.evaluate(() =>
    window.doopFocusHandoff.prepare('complete-cohort'),
  );
  const { state, workspace } = await peer.evaluate(() =>
    window.doopFocusHandoff.state(),
  );
  expect(state.clients).toContainEqual({
    id: participant,
    protocol: 'focus-handoff/1',
    acknowledgement: 'complete-cohort',
    retired: false,
  });
  await expect(
    candidate.evaluate(
      (generation) => window.doopCutover.addTask('too-early', generation),
      workspace.generation,
    ),
  ).rejects.toThrow('Cutover still closed');
  await start(candidate);
  await expectPhase(candidate, 'ready');
  expect(await snapshot(candidate)).toEqual(snapshotV5);
  await candidate.evaluate(
    (generation) => window.doopCutover.addTask('verified-write', generation),
    workspace.generation,
  );
  const stale = await context.newPage();
  await observeLegacy(stale);
  await expectLegacyReopenRejected(stale);
});

test('participation recovers one committed receipt, retires former owner, and rejects duplicate recovery', async ({
  page,
  context,
  browserName,
}) => {
  await openLegacy(page);
  await page.close();
  const original = await participationPage(await context.newPage());
  const recovering = await participationPage(await context.newPage());
  const former = await original.evaluate(async () => {
    const h = window.doopFocusHandoff;
    await h.enroll(true);
    const former = await h.register();
    await h.command('start', 'lost');
    await h.latch('lost');
    await h.command('checkpoint', 'lost');
    await h.request('recovery');
    return former;
  });
  const lifecycle =
    browserName === 'chromium'
      ? await context.newCDPSession(original)
      : undefined;
  if (lifecycle)
    await lifecycle.send('Page.setWebLifecycleState', { state: 'frozen' });
  const before = await recovering.evaluate(() =>
    window.doopFocusHandoff.state(),
  );
  await expect(
    recovering.evaluate(() => window.doopFocusHandoff.prepare('recovery')),
  ).rejects.toThrow('not verified idle');
  const outcome = await recovering.evaluate(
    (former) =>
      window.doopFocusHandoff.recoverCommitted('lost', 'recovery', former),
    former,
  );
  const transferred = await recovering.evaluate(() =>
    window.doopFocusHandoff.state(),
  );
  expect(transferred.active).toEqual(before.active);
  expect(transferred.history).toEqual(before.history);
  expect(transferred.cycle).toEqual(before.cycle);
  expect(transferred.workspace.generation).toBe(before.workspace.generation);
  expect(transferred.workspace.preferences).toEqual(
    before.workspace.preferences,
  );
  expect(outcome.history).toMatchObject({
    id: 'lost',
    actualDurationSeconds: 1500,
    status: 'completed',
    taskId: 'handoff-task',
    completionLocalDate: '2026-03-08',
  });
  await expect(
    recovering.evaluate(
      (former) =>
        window.doopFocusHandoff.recoverCommitted('lost', 'recovery', former),
      former,
    ),
  ).rejects.toThrow('not recoverable');
  expect(
    await recovering.evaluate(() => window.doopFocusHandoff.state()),
  ).toEqual(transferred);
  if (lifecycle) {
    await lifecycle.send('Page.setWebLifecycleState', { state: 'active' });
    await lifecycle.detach();
  }
  await expect(
    original.evaluate(() =>
      window.doopFocusHandoff.command('skip-break', 'late'),
    ),
  ).rejects.toThrow('not an eligible participant');
  await expect(
    original.evaluate(() => window.doopFocusHandoff.acknowledge()),
  ).rejects.toThrow('not an eligible participant');
  await expect(
    recovering.evaluate(() => window.doopFocusHandoff.acknowledge()),
  ).rejects.toThrow('cannot acknowledge idle');
  await recovering.evaluate(async () => {
    const h = window.doopFocusHandoff;
    await h.command('skip-break', 'explicit-break-resolution');
    await h.acknowledge();
  });
  const beforeCutover = await recovering.evaluate(() =>
    window.doopFocusHandoff.prepare('recovery'),
  );
  await start(recovering);
  await expectPhase(recovering, 'ready');
  expect(await snapshot(recovering)).toEqual(beforeCutover);
});

for (const scenario of [
  'running',
  'paused',
  'pending',
  'break',
  'uncertain',
] as const) {
  test(
    'participation preserves abandoned ' +
      scenario +
      ' without inventing a result',
    async ({ page, context }) => {
      await openLegacy(page);
      await page.close();
      const owner = await participationPage(await context.newPage());
      const peer = await participationPage(await context.newPage());
      const former = await owner.evaluate(async (scenario) => {
        const h = window.doopFocusHandoff;
        await h.enroll(true);
        const former = await h.register();
        await h.command('start', 'abandoned');
        if (scenario === 'paused') await h.command('pause', 'abandoned');
        if (scenario === 'pending') await h.latch('abandoned');
        if (scenario === 'uncertain') await h.corruptTimingForTest();
        if (scenario === 'break') {
          await h.latch('abandoned');
          await h.command('checkpoint', 'abandoned');
          await h.confirm('abandoned');
          await h.command('start-break', 'ongoing-break');
        }
        await h.request('abandoned');
        return former;
      }, scenario);
      await owner.close();
      const evidence = await peer.evaluate(() =>
        window.doopFocusHandoff.state(),
      );
      await expect(
        peer.evaluate(
          (former) =>
            window.doopFocusHandoff.recoverCommitted(
              'abandoned',
              'abandoned',
              former,
            ),
          former,
        ),
      ).rejects.toThrow(/No verified completion receipt|not recoverable/);
      await expect(
        peer.evaluate(() => window.doopFocusHandoff.prepare('abandoned')),
      ).rejects.toThrow('not verified idle');
      expect(
        await peer.evaluate(() => window.doopFocusHandoff.state()),
      ).toEqual(evidence);
    },
  );
}

test('participation restart recovers committed receipt with a new document and never invents elapsed time', async ({
  browserName,
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Uses Chromium process termination');
  const profile = testInfo.outputPath('participation-disposable-profile');
  let context = await chromium.launchPersistentContext(profile, {
    headless: true,
  });
  try {
    const legacy = await context.newPage();
    await openLegacy(legacy);
    await legacy.close();
    const owner = await participationPage(await context.newPage());
    const former = await owner.evaluate(async () => {
      const h = window.doopFocusHandoff;
      await h.enroll(true);
      const former = await h.register();
      await h.command('start', 'restart');
      await h.latch('restart');
      await h.request('restart');
      return former;
    });
    await expect(
      owner.evaluate(() =>
        window.doopFocusHandoff.command('checkpoint', 'restart', 'lost'),
      ),
    ).rejects.toThrow('lost completion acknowledgement');
    const cdp = await context.newCDPSession(owner);
    const closed = context.waitForEvent('close', { timeout: 15_000 });
    await cdp.send('Browser.crash').catch(() => undefined);
    await closed;
    context = await chromium.launchPersistentContext(profile, {
      headless: true,
    });
    const recovered = await participationPage(await context.newPage());
    const prior = await recovered.evaluate(() =>
      window.doopFocusHandoff.receive('restart'),
    );
    const receipt = await recovered.evaluate(
      (former) =>
        window.doopFocusHandoff.recoverCommitted('restart', 'restart', former),
      former,
    );
    expect(receipt).toEqual(prior);
    await recovered.evaluate(async () => {
      const h = window.doopFocusHandoff;
      await h.command('skip-break', 'explicit-after-restart');
      await h.acknowledge();
      await h.prepare('restart');
    });
    await start(recovered);
    await expectPhase(recovered, 'ready');
    const snapshotV6 = await snapshot(recovered);
    expect(
      snapshotV6.rows.find(([store]) => store === 'sessions')?.[1],
    ).toEqual([prior.history]);
  } finally {
    await context.close();
  }
});

test('handoff completion abort and lost acknowledgement reconcile once before cutover', async ({
  page,
  context,
}) => {
  await openLegacy(page);
  await page.close();
  const owner = await handoffPage(await context.newPage());
  const peer = await handoffPage(await context.newPage());
  await owner.evaluate(() => window.doopFocusHandoff.enroll(true));
  await owner.evaluate(() =>
    window.doopFocusHandoff.command('start', 'overnight'),
  );
  await owner.evaluate(() => window.doopFocusHandoff.latch('overnight'));
  const requests = await Promise.allSettled(
    [owner, peer].map((tab) =>
      tab.evaluate(() => window.doopFocusHandoff.request('cutover')),
    ),
  );
  expect(requests.map(({ status }) => status).sort()).toEqual([
    'fulfilled',
    'rejected',
  ]);
  const before = await owner.evaluate(() => window.doopFocusHandoff.state());
  await expect(
    peer.evaluate(() => window.doopFocusHandoff.prepare('cutover')),
  ).rejects.toThrow('not verified idle');
  await expect(
    owner.evaluate(() =>
      window.doopFocusHandoff.command('checkpoint', 'overnight', 'abort'),
    ),
  ).rejects.toThrow('Injected completion failure');
  expect(await owner.evaluate(() => window.doopFocusHandoff.state())).toEqual(
    before,
  );
  await expect(
    owner.evaluate(() =>
      window.doopFocusHandoff.command('checkpoint', 'overnight', 'lost'),
    ),
  ).rejects.toThrow('lost completion acknowledgement');
  await peer.reload();
  const result = await peer.evaluate(() =>
    window.doopFocusHandoff.receive('overnight'),
  );
  expect(result.history).toMatchObject({
    id: 'overnight',
    status: 'completed',
    type: 'timer',
    startedAt: '2026-03-07T23:58:00.000Z',
    endedAt: '2026-03-08T00:23:00.000Z',
    actualDurationSeconds: 1500,
    completionLocalDate: '2026-03-08',
    completionTimezoneOffsetMinutes: 0,
    taskId: 'handoff-task',
  });
  expect(result.cycle).toMatchObject({
    completedFocusSessions: 1,
    pendingBreak: 'short',
  });
  await expect(
    peer.evaluate(() => window.doopFocusHandoff.prepare('cutover')),
  ).rejects.toThrow('not verified idle');
  await expect(
    peer.evaluate(() => window.doopFocusHandoff.confirm('overnight')),
  ).rejects.toThrow('requires original owner');
  await expect(
    owner.evaluate(() =>
      window.doopFocusHandoff.command('checkpoint', 'overnight'),
    ),
  ).rejects.toThrow('refused');
  await owner.evaluate(() => window.doopFocusHandoff.confirm('overnight'));
  await expect(
    owner.evaluate(() => window.doopFocusHandoff.acknowledge()),
  ).rejects.toThrow('cannot acknowledge idle');
  await owner.evaluate(() =>
    window.doopFocusHandoff.command('skip-break', 'overnight'),
  );
  await owner.evaluate(() => window.doopFocusHandoff.acknowledge());
  await expect(
    owner.evaluate(() =>
      window.doopFocusHandoff.command('start', 'delayed-command'),
    ),
  ).rejects.toThrow('refused');
  await expect(
    peer.evaluate(() => window.doopFocusHandoff.prepare('cutover', true)),
  ).rejects.toThrow('Injected handoff read failure');
  const idle = await peer.evaluate(() =>
    window.doopFocusHandoff.prepare('cutover'),
  );
  await start(peer);
  await expectPhase(peer, 'ready');
  expect(await snapshot(peer)).toEqual(idle);
  const after = await snapshot(peer);
  expect(after.rows.find(([store]) => store === 'sessions')?.[1]).toEqual([
    result.history,
  ]);
  expect(after.rows.find(([store]) => store === 'cycle')?.[1]).toEqual([
    expect.objectContaining({ completedFocusSessions: 1, pendingBreak: null }),
  ]);
  const old = await context.newPage();
  await observeLegacy(old);
  await expectLegacyReopenRejected(old);
});

test('handoff competing owners and missed notifications cannot release a paused session', async ({
  page,
  context,
}) => {
  await openLegacy(page);
  await page.close();
  const first = await handoffPage(await context.newPage());
  const peer = await handoffPage(await context.newPage());
  await first.evaluate(() => window.doopFocusHandoff.enroll(true));
  const starts = await Promise.allSettled(
    [first, peer].map((tab, i) =>
      tab.evaluate(
        (session) => window.doopFocusHandoff.command('start', session),
        'peer-' + i,
      ),
    ),
  );
  expect(starts.map(({ status }) => status).sort()).toEqual([
    'fulfilled',
    'rejected',
  ]);
  const winnerIndex = starts.findIndex(({ status }) => status === 'fulfilled');
  const winner = [first, peer][winnerIndex];
  const other = [peer, first][winnerIndex];
  await other.evaluate(() => window.doopFocusHandoff.request('paused'));
  await expect(
    other.evaluate(() => window.doopFocusHandoff.prepare('paused')),
  ).rejects.toThrow('not verified idle');
  await winner.evaluate(
    (session) => window.doopFocusHandoff.command('pause', session),
    'peer-' + winnerIndex,
  );
  const before = await other.evaluate(() => window.doopFocusHandoff.state());
  expect(before.active).toEqual([
    expect.objectContaining({ status: 'paused' }),
  ]);
  await winner.close();
  await other.reload();
  await expect(
    other.evaluate(() => window.doopFocusHandoff.acknowledge()),
  ).rejects.toThrow('cannot acknowledge idle');
  await expect(
    other.evaluate(() => window.doopFocusHandoff.prepare('paused')),
  ).rejects.toThrow('not verified idle');
  expect(await other.evaluate(() => window.doopFocusHandoff.state())).toEqual(
    before,
  );
});

for (const fixture of ['uncertain', 'running-break', 'paused-break'] as const) {
  test('handoff preserves ' + fixture, async ({ page, context }) => {
    await openLegacy(page);
    await page.close();
    const tab = await handoffPage(await context.newPage());
    await tab.evaluate(async (fixture) => {
      const h = window.doopFocusHandoff;
      await h.enroll(true);
      await h.command('start', 'focus');
      if (fixture === 'uncertain') await h.corruptTimingForTest();
      else {
        await h.latch('focus');
        await h.command('checkpoint', 'focus');
        await h.confirm('focus');
        await h.command('start-break', 'break');
        if (fixture === 'paused-break') await h.command('pause', 'break');
      }
      await h.request('cutover');
    }, fixture);
    const before = await tab.evaluate(() => window.doopFocusHandoff.state());
    await expect(
      tab.evaluate(() => window.doopFocusHandoff.prepare('cutover')),
    ).rejects.toThrow('not verified idle');
    expect(await tab.evaluate(() => window.doopFocusHandoff.state())).toEqual(
      before,
    );
  });
}

test('handoff unacknowledged historical tab is never trusted', async ({
  page,
  context,
}) => {
  await observeLegacy(page, true);
  await page.goto(origin + '/focus');
  const timer = page.getByRole('button', { name: 'Start', exact: true });
  await expect(timer).toBeEnabled();
  const tab = await handoffPage(await context.newPage());
  await tab.evaluate(async () => {
    await window.doopFocusHandoff.enroll(false);
    await window.doopFocusHandoff.request('legacy');
  });
  await expect(
    tab.evaluate(() => window.doopFocusHandoff.prepare('legacy')),
  ).rejects.toThrow('not verified idle');
  await timer.click();
  await expect(
    page.getByRole('button', { name: 'Pause', exact: true }),
  ).toBeVisible();
  const before = await tab.evaluate(() => window.doopFocusHandoff.state());
  await expect(
    tab.evaluate(() => window.doopFocusHandoff.prepare('legacy')),
  ).rejects.toThrow('not verified idle');
  expect(await tab.evaluate(() => window.doopFocusHandoff.state())).toEqual(
    before,
  );
});

test('handoff stale generation invalidates a sealed request at the migration boundary', async ({
  page,
  context,
}) => {
  await openLegacy(page);
  await page.close();
  const tab = await handoffPage(await context.newPage());
  await tab.evaluate(async () => {
    const h = window.doopFocusHandoff;
    await h.enroll(true);
    await h.request('stale-generation');
    await h.prepare('stale-generation');
    await h.advanceGenerationForTest();
  });
  await start(tab);
  await expectPhase(tab, 'failed');
  expect(await tab.evaluate(() => window.doopCutover.error)).toContain(
    'Unknown handoff authority',
  );
  await expect(
    tab.evaluate(() => window.doopCutover.readOnlyV6()),
  ).rejects.toThrow('Expected actual opened version 6');
});

test('handoff rechecks authoritative Focus after a late historical write while native upgrade is blocked', async ({
  page,
  context,
}) => {
  await observeLegacy(page, true);
  await page.goto(origin + '/focus');
  const timer = page.getByRole('button', { name: 'Start', exact: true });
  await expect(timer).toBeEnabled();
  const tab = await handoffPage(await context.newPage());
  await tab.evaluate(async () => {
    // Intentionally simulate a bad controlled census to prove the final recheck.
    await window.doopFocusHandoff.enroll(true);
    await window.doopFocusHandoff.request('legacy-race');
    await window.doopFocusHandoff.prepare('legacy-race');
  });
  await start(tab);
  await expectPhase(tab, 'blocked');
  await timer.click();
  const pause = page.getByRole('button', { name: 'Pause', exact: true });
  await expect(pause).toBeVisible();
  await pause.click();
  await expect(
    page.getByRole('button', { name: 'Resume', exact: true }),
  ).toBeVisible();
  await page.close();
  await expectPhase(tab, 'failed');
  expect(await tab.evaluate(() => window.doopCutover.error)).toContain(
    'not verified idle',
  );
  expect(
    (await tab.evaluate(() => window.doopFocusHandoff.state())).active,
  ).toEqual([expect.objectContaining({ status: 'paused' })]);
});

test('handoff suspended owner and browser crash preserve committed unacknowledged evidence', async ({
  browserName,
}, testInfo) => {
  test.skip(
    browserName !== 'chromium',
    'Uses Chromium lifecycle and process termination',
  );
  const profile = testInfo.outputPath('disposable-handoff-profile');
  let context = await chromium.launchPersistentContext(profile, {
    headless: true,
  });
  try {
    const old = await context.newPage();
    await openLegacy(old);
    await old.close();
    const owner = await handoffPage(await context.newPage());
    const peer = await handoffPage(await context.newPage());
    await owner.evaluate(async () => {
      const h = window.doopFocusHandoff;
      await h.enroll(true);
      await h.command('start', 'crash');
      await h.latch('crash');
      await h.command('checkpoint', 'crash');
    });
    const evidence = await peer.evaluate(() =>
      window.doopFocusHandoff.receive('crash'),
    );
    const frozen = await context.newCDPSession(owner);
    await frozen.send('Page.setWebLifecycleState', { state: 'frozen' });
    await peer.evaluate(() => window.doopFocusHandoff.request('crash'));
    await expect(
      peer.evaluate(() => window.doopFocusHandoff.prepare('crash')),
    ).rejects.toThrow('not verified idle');
    const cdp = await context.newCDPSession(peer);
    const closed = context.waitForEvent('close', { timeout: 15_000 });
    await cdp.send('Browser.crash').catch(() => undefined);
    await closed;
    context = await chromium.launchPersistentContext(profile, {
      headless: true,
    });
    const recovered = await handoffPage(await context.newPage());
    expect(
      await recovered.evaluate(() => window.doopFocusHandoff.receive('crash')),
    ).toEqual(evidence);
    await expect(
      recovered.evaluate(() => window.doopFocusHandoff.prepare('crash')),
    ).rejects.toThrow('not verified idle');
    await expect(
      recovered.evaluate(() => window.doopFocusHandoff.confirm('crash')),
    ).rejects.toThrow('requires original owner');
    const persisted = await recovered.evaluate(() =>
      window.doopFocusHandoff.state(),
    );
    expect(persisted.history).toEqual([evidence.history]);
    expect(persisted.cycle).toEqual([evidence.cycle]);
  } finally {
    await context.close();
  }
});
const retryLegacyStorage = (page: Page) =>
  page.getByRole('button', {
    name: /^(Retry storage|إعادة محاولة فتح التخزين)$/,
  });

async function openRehearsal(page: Page) {
  await page.goto(origin + '/__rehearsal');
  await page.waitForFunction(() => !!window.doopRehearsal);
  await page.evaluate(() => window.doopRehearsal.handoff('quiescent-fixture'));
}

test('rehearsal blocks on the real old tab and a separate fallback starts after candidate failure', async ({
  page,
  context,
}) => {
  await openLegacy(page, true);
  await createLegacyTask(page, 'Historical record retained');
  const candidate = await context.newPage();
  await openRehearsal(candidate);
  await candidate.evaluate(() => window.doopRehearsal.seedScale(10, 0));
  const before = await prepare(candidate);
  await start(candidate);
  await expectPhase(candidate, 'blocked');
  await expect(candidate.getByRole('status')).toContainText(
    'Close other Doop tabs',
  );
  await expect(snapshot(candidate)).rejects.toThrow('Cutover still closed');
  await page.close();
  await expectPhase(candidate, 'ready');
  await expect(candidate.getByRole('status')).toContainText(
    'Migration verified',
  );
  expect(await snapshot(candidate)).toEqual(before);
  expect(
    await candidate.evaluate(() => window.doopCutover.retainedReceipt()),
  ).toBe(true);
  const metadata = await candidate.evaluate(() =>
    window.doopCutover.readOnlyV6(),
  );
  const portable = await candidate.evaluate(() =>
    window.doopCutover.portableBackup(),
  );
  expect(portable.ok).toBe(true);
  if (!portable.ok) throw new Error('Expected a valid v2 snapshot');
  await candidate.close();

  await context.route('**/__rehearsal', (route) =>
    route.fulfill({ status: 503, body: 'Candidate release unavailable' }),
  );
  const unavailable = await context.newPage();
  expect((await unavailable.goto(origin + '/__rehearsal'))?.status()).toBe(503);
  const fallback = await context.newPage();
  await fallback.goto(origin + '/__fallback');
  await expect(fallback.getByRole('status')).toContainText(
    'Recovery is read-only',
  );
  expect(await fallback.evaluate(() => window.doopFallbackOpen())).toEqual(
    metadata,
  );
  await expect(
    fallback.getByRole('button', { name: 'Retry storage' }),
  ).toBeEnabled();
  const copy = await fallback.evaluate(
    async (exportedAt) => (await window.doopFallbackBackup(exportedAt)).text(),
    portable.backup.exportedAt,
  );
  expect(await decodeBackupFile(new Blob([copy]))).toEqual(portable);
  await expect(
    fallback.getByRole('button', { name: 'Download verified v2 copy' }),
  ).toBeEnabled();
  const old = await context.newPage();
  await observeLegacy(old);
  await expectLegacyReopenRejected(old);
  expect(await fallback.evaluate(() => window.doopFallbackOpen())).toEqual(
    metadata,
  );
});

test('rehearsal fallback refuses v5 and committed v6 without a marker', async ({
  page,
  context,
}) => {
  await openLegacy(page);
  const candidate = await context.newPage();
  await openRehearsal(candidate);
  const fallback = await context.newPage();
  await fallback.goto(origin + '/__fallback');
  await expect(fallback.getByRole('status')).toContainText(
    'could not be verified',
  );
  await expect(
    fallback.evaluate(() => window.doopFallbackOpen()),
  ).rejects.toThrow('actual opened version 6');
  await prepare(candidate);
  await start(candidate, 'omit-marker');
  await expectPhase(candidate, 'failed');
  await fallback.getByRole('button', { name: 'Retry storage' }).click();
  await expect(fallback.getByRole('status')).toContainText(
    'could not be verified',
  );
  await expect(
    fallback.evaluate(() => window.doopFallbackOpen()),
  ).rejects.toThrow('Committed compatibility marker required');
});

for (const scenario of [
  'running',
  'paused',
  'short-break',
  'long-break',
  'pending-break',
  'completion-pending',
  'uncertain',
  'other-tab',
] as const) {
  test(
    'rehearsal Focus refuses ' +
      scenario +
      ' without losing persisted evidence',
    async ({ page, context }) => {
      await openLegacy(page);
      const candidate = await context.newPage();
      await openRehearsal(candidate);
      await candidate.evaluate(
        (scenario) => window.doopRehearsal.seedFocus(scenario),
        scenario,
      );
      const before = await candidate.evaluate(() =>
        window.doopRehearsal.focusSnapshot(),
      );
      await expect(prepare(candidate)).rejects.toThrow(
        'Focus is not verified idle',
      );
      await expectPhase(candidate, 'failed');
      await expect(
        candidate.evaluate(() => window.doopCutover.begin()),
      ).rejects.toThrow('Verified v5 preflight required');
      expect(
        await candidate.evaluate(() => window.doopRehearsal.focusSnapshot()),
      ).toEqual(before);
      expect(before.version).toBe(5);
    },
  );
}

test('rehearsal Focus rechecks a late persisted start and refuses an unconfirmed handoff', async ({
  page,
  context,
}) => {
  await openLegacy(page);
  const candidate = await context.newPage();
  await openRehearsal(candidate);
  await candidate.evaluate(() => window.doopRehearsal.handoff('unconfirmed'));
  await expect(prepare(candidate)).rejects.toThrow(
    'Focus is not verified idle',
  );
  await candidate.evaluate(() =>
    window.doopRehearsal.handoff('completion-pending'),
  );
  await expect(prepare(candidate)).rejects.toThrow(
    'Focus is not verified idle',
  );
  await candidate.evaluate(() =>
    window.doopRehearsal.handoff('quiescent-fixture'),
  );
  await prepare(candidate);
  await candidate.evaluate(() => window.doopRehearsal.seedFocus('running'));
  const before = await candidate.evaluate(() =>
    window.doopRehearsal.focusSnapshot(),
  );
  await start(candidate);
  await expectPhase(candidate, 'failed');
  expect(await candidate.evaluate(() => window.doopCutover.error)).toContain(
    'Focus is not verified idle',
  );
  expect(
    await candidate.evaluate(() => window.doopRehearsal.focusSnapshot()),
  ).toEqual(before);
  expect(before.version).toBe(5);
});

test('rehearsal historical Focus started by a blocking tab survives failed cutover and historical reopen', async ({
  page,
  context,
}) => {
  await observeLegacy(page, true);
  await page.goto(origin + '/focus');
  const startFocus = page.getByRole('button', { name: 'Start', exact: true });
  await expect(startFocus).toBeEnabled();
  const candidate = await context.newPage();
  await openRehearsal(candidate);
  await prepare(candidate);
  await start(candidate);
  await expectPhase(candidate, 'blocked');
  await startFocus.click();
  const pause = page.getByRole('button', { name: 'Pause', exact: true });
  await expect(pause).toBeVisible();
  await pause.click();
  await expect(
    page.getByRole('button', { name: 'Resume', exact: true }),
  ).toBeVisible();
  await page.close();
  await expectPhase(candidate, 'failed');
  expect(await candidate.evaluate(() => window.doopCutover.error)).toContain(
    'Focus is not verified idle',
  );
  const recovered = await candidate.evaluate(() =>
    window.doopRehearsal.focusSnapshot(),
  );
  expect(recovered.version).toBe(5);
  expect(recovered.rows[0]).toEqual([
    expect.objectContaining({ type: 'timer', status: 'paused' }),
  ]);
  expect(recovered.rows[2]).toHaveLength(0);
  const reopened = await context.newPage();
  await reopened.goto(origin + '/focus');
  await expect(
    reopened.getByRole('button', { name: 'Resume', exact: true }),
  ).toBeVisible();
});

for (const [label, rows, width] of [
  ['empty', 0, 0],
  ['small', 10, 0],
  ['typical', 250, 0],
  ['large', 2500, 0],
  ['near-backup-limit', 3800, 16_000],
] as const) {
  test(
    'rehearsal measurements ' + label,
    async ({ browserName, page, context }, testInfo) => {
      test.skip(
        browserName !== 'chromium',
        'Comparable sizing samples use the same Chromium engine',
      );
      test.setTimeout(180_000);
      await openLegacy(page);
      const candidate = await context.newPage();
      await openRehearsal(candidate);
      await page.close();
      const backupBytes = await candidate.evaluate(
        ([rows, width]) => window.doopRehearsal.seedScale(rows, width),
        [rows, width] as const,
      );
      const { before, after, ...measurements } = await candidate.evaluate(() =>
        window.doopRehearsal.measure(),
      );
      expect(after).toEqual(before);
      const summary = {
        label,
        backupBytes,
        payload: before.map(({ store, count, bytes }) => ({
          store,
          count,
          bytes,
        })),
        ...measurements,
      };
      await testInfo.attach('migration-metrics.json', {
        body: JSON.stringify(summary),
        contentType: 'application/json',
      });
      console.log('Migration metrics:', JSON.stringify(summary));
    },
  );
}

registerPreparedScenarios({
  origin: () => origin,
  rollback: () => rollbackBase,
  openLegacy,
  createLegacyTask,
  observeLegacy,
  expectLegacyReopenRejected,
});

async function expectLegacyReopenRejected(page: Page) {
  await page.goto(origin + '/tasks');
  await expect.poll(() => events(page)).toContain('VersionError');
  await expect(retryLegacyStorage(page)).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^(Add task|إضافة مهمة)$/ }),
  ).toBeDisabled();
  expect(await events(page)).not.toContain('opened:5');
}

test('historical download crosses the published byte limit with ordinary records', async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== 'chromium',
    'Historical download fixture runs once',
  );
  await openLegacy(page);
  await openSettings(page);
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const append = (start: number, count: number) =>
    page.evaluate(
      async ({ start, count }) => {
        if (location.hostname !== '127.0.0.1')
          throw new Error('Loopback fixture required');
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('doop-workspace', 5);
          request.onupgradeneeded = () => request.transaction?.abort();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          const tx = db.transaction('tasks', 'readwrite');
          await new Promise<void>((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error);
            const date = '2026-03-09T09:00:00.000Z';
            for (let i = start; i < start + count; i++) {
              const prefix = 'Task ' + i + ' ';
              tx.objectStore('tasks').add({
                id: 'h7b-task-' + i,
                title: prefix + 'a'.repeat(1024 * 1024 - prefix.length),
                createdAt: date,
                updatedAt: date,
                completedAt: null,
                deletedAt: null,
                priority: 'medium',
                dueDate: null,
                expectedSessions: null,
                status: 'pending',
              });
            }
          });
        } finally {
          db.close();
        }
      },
      { start, count },
    );

  async function download() {
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      settings.getByRole('button', { name: 'Export backup' }).click(),
    ]);
    return file.path();
  }

  await append(0, 63);
  const near = await download();
  const nearBytes = (await stat(near)).size;
  expect(nearBytes).toBeGreaterThan(maxBackupBytes - 1024 * 1024);
  expect(nearBytes).toBeLessThan(maxBackupBytes);
  const decoded = await decodeBackupFile(
    new Blob([new Uint8Array(await readFile(near))]),
  );
  expect(decoded.ok).toBe(true);
  if (!decoded.ok) throw new Error(decoded.reason);
  expect(decoded.backup.tasks).toHaveLength(63);
  expect(decoded.backup.tasks.map(({ id }) => id).sort()).toEqual(
    Array.from({ length: 63 }, (_, index) => 'h7b-task-' + index).sort(),
  );

  await append(63, 1);
  const over = await download();
  const overBytes = (await stat(over)).size;
  if (process.env['DOOP_CAPTURE_H8B'] === '1') {
    const folder = resolve('dist/h8b-fixtures');
    await mkdir(folder, { recursive: true });
    await copyFile(over, resolve(folder, 'genuine-v2.json'));
  }
  expect(overBytes).toBeGreaterThan(maxBackupBytes);
  await expect(
    decodeBackupFile(new Blob([new Uint8Array(await readFile(over))])),
  ).resolves.toEqual({ ok: false, reason: 'too-large' });
  const recoveryOrigin = 'http://127.0.0.1:4398';
  const recovery = await page.context().newPage();
  await recovery.route(recoveryOrigin + '/historic-file', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><meta charset="utf-8"><meta name="doop-h7c" content="' +
        recoveryOrigin +
        '"><input type="file"><output></output>',
    }),
  );
  await recovery.goto(recoveryOrigin + '/historic-file');
  await recovery.locator('input').setInputFiles(over);
  const [bundle] = (
    await build({
      entryPoints: ['e2e/read-only-recovery/entry.ts'],
      bundle: true,
      write: false,
      platform: 'browser',
    })
  ).outputFiles;
  await recovery.addScriptTag({ content: bundle.text });
  const recovered = await recovery.evaluate(async () => {
    const file = document.querySelector<HTMLInputElement>('input')!.files![0];
    const { readFile, verifiedCopy, scanLegacy } = window.doopRecovery;
    const usageBefore = (await navigator.storage.estimate()).usage;
    const name = await readFile(file);
    const copy = await verifiedCopy(name, file);
    const orderedIds = Array.from(
      { length: 64 },
      (_, index) => 'h7b-task-' + index,
    ).sort();
    let rows = 0;
    await scanLegacy(copy.file, async ({ collection, value }) => {
      const prefix =
        'Task ' + orderedIds[rows]?.slice('h7b-task-'.length) + ' ';
      if (
        collection !== 'tasks' ||
        !('title' in value) ||
        value.id !== orderedIds[rows] ||
        value.title !== prefix + 'a'.repeat(1024 * 1024 - prefix.length)
      )
        throw new Error('Lossy historical recovery');
      rows++;
    });
    return {
      rows,
      size: copy.file.size,
      recoveryOnly: copy.exceedsNormalLimit,
      usageBefore,
      usageAfter: (await navigator.storage.estimate()).usage,
      production: (await indexedDB.databases()).some(
        ({ name }) => name === 'doop-workspace',
      ),
    };
  });
  expect(recovered).toMatchObject({
    rows: 64,
    size: overBytes,
    recoveryOnly: true,
    production: false,
  });
  await expect(recovery.locator('output')).toContainText(
    'Original workspace unchanged',
  );
  console.log(JSON.stringify({ nearBytes, overBytes, recovered }));
});

test('the unmodified v5 build closes its old connection and cannot reopen after cutover', async ({
  page,
  context,
}) => {
  await openLegacy(page);
  await createLegacyTask(page, 'Legacy creation before cutover');
  expect(
    await page.evaluate(
      async () =>
        (await navigator.serviceWorker?.getRegistrations())?.length ?? 0,
    ),
  ).toBe(0);
  const candidate = await context.newPage();
  await openProbe(candidate);
  await candidate.evaluate(() => window.doopCutover.seed());
  const before = await prepare(candidate);
  expect(before.rows.every(([, records]) => records.length > 0)).toBe(true);
  const backup = await candidate.evaluate(() =>
    window.doopCutover.portableBackup(),
  );
  expect(backup.ok).toBe(true);
  await start(candidate);
  await expectPhase(candidate, 'ready');
  expect(await snapshot(candidate)).toEqual(before);
  expect(
    await candidate.evaluate(() => window.doopCutover.portableBackup()),
  ).toEqual(backup);
  expect(
    await candidate.evaluate(() => window.doopCutover.retainedReceipt()),
  ).toBe(true);
  const rollback = await candidate.evaluate(() =>
    window.doopCutover.readOnlyV6(),
  );
  expect(rollback.image).toEqual(before);
  expect(rollback.workspace.preferences).toEqual({
    appearance: 'dark',
    theme: 'indigo',
    language: 'ar',
  });
  expect(rollback.marker).toMatchObject({
    id: 'compatibility:v6',
    targetVersion: 6,
    protocol: 'doop-generation-fence-v1',
    sourceMode: 'v5-upgrade',
    cutoverGeneration: rollback.workspace.generation,
    cutoverRevision: rollback.workspace.revision,
  });
  expect(await events(page)).toEqual(
    expect.arrayContaining(['versionchange:5:6', 'closed:5']),
  );
  await expectLegacyReopenRejected(page);
  expect(
    await candidate.evaluate(() => window.doopCutover.currentV5Open()),
  ).toBe('VersionError');
  await retryLegacyStorage(page).click();
  await expect
    .poll(
      async () =>
        (await events(page)).filter((event) => event === 'VersionError').length,
    )
    .toBeGreaterThan(1);
  expect(await snapshot(candidate)).toEqual(before);
});

test('an open blocker leaves v5 authoritative, including a write from the real old UI', async ({
  page,
  context,
}) => {
  await openLegacy(page, true);
  await createLegacyTask(page, 'Original before blocked open');
  const candidate = await context.newPage();
  await openProbe(candidate);
  const before = await prepare(candidate);
  await start(candidate);
  await expectPhase(candidate, 'blocked');
  await expect(snapshot(candidate)).rejects.toThrow('Cutover still closed');
  await expect(
    candidate.evaluate(() => window.doopCutover.addTask('blocked-v6-write', 0)),
  ).rejects.toThrow('Cutover still closed');
  // The old resident app still functions with networking disabled.
  await context.setOffline(true);
  try {
    await createLegacyTask(page, 'Legacy write while upgrade blocked');
    await expectPhase(candidate, 'blocked');
  } finally {
    await context.setOffline(false);
  }
  await page.close();
  await expectPhase(candidate, 'ready');
  const after = await snapshot(candidate);
  const tasks = after.rows.find(([store]) => store === 'tasks')?.[1];
  expect(tasks).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ title: 'Original before blocked open' }),
      expect.objectContaining({ title: 'Legacy write while upgrade blocked' }),
    ]),
  );
  expect(after.rows.filter(([store]) => store !== 'tasks')).toEqual(
    before.rows.filter(([store]) => store !== 'tasks'),
  );
});

test('a frozen Chromium old tab remains a blocker until resumed and released', async ({
  browserName,
  context,
}) => {
  test.skip(browserName !== 'chromium', 'Chromium CDP page lifecycle');
  const page = await context.newPage();
  await openLegacy(page, true);
  const candidate = await context.newPage();
  await openProbe(candidate);
  await prepare(candidate);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  try {
    await start(candidate);
    await expectPhase(candidate, 'blocked');
    await expect(snapshot(candidate)).rejects.toThrow('Cutover still closed');
  } finally {
    await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    await cdp.detach();
  }
  await createLegacyTask(page, 'Resumed old application write');
  await expectPhase(candidate, 'blocked');
  await page.close();
  await expectPhase(candidate, 'ready');
  expect(
    (await snapshot(candidate)).rows.find(([store]) => store === 'tasks')?.[1],
  ).toEqual([
    expect.objectContaining({ title: 'Resumed old application write' }),
  ]);
});

test('concurrent compatible clients commit one schema transition and keep the generation fence', async ({
  browserName,
  page,
  context,
}) => {
  await openLegacy(page, true);
  const first = await context.newPage();
  const second = await context.newPage();
  await Promise.all([openProbe(first), openProbe(second)]);
  await Promise.all([prepare(first), prepare(second)]);
  await start(first);
  await expectPhase(first, 'blocked');
  await start(second);
  await expect(snapshot(second)).rejects.toThrow('Cutover still closed');
  await page.close();
  await Promise.all([
    expectPhase(first, 'ready'),
    expectPhase(second, 'ready'),
  ]);
  expect(
    (await first.evaluate(() => window.doopCutover.upgrades)) +
      (await second.evaluate(() => window.doopCutover.upgrades)),
  ).toBe(1);
  const generation = (
    await second.evaluate(() => window.doopCutover.generation())
  ).generation;
  const cdp =
    browserName === 'chromium'
      ? await context.newCDPSession(second)
      : undefined;
  if (cdp) await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  try {
    await first.evaluate(() => window.doopCutover.advanceGeneration());
  } finally {
    if (cdp) {
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
      await cdp.detach();
    }
  }
  await expect(
    second.evaluate(
      (epoch) => window.doopCutover.addTask('stale-v6', epoch),
      generation,
    ),
  ).rejects.toThrow('Workspace changed');
  await second.reload();
  await second.waitForFunction(() => !!window.doopCutover);
  await prepare(second);
  await expectPhase(second, 'ready');
  const after = (await second.evaluate(() => window.doopCutover.generation()))
    .generation;
  expect(after).toBe(generation + 1);
  await second.evaluate(
    (epoch) => window.doopCutover.addTask('fresh-v6', epoch),
    after,
  );
  expect(
    (await snapshot(first)).rows.find(([store]) => store === 'tasks')?.[1],
  ).toEqual([expect.objectContaining({ id: 'fresh-v6' })]);
});

test('a failed versionchange rolls back the experimental store and permits retry', async ({
  page,
  context,
}) => {
  await openLegacy(page);
  const candidate = await context.newPage();
  await openProbe(candidate);
  await candidate.evaluate(() => window.doopCutover.seed());
  const before = await prepare(candidate);
  await start(candidate, 'quota');
  await expectPhase(candidate, 'failed');
  expect(await candidate.evaluate(() => window.doopCutover.error)).toContain(
    'QuotaExceededError',
  );
  await expect(snapshot(candidate)).rejects.toThrow('Cutover still closed');
  expect(
    await candidate.evaluate(
      async () =>
        (await indexedDB.databases()).find(
          (entry) => entry.name === 'doop-workspace',
        )?.version,
    ),
  ).toBe(5);
  expect(await prepare(candidate)).toEqual(before);
  await expect(
    candidate.evaluate(() => window.doopCutover.readOnlyV6()),
  ).rejects.toThrow('Expected actual opened version 6');
  await start(candidate);
  await expectPhase(candidate, 'ready');
  expect(await snapshot(candidate)).toEqual(before);
});

test('rejects a late invalid v5 record inside upgrade and refuses the same data in preflight', async ({
  page,
  context,
}) => {
  await openLegacy(page);
  await createLegacyTask(page, 'Valid source task');
  const candidate = await context.newPage();
  await openProbe(candidate);
  await prepare(candidate);
  await candidate.evaluate(() => window.doopCutover.corruptV5ForTest());
  await start(candidate);
  await expectPhase(candidate, 'failed');
  expect(await candidate.evaluate(() => window.doopCutover.error)).toContain(
    'Invalid v5 tasks',
  );
  await expect(snapshot(candidate)).rejects.toThrow('Cutover still closed');
  await expect(prepare(candidate)).rejects.toThrow('Invalid v5 tasks');
  expect(await candidate.evaluate(() => window.doopCutover.openedVersion)).toBe(
    5,
  );
});

for (const fixtureSize of [0, 4096]) {
  test(
    'preserves the empty or boundary fixture with ' + fixtureSize + ' tasks',
    async ({ page, context }) => {
      await openLegacy(page);
      const candidate = await context.newPage();
      await openProbe(candidate);
      if (fixtureSize)
        await candidate.evaluate(
          (count) => window.doopCutover.seed(count),
          fixtureSize,
        );
      const before = await prepare(candidate);
      expect(
        before.rows.find(([store]) => store === 'tasks')?.[1],
      ).toHaveLength(fixtureSize);
      await start(candidate);
      await expectPhase(candidate, 'ready');
      expect(await snapshot(candidate)).toEqual(before);
      const original = await candidate.evaluate(() =>
        window.doopCutover.readOnlyV6(),
      );
      await expect(
        candidate.evaluate(() => window.doopCutover.begin()),
      ).rejects.toThrow('Verified v5 preflight required');
      await candidate.reload();
      await prepare(candidate);
      expect(
        await candidate.evaluate(() => window.doopCutover.readOnlyV6()),
      ).toEqual(original);
    },
  );
}

for (const [fault, message] of [
  ['omit-marker', 'Committed compatibility marker required'],
  ['malformed', 'Invalid compatibility marker'],
  ['wrong-protocol', 'Invalid compatibility marker'],
  ['bad-anchor', 'Compatibility marker anchor contradicts workspace'],
  ['bad-index', 'Unexpected workspace index contract'],
] as const) {
  test('fails closed at v6 with ' + fault, async ({ page, context }) => {
    await openLegacy(page);
    await createLegacyTask(page, 'Existing task for invalid v6 proof');
    const candidate = await context.newPage();
    await openProbe(candidate);
    await prepare(candidate);
    await start(candidate, fault);
    await expectPhase(candidate, 'failed');
    expect(await candidate.evaluate(() => window.doopCutover.error)).toContain(
      message,
    );
    await expect(
      candidate.evaluate(() => window.doopCutover.addTask('must-not-write', 0)),
    ).rejects.toThrow('Cutover still closed');
    await expect(
      candidate.evaluate(() => window.doopCutover.readOnlyV6()),
    ).rejects.toThrow(message);
    await candidate.reload();
    await expect(prepare(candidate)).rejects.toThrow(message);
    await expectPhase(candidate, 'failed');
  });
}

test('reconciles a committed upgrade after a verification read abort without repeating it', async ({
  page,
  context,
}) => {
  await openLegacy(page);
  await createLegacyTask(page, 'Task survives unreadable upgrade result');
  const candidate = await context.newPage();
  await openProbe(candidate);
  const before = await prepare(candidate);
  await start(candidate, 'read-abort');
  await expectPhase(candidate, 'failed');
  await expect(snapshot(candidate)).rejects.toThrow('Cutover still closed');
  expect(await prepare(candidate)).toEqual(before);
  await expectPhase(candidate, 'ready');
  expect(await candidate.evaluate(() => window.doopCutover.upgrades)).toBe(1);
});

test('rejects a write even at the same generation if its verified incarnation changed', async ({
  page,
  context,
}) => {
  await openLegacy(page);
  const candidate = await context.newPage();
  await openProbe(candidate);
  const before = await prepare(candidate);
  await start(candidate);
  await expectPhase(candidate, 'ready');
  const { generation } = await candidate.evaluate(() =>
    window.doopCutover.generation(),
  );
  await candidate.evaluate(() => window.doopCutover.changeIncarnationForTest());
  await expect(
    candidate.evaluate(
      (epoch) => window.doopCutover.addTask('wrong-incarnation', epoch),
      generation,
    ),
  ).rejects.toThrow('Compatibility authority changed');
  expect(await snapshot(candidate)).toEqual(before);
});

test('an isolated Chromium browser crash aborts a staged cutover and restart preserves the version barrier', async ({
  browserName,
}, testInfo) => {
  test.skip(
    browserName !== 'chromium',
    'Chromium CDP crash in a separate persistent profile',
  );
  const profile = testInfo.outputPath('disposable-profile');
  let context = await chromium.launchPersistentContext(profile, {
    headless: true,
  });
  try {
    const legacy = await context.newPage();
    await openLegacy(legacy);
    await createLegacyTask(legacy, 'Task survives browser crash');
    const candidate = await context.newPage();
    await openProbe(candidate);
    const before = await prepare(candidate);
    await start(candidate, 'hold');
    await expectPhase(candidate, 'staged');
    await expect(snapshot(candidate)).rejects.toThrow('Cutover still closed');
    const cdp = await context.newCDPSession(candidate);
    const closed = context.waitForEvent('close', { timeout: 15_000 });
    await cdp.send('Browser.crash').catch(() => undefined);
    await closed;

    context = await chromium.launchPersistentContext(profile, {
      headless: true,
    });
    const recovered = await context.newPage();
    await openProbe(recovered);
    try {
      expect(await prepare(recovered)).toEqual(before);
    } finally {
      const versions = await recovered.evaluate(() => ({
        catalog: window.doopCutover.discoveredVersion,
        opened: window.doopCutover.openedVersion,
      }));
      await testInfo.attach('post-crash-versions.json', {
        body: JSON.stringify(versions),
        contentType: 'application/json',
      });
      console.log('Post-crash IndexedDB versions:', JSON.stringify(versions));
    }
    await expectPhase(recovered, 'prepared');
    await expect(
      recovered.evaluate(() => window.doopCutover.readOnlyV6()),
    ).rejects.toThrow('Expected actual opened version 6');
    await start(recovered);
    await expectPhase(recovered, 'ready');
    expect(await snapshot(recovered)).toEqual(before);
    await context.close();

    context = await chromium.launchPersistentContext(profile, {
      headless: true,
    });
    const staleBundle = await context.newPage();
    await observeLegacy(staleBundle);
    await expectLegacyReopenRejected(staleBundle);
    const latest = await context.newPage();
    await openProbe(latest);
    expect(await prepare(latest)).toEqual(before);
    await expectPhase(latest, 'ready');
    // This application has no service worker or a supported cold offline path.
    await context.setOffline(true);
    const offline = await context.newPage();
    await expect(offline.goto(origin + '/tasks')).rejects.toThrow(
      /INTERNET_DISCONNECTED|OFFLINE/,
    );
  } finally {
    await context.close();
  }
});

for (const boundary of ['blocked', 'committed-unverified'] as const) {
  test(
    'an isolated Chromium process crash at ' +
      boundary +
      ' preserves data without claiming readiness',
    async ({ browserName }, testInfo) => {
      test.skip(
        browserName !== 'chromium',
        'Chromium CDP crash in a separate persistent profile',
      );
      const profile = testInfo.outputPath('disposable-profile');
      let context = await chromium.launchPersistentContext(profile, {
        headless: true,
      });
      try {
        const legacy = await context.newPage();
        const blocked = boundary === 'blocked';
        await openLegacy(legacy, blocked);
        await createLegacyTask(legacy, 'Preserved at ' + boundary);
        const candidate = await context.newPage();
        await openProbe(candidate);
        const before = await prepare(candidate);
        await start(candidate, blocked ? 'none' : 'hold-after-commit');
        await expectPhase(candidate, boundary);
        await expect(snapshot(candidate)).rejects.toThrow(
          'Cutover still closed',
        );
        const cdp = await context.newCDPSession(candidate);
        const closed = context.waitForEvent('close', { timeout: 15_000 });
        await cdp.send('Browser.crash').catch(() => undefined);
        await closed;

        context = await chromium.launchPersistentContext(profile, {
          headless: true,
        });
        const recovered = await context.newPage();
        await openProbe(recovered);
        expect(await prepare(recovered)).toEqual(before);
        if (blocked) {
          await expectPhase(recovered, 'prepared');
          await expect(
            recovered.evaluate(() => window.doopCutover.readOnlyV6()),
          ).rejects.toThrow('Expected actual opened version 6');
          await start(recovered);
        } else {
          expect(
            await recovered.evaluate(() => window.doopCutover.upgrades),
          ).toBe(0);
        }
        await expectPhase(recovered, 'ready');
        expect(await snapshot(recovered)).toEqual(before);
        const staleBundle = await context.newPage();
        await observeLegacy(staleBundle);
        await expectLegacyReopenRejected(staleBundle);
      } finally {
        await context.close();
      }
    },
  );
}
