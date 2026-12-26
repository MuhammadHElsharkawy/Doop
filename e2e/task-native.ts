import type { Locator, Page } from '@playwright/test';
import type { Task } from '../src/app/core/domain/workspace-records';

export async function commitInlineDate(field: Locator, value: string) {
  await field.fill(value);
  // Windows WebKit can use a text field for date inputs. Its change event
  // commits on blur, while Playwright's native date fill commits immediately.
  if (
    await field.evaluate(
      (node) => node instanceof HTMLInputElement && node.type === 'text',
    )
  )
    await field.blur();
}

export function readNativeTasks(page: Page): Promise<Task[]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('doop-development-v6', 6);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => request.transaction?.abort();
    });
    try {
      return await new Promise<Task[]>((resolve, reject) => {
        const request = db.transaction('tasks').objectStore('tasks').getAll();
        request.onsuccess = () =>
          resolve(
            request.result.flatMap(({ value, values }) => values ?? [value]),
          );
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  });
}

export function advanceNativeGeneration(page: Page): Promise<void> {
  return page.evaluate(async () => {
    if (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost')
      throw new Error('Use a disposable loopback workspace for fixture writes');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('doop-development-v6', 6);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => request.transaction?.abort();
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('control', 'readwrite');
        const store = tx.objectStore('control');
        const request = store.get('head');
        request.onsuccess = () => {
          const current = request.result;
          store.put(
            {
              ...current,
              generation: current.generation + 1,
              revision: current.revision + 1,
            },
            'head',
          );
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
}
