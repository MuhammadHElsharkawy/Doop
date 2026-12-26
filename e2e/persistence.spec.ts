import { expect, test } from '@playwright/test';
import { storeNames } from '../src/app/core/workspace-v6/candidate-layout';

test('opens the workspace database and creates the occurrence constraint', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(page.getByText('Opening local workspace storage…')).toBeHidden();

  const schema = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('doop-development-v6', 6);
      request.onupgradeneeded = () => request.transaction?.abort();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const occurrence = db
        .transaction('completions')
        .objectStore('completions')
        .index('occurrence');
      return {
        version: db.version,
        stores: Array.from(db.objectStoreNames),
        unique: occurrence.unique,
      };
    } finally {
      db.close();
    }
  });

  expect(schema).toEqual({
    version: 6,
    stores: [...storeNames].sort(),
    unique: true,
  });
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('shows an Arabic storage failure and recovers using the keyboard', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'doop.preferences',
      JSON.stringify({
        appearance: 'system',
        theme: 'emerald',
        language: 'ar',
      }),
    );
    const open = IDBFactory.prototype.open;
    const openGate = { fail: true };
    window.addEventListener('doop-test-enable-storage', () => {
      openGate.fail = false;
    });
    IDBFactory.prototype.open = function (name, version) {
      if (name === 'doop-development-v6' && openGate.fail) {
        throw new DOMException('Database unavailable', 'SecurityError');
      }
      return open.call(this, name, version);
    };
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(
    page.getByRole('alert').filter({ hasText: 'تعذّر على Doop فتح بيانات' }),
  ).toBeVisible();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('doop-test-enable-storage'));
  });
  await page
    .getByRole('button', { name: 'إعادة محاولة فتح التخزين' })
    .press('Enter');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'نظرة عامة' })).toBeVisible();
  await expect(page.getByRole('main')).toBeFocused();
  await expect(
    page.getByRole('region', { name: 'ملخّص اليوم', exact: true }),
  ).toBeVisible();
});

test('copies an open v1 source without upgrading or mutating it', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const old = indexedDB.open('doop-workspace', 1);
    old.onupgradeneeded = () => {
      for (const store of [
        'tasks',
        'habits',
        'schedules',
        'completions',
        'sessions',
        'activeSession',
        'cycle',
        'settings',
      ]) {
        old.result.createObjectStore(store, { keyPath: 'id' });
      }
    };
    old.onsuccess = () => {
      window.addEventListener('release-legacy-db', () => old.result.close(), {
        once: true,
      });
    };
  });
  await page.goto('/?developmentWorkspace=legacy-copy');
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(page.getByText('Opening local workspace storage…')).toBeHidden();
  const version = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const copy = indexedDB.open('doop-workspace');
        copy.onerror = () => reject(copy.error);
        copy.onsuccess = () => {
          resolve(copy.result.version);
          copy.result.close();
        };
      }),
  );
  expect(version).toBe(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.evaluate(() =>
    window.dispatchEvent(new Event('release-legacy-db')),
  );
});

test('keeps the migration warning and source data when a legacy upgrade fails', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const old = indexedDB.open('doop-workspace', 2);
    old.onupgradeneeded = () => {
      for (const name of [
        'tasks',
        'habits',
        'schedules',
        'completions',
        'sessions',
        'activeSession',
        'cycle',
        'settings',
      ]) {
        const store = old.result.createObjectStore(name, { keyPath: 'id' });
        if (name === 'schedules')
          store.add({
            id: 'legacy-schedule',
            habitId: 'missing-habit',
            weekdays: [1],
            effectiveFrom: '2024-05-01',
            effectiveTo: null,
            createdAt: '2024-05-01T10:00:00.000Z',
          });
      }
    };
    old.onsuccess = () => old.result.close();
  });
  await page.goto('/?developmentWorkspace=legacy-copy');
  const alert = page
    .getByRole('alert')
    .filter({ hasText: 'Your previous data is still intact.' });
  await expect(alert).toContainText('Your previous data is still intact.');
  await page.getByRole('button', { name: 'Retry storage' }).press('Enter');
  await expect(alert).toContainText('Your previous data is still intact.');
  await expect(page.getByRole('main')).toBeFocused();
  const stored = await page.evaluate(
    () =>
      new Promise<{ version: number; count: number }>((resolve, reject) => {
        const old = indexedDB.open('doop-workspace', 2);
        old.onerror = () => reject(old.error);
        old.onsuccess = () => {
          const db = old.result;
          const count = db
            .transaction('schedules')
            .objectStore('schedules')
            .count();
          count.onsuccess = () => {
            resolve({ version: db.version, count: count.result });
            db.close();
          };
          count.onerror = () => {
            db.close();
            reject(count.error);
          };
        };
      }),
  );
  expect(stored).toEqual({ version: 2, count: 1 });
});
