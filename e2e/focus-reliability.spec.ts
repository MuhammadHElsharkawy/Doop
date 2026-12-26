import { expect, test, type Page } from '@playwright/test';
import { readFocus } from './focus-native';
import type { WorkspaceRecords } from '../src/app/core/domain/workspace-records';

async function readStore<K extends keyof FocusRecords>(page: Page, name: K) {
  const { active, sessions, cycle } = await readFocus(page);
  const records: FocusRecords = {
    activeSession: active,
    sessions,
    cycle: cycle.map((row) => ({ ...row, id: 'cycle' })),
  };
  return records[name];
}

type FocusRecords = {
  activeSession: WorkspaceRecords['activeSession'][];
  sessions: WorkspaceRecords['sessions'][];
  cycle: WorkspaceRecords['cycle'][];
};

async function running(page: Page) {
  await page.goto('/focus');
  await control(page, 'Start').click();
  await expect(control(page, 'Pause')).toBeVisible();
}

function control(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

for (const hours of [-1, 1]) {
  test(
    'wall clock jump ' +
      hours +
      ' keeps verified time for review without saving a session',
    async ({ page }) => {
      const start = Date.parse('2026-11-23T12:00:00Z');
      await page.clock.install({ time: new Date(start) });
      await running(page);
      const [initial] = await readStore(page, 'activeSession');
      await page.clock.fastForward(60_000);
      await page.clock.setSystemTime(new Date(start + hours * 3_600_000));
      await page.clock.fastForward(500);
      await expect(page.getByText('Session timing is uncertain')).toBeVisible();
      const [pending] = await readStore(page, 'activeSession');
      expect(pending.sessionId).toBe(initial.sessionId);
      expect(pending.accumulatedActiveMs).toBeLessThan(65_000);
      expect(await readStore(page, 'sessions')).toEqual([]);
      expect(await readStore(page, 'cycle')).toEqual([]);
      await page.reload();
      await expect(page.getByText('Session timing is uncertain')).toBeVisible();
      expect((await readStore(page, 'activeSession'))[0]).toEqual(pending);
    },
  );
}

test('a second tab preserves review when both clocks jump without a verified witness', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    const browserWindow: Window = window;
    const schedule = browserWindow.setInterval.bind(browserWindow);
    browserWindow.setInterval = (
      handler: TimerHandler,
      delay?: number,
      ...args: unknown[]
    ) => (delay === 250 ? 0 : schedule(handler, delay, ...args));
  });
  await running(page);
  const [active] = await readStore(page, 'activeSession');
  const jumpClock = () => {
    const wall = Date.now.bind(Date);
    Date.now = () => wall() + 3_600_000;
  };
  await page.evaluate(jumpClock);
  const peer = await context.newPage();
  await peer.addInitScript(jumpClock);
  await peer.goto('/focus');
  await expect(peer.getByText('Session timing is uncertain')).toBeVisible();
  expect((await readStore(peer, 'activeSession'))[0].sessionId).toBe(
    active.sessionId,
  );
  expect(await readStore(peer, 'sessions')).toEqual([]);
});

test('two open tabs update each other after committed start, pause and resume', async ({
  page,
  context,
}) => {
  const peer = await context.newPage();
  await peer.goto('/focus');
  await expect(control(peer, 'Start')).toBeVisible();
  await running(page);
  await expect(control(peer, 'Pause')).toBeVisible();
  await control(peer, 'Pause').click();
  await expect(control(page, 'Resume')).toBeVisible();
  await control(page, 'Resume').click();
  await expect(control(peer, 'Pause')).toBeVisible();
});

test('a missed notification cannot apply stale pause or resume and visible polling reconciles', async ({
  page,
  context,
}) => {
  await running(page);
  const peer = await context.newPage();
  await peer.addInitScript(() => {
    const Channel = window.BroadcastChannel;
    window.BroadcastChannel = class extends Channel {
      override get onmessage() {
        return super.onmessage;
      }
      override set onmessage(handler) {
        super.onmessage = (event) => {
          if (event.data !== 'changed') handler?.call(this, event);
        };
      }
    };
    const browserWindow: Window = window;
    const schedule = browserWindow.setInterval.bind(browserWindow);
    browserWindow.setInterval = (
      handler: TimerHandler,
      delay?: number,
      ...args: unknown[]
    ) => {
      if (delay === 250 && typeof handler === 'function') {
        window.addEventListener('test-tick', () => handler());
        return 0;
      }
      return schedule(handler, delay, ...args);
    };
  });
  await peer.goto('/focus');
  await expect(control(peer, 'Pause')).toBeVisible();
  await control(page, 'Pause').click();
  await expect(control(page, 'Resume')).toBeVisible();
  await control(page, 'Resume').click();
  await expect(control(page, 'Pause')).toBeVisible();
  const [newRun] = await readStore(page, 'activeSession');
  await control(peer, 'Pause').dispatchEvent('click');
  await expect(
    peer.getByText('The timer changed in another tab.', { exact: false }),
  ).toBeVisible();
  expect((await readStore(page, 'activeSession'))[0]).toEqual(newRun);
  await control(page, 'Pause').click();
  await expect(control(page, 'Resume')).toBeVisible();
  await peer.evaluate(() => {
    const clock = performance.now.bind(performance);
    const wall = Date.now.bind(Date);
    performance.now = () => clock() + 3000;
    Date.now = () => wall() + 3000;
    window.dispatchEvent(new Event('test-tick'));
  });
  await expect(control(peer, 'Resume')).toBeVisible();
  await control(page, 'Resume').click();
  await expect(control(page, 'Pause')).toBeVisible();
  await control(peer, 'Resume').dispatchEvent('click');
  await expect(control(peer, 'Pause')).toBeVisible();
  await expect(
    peer.getByText('The timer changed in another tab.', { exact: false }),
  ).toBeVisible();
});

