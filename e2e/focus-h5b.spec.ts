import { chromium, expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const uncertain = (page: Page) => page.getByText('Session timing is uncertain');

async function start(page: Page) {
  await page.goto('/focus');
  await button(page, 'Start').click();
  await expect(button(page, 'Pause')).toBeVisible();
}

test('running refresh with no witness keeps the timer uncertain across a backward and forward clock jump', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-03-09T20:00:00Z') });
  await start(page);
  await page.clock.fastForward(65_000);
  await page.clock.setSystemTime(new Date('2026-03-09T19:00:00Z'));
  await page.reload();
  await expect(uncertain(page)).toBeVisible();
  await page.clock.setSystemTime(new Date('2026-03-12T20:00:00Z'));
  await button(page, 'Check timing again').press('Enter');
  await expect(uncertain(page)).toBeVisible();
  await expect(button(page, 'Start break')).toHaveCount(0);
  await expect(page.getByText('No sessions saved yet.')).toBeVisible();
  await button(page, 'Discard unverified session').press('Enter');
  await expect(button(page, 'Start')).toBeFocused();
  await expect(page.getByText('Pomodoros in this cycle: 0 of 4')).toBeVisible();
});

test('a cold break stays unresolved until Skip and retains the completed focus record', async ({
  page,
}) => {
  await page.clock.install();
  await start(page);
  await page.clock.fastForward(26 * 60_000);
  await button(page, 'Start break').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.reload();
  await expect(uncertain(page)).toBeVisible();
  await button(page, 'Skip break').press('Enter');
  await expect(button(page, 'Start')).toBeFocused();
  await expect(page.getByText('Pomodoros in this cycle: 1 of 4')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Focus history' }).getByRole('listitem'),
  ).toHaveCount(1);
});

test('retry reconciles a committed completion whose acknowledgement was lost', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add;
    const listen = IDBTransaction.prototype.addEventListener;
    const unacknowledged = new WeakSet<IDBTransaction>();
    let injected = false;
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === 'sessions' && !injected) {
        injected = true;
        unacknowledged.add(this.transaction);
      }
      return add.apply(this, args);
    };
    IDBTransaction.prototype.addEventListener = function (
      this: IDBTransaction,
      type: string,
      callback: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) {
      if (
        type !== 'complete' ||
        this.mode !== 'readwrite' ||
        !this.objectStoreNames.contains('sessions') ||
        typeof callback !== 'function'
      ) {
        return listen.call(this, type, callback, options);
      }
      return listen.call(
        this,
        type,
        (event) => {
          if (unacknowledged.has(this)) this.dispatchEvent(new Event('error'));
          else callback.call(this, event);
        },
        { once: true },
      );
    };
  });
  await page.clock.install();
  await start(page);
  await page.clock.fastForward(26 * 60_000);
  const retry = button(page, 'Retry timer action');
  await expect(retry).toBeVisible();
  await expect(
    page.getByText('Focus session completed and saved.'),
  ).toHaveCount(0);
  await retry.press('Enter');
  await expect(
    page.getByText('Focus session completed and saved.'),
  ).toBeVisible();
  await expect(page.getByText('Pomodoros in this cycle: 1 of 4')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Focus history' }).getByRole('listitem'),
  ).toHaveCount(1);
});

test('uncertain timing review fits an Arabic dark mobile layout', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'doop.preferences',
      JSON.stringify({
        appearance: 'dark',
        theme: 'emerald',
        language: 'ar',
      }),
    );
  });
  await page.goto('/focus');
  await button(page, 'ابدأ').click();
  await expect(button(page, 'إيقاف مؤقت')).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByText('توقيت الجلسة غير مؤكد')).toBeVisible();
  await expect(button(page, 'التحقق من التوقيت مجددًا')).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await button(page, 'استبعاد الجلسة غير المؤكدة').press('Enter');
  await expect(button(page, 'ابدأ')).toBeFocused();
});

test('a real Chromium browser crash leaves the unfinished session for review after restart', async ({
  browserName,
  baseURL,
}, info) => {
  test.skip(
    browserName !== 'chromium' || info.project.name !== 'chromium-desktop',
    'Desktop Chromium process test',
  );
  if (!baseURL || new URL(baseURL).hostname !== '127.0.0.1')
    throw new Error('The crash test requires a disposable loopback origin');
  const profile = info.outputPath('disposable-crash-profile');
  let context = await chromium.launchPersistentContext(profile, { baseURL });
  try {
    const page = context.pages()[0];
    await start(page);
    const cdp = await context.newCDPSession(page);
    await Promise.all([
      context.waitForEvent('close'),
      cdp.send('Browser.crash').catch(() => undefined),
    ]);

    context = await chromium.launchPersistentContext(profile, { baseURL });
    const recovered = context.pages()[0];
    await recovered.clock.setFixedTime(new Date('2099-01-01T00:00:00Z'));
    await recovered.goto('/focus');
    await expect(uncertain(recovered)).toBeVisible();
    await expect(recovered.getByText('No sessions saved yet.')).toBeVisible();
    await button(recovered, 'Discard unverified session').click();
    await expect(
      recovered.getByText('Pomodoros in this cycle: 0 of 4'),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});
