import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  isLocalDate,
  type LocalDate,
} from '../../src/app/core/clock/local-date';
import {
  habitActivityOn,
  scheduleOn,
  weekdayOf,
} from '../../src/app/core/domain/habit-history';
import {
  adoptLegacy,
  decodePortable,
  encodeV3,
  isTarget,
  quantity,
  targetOn,
  type BackupV3,
  type DailyTotal,
  type TargetVersion,
} from './contract';

interface Head {
  id: 'head';
  contract: 'h4d-measurable-preview';
  fence: number;
  workspace: BackupV3['workspace'];
  base: BackupV3['base'];
}

interface Receipt {
  id: string;
  intent: string;
  result: DailyTotal;
}

interface PreviewSchema extends DBSchema {
  head: { key: string; value: Head };
  targets: { key: string; value: TargetVersion };
  totals: {
    key: string;
    value: DailyTotal;
    indexes: { byDate: [string, string] };
  };
  receipts: { key: string; value: Receipt };
}

const stores = ['head', 'targets', 'totals', 'receipts'] as const;
const contract = 'h4d-measurable-preview' as const;
const emptyBase = (): BackupV3['base'] => ({
  format: 'doop-backup',
  version: 2,
  exportedAt: '2026-03-09T12:00:00.000Z' as BackupV3['base']['exportedAt'],
  tasks: [],
  habits: [],
  schedules: [],
  completions: [],
  sessions: [],
  settings: {
    preferences: { appearance: 'system', theme: 'emerald', language: 'en' },
    workspace: null,
  },
});

function requireFence(head: Head | undefined, expected: number): Head {
  if (!head || head.contract !== contract || head.fence !== expected)
    throw new Error('Stale workspace');
  return head;
}

function increment(value: number): number {
  if (value >= Number.MAX_SAFE_INTEGER) throw new Error('Revision exhausted');
  return value + 1;
}

export class MeasurablePreview {
  private constructor(private readonly db: IDBPDatabase<PreviewSchema>) {}

  static async open(name: string): Promise<MeasurablePreview> {
    if (!/^doop-h4d-[0-9a-f-]{36}$/.test(name))
      throw new Error('Disposable name required');
    if (
      typeof location !== 'undefined' &&
      location.origin !== 'http://127.0.0.1:4380'
    )
      throw new Error('Disposable origin required');
    const db = await openDB<PreviewSchema>(name, 6, {
      upgrade(db, previous, _version, tx) {
        if (previous !== 0) {
          tx.abort();
          return;
        }
        void db.createObjectStore('head', { keyPath: 'id' }).add({
          id: 'head',
          contract,
          fence: 0,
          workspace: { id: name, generation: 0, revision: 0 },
          base: emptyBase(),
        });
        db.createObjectStore('targets', { keyPath: 'id' });
        db.createObjectStore('totals', { keyPath: 'id' }).createIndex(
          'byDate',
          ['habitId', 'date'],
          { unique: true },
        );
        db.createObjectStore('receipts', { keyPath: 'id' });
      },
    });
    try {
      if (
        db.version !== 6 ||
        db.objectStoreNames.length !== stores.length ||
        !stores.every((store) => db.objectStoreNames.contains(store)) ||
        (await db.get('head', 'head'))?.contract !== contract
      )
        throw new Error('Unverified disposable contract');
      db.addEventListener('versionchange', () => db.close());
      return new MeasurablePreview(db);
    } catch (error) {
      db.close();
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  async snapshot(): Promise<{ fence: number; backup: BackupV3 }> {
    const tx = this.db.transaction(['head', 'targets', 'totals'], 'readonly');
    const [head, targets, totals] = await Promise.all([
      tx.objectStore('head').get('head'),
      tx.objectStore('targets').getAll(),
      tx.objectStore('totals').getAll(),
      tx.done,
    ]);
    if (!head || head.contract !== contract)
      throw new Error('Missing workspace');
    return {
      fence: head.fence,
      backup: {
        format: 'doop-backup',
        version: 3,
        workspace: head.workspace,
        base: head.base,
        targets,
        totals,
      },
    };
  }

  async export(signal?: AbortSignal): Promise<Blob> {
    const { backup } = await this.snapshot();
    return encodeV3(backup, signal);
  }

  async restore(file: Blob, expected: number, abort = false): Promise<void> {
    const decoded = await decodePortable(file);
    if (!decoded.ok) throw new Error(decoded.reason);
    await this.replace(
      expected,
      (head) =>
        decoded.backup.version === 3
          ? decoded.backup
          : adoptLegacy(decoded.backup, {
              id: head.workspace.id,
              generation: increment(head.workspace.generation),
              revision: increment(head.workspace.revision),
            }),
      abort,
    );
  }

  async reset(expected: number): Promise<void> {
    await this.replace(expected, (head) =>
      adoptLegacy(emptyBase(), {
        id: head.workspace.id,
        generation: increment(head.workspace.generation),
        revision: increment(head.workspace.revision),
      }),
    );
  }

  private async replace(
    expected: number,
    contents: (head: Head) => BackupV3,
    abort = false,
  ): Promise<void> {
    const tx = this.db.transaction(stores, 'readwrite');
    const completion = tx.done.catch((error: unknown) => error);
    try {
      const head = requireFence(
        await tx.objectStore('head').get('head'),
        expected,
      );
      const { workspace, base, targets, totals } = contents(head);
      await Promise.all([
        tx.objectStore('targets').clear(),
        tx.objectStore('totals').clear(),
        tx.objectStore('receipts').clear(),
      ]);
      await Promise.all([
        ...targets.map((row) => tx.objectStore('targets').add(row)),
        ...totals.map((row) => tx.objectStore('totals').add(row)),
        tx
          .objectStore('head')
          .put({ ...head, fence: increment(head.fence), workspace, base }),
      ]);
      if (abort) throw new Error('Injected transaction abort');
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* Transaction already closed. */
      }
      await completion;
      throw error;
    }
  }

  async setTarget(
    expected: number,
    row: TargetVersion,
    today: LocalDate,
  ): Promise<void> {
    const tx = this.db.transaction(['head', 'targets'], 'readwrite');
    const completion = tx.done.catch((error: unknown) => error);
    try {
      const [record, all] = await Promise.all([
        tx.objectStore('head').get('head'),
        tx.objectStore('targets').getAll(),
      ]);
      const head = requireFence(record, expected);
      const habit = head.base.habits.find(({ id }) => id === row.habitId);
      const versions = all.filter((target) => target.habitId === row.habitId);
      const previous = targetOn(versions, today);
      const highestRevision = versions.reduce(
        (highest, version) => Math.max(highest, version.revision),
        0,
      );
      if (
        !habit ||
        habit.deletedAt !== null ||
        !previous ||
        !isTarget(row) ||
        row.from !== today ||
        versions.some((version) => version.from > today) ||
        row.revision !== increment(highestRevision) ||
        row.unit.id !== previous.unit.id ||
        row.unit.label !== previous.unit.label
      )
        throw new Error('Invalid target edit');
      await tx.objectStore('targets').add(row);
      await tx.objectStore('head').put({
        ...head,
        workspace: {
          ...head.workspace,
          revision: increment(head.workspace.revision),
        },
      });
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* Transaction already closed. */
      }
      await completion;
      throw error;
    }
  }

