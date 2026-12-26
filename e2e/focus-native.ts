import type { Page } from '@playwright/test';
import type {
  ActiveSession,
  FocusSession,
  PomodoroCycle,
} from '../src/app/core/domain/workspace-records';

export function readFocus(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('doop-development-v6', 6);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const tx = db.transaction([
        'control',
        'deviceLocal',
        'sessions',
        'focusTombstones',
      ]);
      function result<T>(request: IDBRequest<T>) {
        return new Promise<T>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      }
      const [runtime, head, rows, tombstones, checkpoint] = await Promise.all([
        result(tx.objectStore('deviceLocal').get('focus-runtime:1')),
        result(tx.objectStore('control').get('head')),
        result(tx.objectStore('sessions').getAll()),
        result(tx.objectStore('focusTombstones').getAll()),
        result(
          tx.objectStore('deviceLocal').get('application:focus-checkpoint:1'),
        ),
      ]);
      const active: ActiveSession | null =
        runtime?.active ?? checkpoint ?? null;
      const cycle: Omit<PomodoroCycle, 'id'> | null = head.data.focusCycle;
      return {
        active: active ? [active] : [],
        sessions: rows.map(({ value }): FocusSession => value),
        cycle: cycle ? [cycle] : [],
        tombstones: tombstones.map(
          ({ value }: { value: { sessionId: string } }) => value,
        ),
      };
    } finally {
      db.close();
    }
  });
}
