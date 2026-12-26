import {
  openDB,
  unwrap,
  wrap,
  type IDBPDatabase,
  type IDBPTransaction,
} from 'idb';
import { type Mixed } from '../read-only-recovery/mixed-contract';
import {
  decodePortable,
  decodeRecoveryPortable,
  encodePortable,
  encodeRecoveryPortable,
} from './codec';

import {
  collections,
  control,
  local,
  modelFromCandidate,
  protocol,
  storeNames,
  taskIndex,
  uniqueIndexes,
  version,
  type Head,
  type Receipt,
  type Witness,
} from './candidate-layout';
import { readTasks, taskWrites } from './task-packing';

export const origin = 'http://127.0.0.1:4399';
type Tx = IDBPTransaction<unknown, string[], 'readonly' | 'readwrite'>;
export type { Witness } from './candidate-layout';
type Interrupt = 'abort' | 'quota' | 'hold-for-process-test';

function guard(name: string): void {
  if (
    location.origin !== origin ||
    document.querySelector('meta[name="doop-h8a"]')?.getAttribute('content') !==
      origin ||
    !/^doop-h8a-[0-9a-f-]{36}$/.test(name)
  )
    throw new Error('Only disposable H8-A fixture databases are allowed');
}

export async function openFixture(name: string): Promise<NativeWorkspace> {
  guard(name);
  let created = false;
  const db = await openDB(name, version, {
    upgrade(database, previous, _next, tx) {
      if (previous !== 0) {
        tx.abort();
        return;
      }
      for (const store of storeNames) database.createObjectStore(store);
      for (const index of uniqueIndexes)
        tx.objectStore(index.store).createIndex(index.name, index.path, {
          unique: true,
        });
      tx.objectStore(taskIndex.store).createIndex(
        taskIndex.name,
        taskIndex.path,
        {
          unique: true,
          multiEntry: true,
        },
      );
      // These stores use out-of-line keys, including the control marker.
      created = true;
    },
    blocking() {
      db.close();
    },
  });
  try {
    if (
      db.version !== version ||
      [...db.objectStoreNames].sort().join() !== [...storeNames].sort().join()
    )
      throw new Error('Incompatible fixture schema');
    const tx = db.transaction(storeNames);
    const head = (await tx.objectStore(control).get('head')) as
      Head | undefined;
    for (const index of uniqueIndexes) {
      const candidate = tx.objectStore(index.store).index(index.name);
      if (
        !candidate.unique ||
        JSON.stringify(candidate.keyPath) !== JSON.stringify(index.path)
      )
        throw new Error('Incompatible fixture index');
    }
    const taskIds = tx.objectStore('tasks').index('taskIds');
    if (!taskIds.unique || !taskIds.multiEntry || taskIds.keyPath !== 'ids')
      throw new Error('Incompatible task storage index');
    await tx.done;
    if ((!created && !head) || (head && head.protocol !== protocol))
      throw new Error('Missing committed fixture marker');
    return new NativeWorkspace(db);
  } catch (error) {
    db.close();
    throw error;
  }
}

function matches(head: Witness | undefined, expected: Witness | null): boolean {
  if (!head || !expected) return !head && !expected;
  return (
    head.incarnation === expected.incarnation &&
    head.generation === expected.generation &&
    head.revision === expected.revision
  );
}

function headData(model: Mixed): Head['data'] {
  const { settings, exportedAt } = model.base;
  const { habitOrder, focusCycle, focusCueSettings } = model.extensions;
  return {
    workspace: model.workspace,
    settings,
    exportedAt,
    habitOrder,
    focusCycle,
    focusCueSettings,
  };
}

function witness(head: Head): Witness {
  const { incarnation, generation, revision } = head;
  return { incarnation, generation, revision };
}

async function readSnapshot(tx: Tx) {
  const [head, ...rows] = await Promise.all([
    tx.objectStore(control).get('head') as Promise<Head | undefined>,
    ...collections.map(({ name }) => tx.objectStore(name).getAll()),
  ]);
  if (!head || head.protocol !== protocol)
    throw new Error('No committed fixture workspace');
  const byStore = new Map(
    collections.map(({ name }, index) => [name, rows[index]]),
  );
  const model = modelFromCandidate(head, (name) =>
    name === 'tasks'
      ? readTasks(byStore.get(name)!)
      : (byStore.get(name) as { value: unknown }[]).map(({ value }) => value),
  );
  return { model, witness: witness(head) };
}

export class NativeWorkspace {
  constructor(private readonly db: IDBPDatabase) {}

  close(): void {
    this.db.close();
  }

  async snapshot() {
    const tx = this.db.transaction(storeNames);
    try {
      return await readSnapshot(tx);
    } finally {
      await tx.done;
    }
  }

  async export(
    expected?: Witness,
    check?: () => void,
    profile: 'normal' | 'recovery' = 'normal',
  ): Promise<Blob> {
    const baseline = expected && { ...expected };
    const source = await this.snapshot();
    if (baseline && !matches(source.witness, baseline))
      throw new Error('Stale workspace');
    const file =
      profile === 'recovery'
        ? await encodeRecoveryPortable(source.model)
        : encodePortable(source.model, check);
    if (profile === 'normal') await decodePortable(file);
    const current = (await this.db.get(control, 'head')) as Head | undefined;
    if (!matches(current, source.witness)) throw new Error('Stale workspace');
    return file;
  }