  async log(
    input: {
      operation: string;
      fence: number;
      habitId: string;
      date: LocalDate;
      targetId: string;
      scheduleId: string;
      amount: number;
      mode: { kind: 'add' } | { kind: 'edit'; revision: number };
    },
    today: LocalDate,
  ): Promise<DailyTotal> {
    const tx = this.db.transaction(stores, 'readwrite');
    const completion = tx.done.catch((error: unknown) => error);
    const {
      operation,
      fence,
      habitId,
      date,
      targetId,
      scheduleId,
      amount,
      mode,
    } = input;
    const intent = JSON.stringify([
      habitId,
      date,
      targetId,
      scheduleId,
      amount,
      mode.kind,
      mode.kind === 'edit' ? mode.revision : null,
    ]);
    try {
      const head = requireFence(
        await tx.objectStore('head').get('head'),
        fence,
      );
      if (
        !isLocalDate(date) ||
        !isLocalDate(today) ||
        !operation ||
        operation.length > 128 ||
        !quantity(amount) ||
        (mode.kind === 'add' && amount === 0)
      )
        throw new Error('Invalid quantity or operation');
      const receipt = await tx.objectStore('receipts').get(operation);
      if (receipt) {
        if (receipt.intent !== intent)
          throw new Error('Operation identity conflict');
        await tx.done;
        return receipt.result;
      }
      const habit = head.base.habits.find(({ id }) => id === habitId);
      const schedule = scheduleOn(
        head.base.schedules.filter((row) => row.habitId === habitId),
        date,
      );
      const [versions, previous] = await Promise.all([
        tx.objectStore('targets').getAll(),
        tx.objectStore('totals').index('byDate').get([habitId, date]),
      ]);
      const target = targetOn(
        versions.filter((row) => row.habitId === habitId),
        date,
      );
      if (
        !habit ||
        habit.deletedAt !== null ||
        date > today ||
        habitActivityOn(habit, date) !== 'active' ||
        schedule?.id !== scheduleId ||
        !schedule.weekdays.includes(weekdayOf(date)) ||
        target?.id !== targetId
      )
        throw new Error('Ineligible or changed occurrence');
      if (mode.kind === 'edit' && mode.revision !== (previous?.revision ?? 0))
        throw new Error('Stale total');
      const total =
        mode.kind === 'add' ? (previous?.total ?? 0) + amount : amount;
      if (!quantity(total)) throw new Error('Quantity overflow');
      const result: DailyTotal = {
        id: previous?.id ?? crypto.randomUUID(),
        habitId,
        date,
        targetId,
        total,
        revision: increment(previous?.revision ?? 0),
      };
      await Promise.all([
        tx.objectStore('totals').put(result),
        tx.objectStore('receipts').add({ id: operation, intent, result }),
        tx.objectStore('head').put({
          ...head,
          workspace: {
            ...head.workspace,
            revision: increment(head.workspace.revision),
          },
        }),
      ]);
      await tx.done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* Transaction already closed. */
      }
      await completion;
      throw error;
    }
  }
}
