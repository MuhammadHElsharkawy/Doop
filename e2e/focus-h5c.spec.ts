import { expect, test, type Page } from '@playwright/test';

const history = (page: Page) =>
  page.getByRole('region', { name: 'Focus history' });
const save = (page: Page) =>
  page.getByRole('button', { name: 'Save task association', exact: true });

async function fixture(page: Page, arabic = false) {
  await page.goto('/focus');
  await expect(
    page.getByText(
      arabic ? 'لا توجد جلسات محفوظة بعد.' : 'No sessions saved yet.',
    ),
  ).toBeVisible();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('doop-development-v6', 6);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const endedAt = '2026-03-08T00:00:00.000Z';
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['tasks', 'sessions'], 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        for (const [id, title, deletedAt] of [
          ['old', 'Deleted task', endedAt],
          ['new', 'New association', null],
          ['peer', 'Peer association', null],
        ] as const) {
          tx.objectStore('tasks').add(
            {
              ids: [id],
              value: {
                id,
                title,
                deletedAt,
                createdAt: endedAt,
                updatedAt: endedAt,
                dueDate: null,
                expectedSessions: 2,
                priority: 'medium',
                completedAt: null,
                status: 'pending',
              },
            },
            id,
          );
        }
        const session = {
          startedAt: '2026-03-07T23:59:00.000Z',
          endedAt,
          completionLocalDate: '2026-03-08',
          completionTimezoneOffsetMinutes: 0,
          actualDurationSeconds: 60,
          taskId: 'old',
          taskTitleSnapshot: 'Deleted task',
        };
        tx.objectStore('sessions').add(
          {
            value: {
              ...session,
              id: 'watch',
              type: 'stopwatch',
              plannedDurationSeconds: null,
              status: 'completed',
            },
          },
          'watch',
        );
        tx.objectStore('sessions').add(
          {
            value: {
              ...session,
              id: 'focus',
              type: 'timer',
              plannedDurationSeconds: 300,
              status: 'partial',
            },
          },
          'focus',
        );
      });
    } finally {
      db.close();
    }
  });
  await page.reload();
  await expect(
    page
      .getByRole('region', { name: arabic ? 'سجلّ التركيز' : 'Focus history' })
      .getByRole('listitem'),
  ).toHaveCount(2);
}

async function editWatch(page: Page) {
  const row = history(page)
    .getByRole('listitem')
    .filter({ hasText: 'Stopwatch' });
  const trigger = row.getByRole('button', { name: /Change session task/ });
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Change session task' });
  const task = dialog.getByLabel('Task (optional)');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  return { row, trigger, dialog, task };
}

test('reassigns and clears a saved Stopwatch task without editing the recorded session', async ({
  page,
}) => {
  await fixture(page);
  const { row, dialog, task, trigger } = await editWatch(page);
  await expect(row.getByText('Deleted task', { exact: true })).toBeVisible();
  await expect(
    row.getByText('Task is no longer available.', { exact: true }),
  ).toBeVisible();
  await task.selectOption('new');
  await save(page).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(row.getByText('New association', { exact: true })).toBeVisible();
  await expect(row.getByText('Completed', { exact: true })).toBeVisible();
  await expect(
    history(page).getByText('Interrupted', { exact: true }),
  ).toBeVisible();
  await expect(history(page).getByText('Session task updated.')).toBeVisible();
  await page.reload();
  await expect(row.getByText('New association', { exact: true })).toBeVisible();
  await trigger.press('Enter');
  await task.selectOption('');
  await save(page).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByText('New association', { exact: true })).toHaveCount(
    0,
  );
  await expect(history(page).getByRole('listitem')).toHaveCount(2);
});

test('retains a failed selection and prevents a stale tab from overwriting the committed change', async ({
  page,
  context,
}) => {
  await fixture(page);
  const peer = await context.newPage();
  await peer.goto('/focus');
  const current = await editWatch(page);
  const stale = await editWatch(peer);
  await current.task.selectOption('new');
  await stale.task.selectOption('peer');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'sessions') {
        IDBObjectStore.prototype.put = put;
        throw new DOMException('Full', 'QuotaExceededError');
      }
      return put.apply(this, args);
    };
  });
  await save(page).click();
  await expect(current.dialog.getByRole('alert')).toContainText(
    'couldn’t be saved',
  );
  await expect(current.task).toHaveValue('new');
  await current.dialog
    .getByRole('button', { name: 'Retry saving task association' })
    .click();
  await expect(current.dialog).toBeHidden();
  await save(peer).click();
  await expect(stale.dialog.getByRole('alert')).toContainText(
    'changed elsewhere',
  );
  await expect(stale.task).toHaveValue('peer');
  await stale.dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(
    stale.row.getByText('New association', { exact: true }),
  ).toBeVisible();
});

test('preserves sound preferences when the browser has no audio context', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(globalThis, 'AudioContext', { value: undefined }),
  );
  await page.goto('/focus');
  const panel = page.getByRole('region', { name: 'Ambient sound' });
  await panel.getByLabel('Sound', { exact: true }).selectOption('rain');
  await expect(panel.getByRole('status')).toHaveText(
    'Ambient playback is unavailable in this browser.',
  );
  await expect(
    panel.getByRole('button', { name: 'Play sound' }),
  ).toBeDisabled();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const open = indexedDB.open('doop-development-v6', 6);
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        try {
          return await new Promise<string>((resolve, reject) => {
            const read = db
              .transaction('control')
              .objectStore('control')
              .get('head');
            read.onsuccess = () =>
              resolve(read.result?.data.settings.workspace?.ambientSound);
            read.onerror = () => reject(read.error);
          });
        } finally {
          db.close();
        }
      }),
    )
    .toBe('rain');
  await page.reload();
  await expect(panel.getByLabel('Sound', { exact: true })).toHaveValue('rain');
  await expect(
    page.getByRole('button', { name: 'Start', exact: true }),
  ).toBeEnabled();
});

test('keeps the task-assignment dialog usable at 320 px in Arabic Dark', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'doop.preferences',
      JSON.stringify({ appearance: 'dark', theme: 'emerald', language: 'ar' }),
    );
  });
  await fixture(page, true);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark');
  const trigger = page
    .getByRole('button', { name: /^تغيير مهمة الجلسة/ })
    .first();
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'تغيير مهمة الجلسة' });
  await dialog.getByLabel('المهمة (اختيارية)').selectOption('new');
  expect(await dialog.evaluate((node) => node.scrollWidth)).toBeLessThanOrEqual(
    320,
  );
  await dialog
    .getByRole('button', { name: 'حفظ ارتباط المهمة' })
    .press('Enter');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});