  async recover(
    file: Blob,
    expected: Witness | null,
    interrupt?: Interrupt,
    signal?: AbortSignal,
    profile: 'normal' | 'recovery' = 'normal',
    trace?: (phase: string) => void,
  ) {
    const baseline = expected && { ...expected };
    const model = await (profile === 'recovery'
      ? decodeRecoveryPortable(file, signal)
      : decodePortable(file, signal));
    trace?.('decoded');
    signal?.throwIfAborted();
    return this.write(model, baseline, true, undefined, interrupt, trace);
  }

  async mutate(
    expected: Witness,
    model: Mixed,
    operationId: string,
    intent: string,
    interrupt?: Interrupt,
  ) {
    // A harness operation supplies the proposed snapshot and its opaque, exact intent.
    const proposed = structuredClone(model);
    encodePortable(proposed);
    return this.write(
      proposed,
      { ...expected },
      false,
      { operationId, intent },
      interrupt,
    );
  }

  async putDeviceLocalDraft(value: string): Promise<void> {
    await this.db.put(local, value, 'draft');
  }

  async deviceLocalDraft(): Promise<string | undefined> {
    return (await this.db.get(local, 'draft')) as string | undefined;
  }

  private async write(
    model: Mixed,
    expected: Witness | null,
    recover: boolean,
    operation?: { operationId: string; intent: string },
    interrupt?: Interrupt,
    trace?: (phase: string) => void,
  ): Promise<Witness> {
    const tx = this.db.transaction(storeNames, 'readwrite');
    const finished = tx.done;
    // Observe transaction failure even when a particular request rejects first.
    void finished.catch(() => undefined);
    try {
      const controls = tx.objectStore(control);
      const head = (await controls.get('head')) as Head | undefined;
      if (head && head.protocol !== protocol)
        throw new Error('Invalid fixture marker');
      const deviceLocal = tx.objectStore(local);
      if (
        operation &&
        head &&
        expected &&
        head.incarnation === expected.incarnation &&
        head.generation === expected.generation
      ) {
        const existing = (await deviceLocal.get(
          'receipt:' + operation.operationId,
        )) as Receipt | undefined;
        if (existing) {
          if (existing.intent !== operation.intent)
            throw new Error('Operation identity reused');
          await finished;
          return existing.witness;
        }
      }
      if (!matches(head, expected)) throw new Error('Stale workspace');
      if (
        !recover &&
        (!head ||
          model.workspace.lineageId !== head.data.workspace.lineageId ||
          model.workspace.sourceRevision !==
            head.data.workspace.sourceRevision + 1 ||
          model.workspace.snapshotId === head.data.workspace.snapshotId)
      )
        throw new Error('Invalid snapshot provenance');
      const next: Head = {
        protocol,
        incarnation: head?.incarnation ?? crypto.randomUUID(),
        generation: (head?.generation ?? 0) + Number(recover),
        revision: (head?.revision ?? 0) + 1,
        data: headData(model),
      };
      for (const { name, scope, key } of collections) {
        const store = tx.objectStore(name);
        await store.clear();
        const rows = (
          model[scope] as unknown as Record<string, Record<string, unknown>[]>
        )[name];
        const native = unwrap(store);
        if (name === 'tasks') {
          const requests = taskWrites(model.base.tasks);
          let tail: IDBRequest | undefined;
          let queued = 0;
          for (const [taskKey, taskRow] of requests) {
            tail = native.add(taskRow, taskKey);
            if (++queued % 128 === 0) await wrap(tail);
          }
          if (tail && queued % 128 !== 0) await wrap(tail);
        } else
          for (let start = 0; start < rows.length; start += 128) {
            // The last request resolves only after the preceding requests in this
            // transaction. A failed request still aborts the whole transaction.
            let tail: IDBRequest | undefined;
            for (const value of rows.slice(start, start + 128))
              tail = native.add({ value }, String(value[key]));
            if (tail) await wrap(tail);
          }
        if (interrupt && name === 'tasks') {
          if (interrupt === 'quota')
            throw new DOMException(
              'Injected storage failure',
              'QuotaExceededError',
            );
          if (interrupt === 'hold-for-process-test') {
            document.documentElement.dataset['openWrite'] = 'true';
            const deadline = performance.now() + 30_000;
            // Pending native requests keep the uncommitted transaction alive for CDP termination.
            while (performance.now() < deadline) await controls.get('head');
          }
          tx.abort();
          await finished;
        }
      }
      trace?.('rows written');
      if (recover) await deviceLocal.clear();
      if (operation)
        await deviceLocal.add(
          { intent: operation.intent, witness: witness(next) },
          'receipt:' + operation.operationId,
        );
      await controls.put(next, 'head');
      await finished;
      trace?.('commit acknowledged');
      return witness(next);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* Already aborted or completed. */
      }
      await finished.catch(() => undefined);
      throw error;
    }
  }
}