test('reopening after midnight and a zone change preserves evidence without completing', async ({
  page,
  context,
}) => {
  test.skip(
    context.browser()?.browserType().name() !== 'chromium',
    'Chromium timezone override',
  );
  const original = await context.newCDPSession(page);
  await original.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  await page.clock.setFixedTime(new Date('2026-11-23T23:50:00Z'));
  await running(page);
  const active = await readStore(page, 'activeSession');
  await page.close();
  const reopened = await context.newPage();
  const destination = await context.newCDPSession(reopened);
  await destination.send('Emulation.setTimezoneOverride', {
    timezoneId: 'America/Los_Angeles',
  });
  await reopened.clock.setFixedTime(new Date('2026-11-24T01:00:00Z'));
  await reopened.goto('/focus');
  await expect(reopened.getByText('Session timing is uncertain')).toBeVisible();
  await reopened.reload();
  await expect(reopened.getByText('Session timing is uncertain')).toBeVisible();
  expect(await readStore(reopened, 'activeSession')).toEqual(active);
  expect(await readStore(reopened, 'sessions')).toEqual([]);
  expect(await readStore(reopened, 'cycle')).toEqual([]);
  await control(reopened, 'Discard unverified session').press('Enter');
  await expect(control(reopened, 'Start')).toBeFocused();
  expect(await readStore(reopened, 'activeSession')).toEqual([]);
});

test('retrying a failed pause cannot overwrite a newer running revision', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (
        this.name === 'deviceLocal' &&
        key === 'focus-runtime:1' &&
        value?.active?.status === 'paused'
      )
        throw new DOMException('Full', 'QuotaExceededError');
      return put.call(this, value, key);
    };
  });
  await running(page);
  await control(page, 'Pause').click();
  const retry = control(page, 'Retry timer action');
  await expect(retry).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        if (
          location.hostname !== '127.0.0.1' &&
          location.hostname !== 'localhost'
        )
          throw new Error('Use a disposable loopback workspace.');
        const open = indexedDB.open('doop-development-v6', 6);
        open.onupgradeneeded = () => open.transaction?.abort();
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('deviceLocal', 'readwrite');
          const store = tx.objectStore('deviceLocal');
          const key = 'focus-runtime:1';
          const read = store.get(key);
          read.onsuccess = () => {
            const row = read.result;
            const revision = crypto.randomUUID();
            row.revision = revision;
            row.active.timing.revision = revision;
            store.put(row, key);
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            reject(tx.error);
          };
        };
      }),
  );
  const [latest] = await readStore(page, 'activeSession');
  await retry.press('Enter');
  await expect(
    page.getByText('The timer changed in another tab.', { exact: false }),
  ).toBeVisible();
  await expect(control(page, 'Check timing again')).toBeFocused();
  expect((await readStore(page, 'activeSession'))[0]).toEqual(latest);
});

test('failed completion rolls back all stores and keyboard retry preserves then restores focus', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add;
    let failures = 2;
    IDBObjectStore.prototype.add = function (value, key) {
      if (this.name === 'sessions' && failures-- > 0)
        throw new DOMException('Full', 'QuotaExceededError');
      return add.call(this, value, key);
    };
  });
  await page.clock.install();
  await running(page);
  const active = await readStore(page, 'activeSession');
  await page.clock.fastForward(26 * 60_000);
  const retry = control(page, 'Retry timer action');
  await expect(retry).toBeVisible();
  expect(await readStore(page, 'activeSession')).toEqual(active);
  expect(await readStore(page, 'sessions')).toEqual([]);
  expect(await readStore(page, 'cycle')).toEqual([]);
  await retry.press('Enter');
  await expect(retry).toHaveAttribute('aria-disabled', 'false');
  await expect(retry).toBeFocused();
  await retry.press('Enter');
  await expect(control(page, 'Start break')).toBeFocused();
  expect(await readStore(page, 'activeSession')).toEqual([]);
  expect(await readStore(page, 'sessions')).toMatchObject([
    {
      endedAt: new Date(
        Date.parse(active[0].startedAt) + 1500000,
      ).toISOString(),
      status: 'completed',
      actualDurationSeconds: 1500,
      plannedDurationSeconds: 1500,
    },
  ]);
  expect(await readStore(page, 'cycle')).toMatchObject([
    { id: 'cycle', completedFocusSessions: 1, pendingBreak: 'short' },
  ]);
});

test('invalid persisted anchors show a distinct error and the original record is preserved', async ({
  page,
}) => {
  await page.goto('/focus');
  await expect(control(page, 'Start')).toBeVisible();
  const invalid = await page.evaluate(async () => {
    const row = {
      id: 'active',
      sessionId: 'invalid',
      type: 'timer',
      status: 'running',
      startedAt: '2026-01-01T12:00:00.000Z',
      resumedAt: '2026-01-01T11:00:00.000Z',
      accumulatedActiveMs: 0,
      plannedDurationMs: 1500000,
      taskId: null,
      taskTitleSnapshot: null,
    };
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('doop-development-v6', 6);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('deviceLocal', 'readwrite');
        tx.objectStore('deviceLocal').put(
          row,
          'application:focus-checkpoint:1',
        );
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      };
    });
    return row;
  });
  await page.reload();
  await expect(
    page.getByRole('alert').filter({ hasText: 'inconsistent timing data' }),
  ).toBeVisible();
  await expect(control(page, 'Retry timer action')).toHaveCount(0);
  expect(await readStore(page, 'activeSession')).toEqual([invalid]);
  expect(await readStore(page, 'sessions')).toEqual([]);
});
