import { unwrap, wrap } from 'idb';
import { readTasks } from '../portable-v3/task-packing';
import { decodeRecoveryPortable, encodePortable } from '../portable-v3/codec';
import {
  protocol,
  type Head,
  type Receipt,
} from '../portable-v3/candidate-layout';
import { serializeBackupValue } from '../../src/app/core/persistence/backup';
import { recordBytes } from '../read-only-recovery/legacy-reader';
import { inspect, portableExport } from '../pinned-fallback/read-only';
import {
  authorityData,
  continuation,
  continuationKey,
  sameAuthority,
  serviceRoot,
} from './admission';
import { decodeDraft, draftValues, encodeDraft, type Draft } from './draft';
import { makePlan, type Command } from './operations';
import { focusKey, validRuntime } from './focus-contract';

const name = 'doop-workspace';
export type Snapshot = {
  head: Head;
  draft?: string;
  model: Awaited<ReturnType<typeof decodeRecoveryPortable>>;
};
const signal = () => new AbortController().signal;
const stable = (value: unknown) =>
  JSON.stringify(value, (_key, row: unknown) =>
    row && typeof row === 'object' && !Array.isArray(row)
      ? Object.fromEntries(
          Object.entries(row).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : row,
  );
const equal = (left: unknown, right: unknown) => stable(left) === stable(right);

export async function open() {
  const native = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(name);
    let settled = false;
    const fail = () => {
      clearTimeout(timer);
      settled = true;
      reject(req.error ?? new Error('Workspace open is blocked.'));
    };
    const timer = setTimeout(() => {
      settled = true;
      reject(new Error('Workspace open is blocked.'));
    }, 5000);
    req.onblocked = () => {
      clearTimeout(timer);
      settled = true;
      reject(new Error('Workspace open is blocked.'));
    };
    req.onupgradeneeded = () => req.transaction?.abort();
    req.onerror = fail;
    req.onsuccess = () => {
      clearTimeout(timer);
      if (settled) req.result.close();
      else resolve(req.result);
    };
  });
  native.onversionchange = () => native.close();
  if (native.version !== 6) {
    native.close();
    throw new Error('Incompatible workspace version.');
  }
  return wrap(native);
}

export async function load(request: string) {
  const { witness } = await inspect(name, signal());
  const model = await decodeRecoveryPortable(
    await portableExport(name, witness, signal()),
  );
  const db = await open();
  try {
    const tx = db.transaction(['control', 'deviceLocal'], 'readonly');
    try {
      const head = (await tx.objectStore('control').get('head')) as
        Head | undefined;
      if (
        !head ||
        !sameAuthority(head, witness) ||
        !equal(head.data.workspace, model.workspace)
      )
        throw new Error('Workspace changed. Refresh and retry.');
      await serviceRoot(unwrap(tx), request, head);
      const draft = (await tx.objectStore('deviceLocal').get('draft')) as
        string | undefined;
      return { head, model, draft };
    } finally {
      await tx.done;
    }
  } finally {
    db.close();
  }
}

export async function storeDraft(
  snapshot: Snapshot,
  request: string,
  expected: string | undefined,
  draft?: Draft,
) {
  const next = draft ? encodeDraft(draft) : undefined;
  const db = await open();
  const tx = db.transaction(['control', 'deviceLocal', 'tasks'], 'readwrite');
  const done = tx.done;
  void done.catch(() => undefined);
  try {
    const head = (await tx.objectStore('control').get('head')) as
      Head | undefined;
    if (
      !head ||
      head.protocol !== protocol ||
      head.incarnation !== snapshot.head.incarnation ||
      head.generation !== snapshot.head.generation
    )
      throw new Error('Workspace generation changed.');
    await serviceRoot(unwrap(tx), request, head);
    const local = tx.objectStore('deviceLocal');
    if (
      (await local.get('draft')) !== expected ||
      (expected !== undefined && !decodeDraft(expected))
    )
      throw new Error('Task draft changed. Refresh and review it.');
    if (draft) {
      const row = await tx
        .objectStore('tasks')
        .index('taskIds')
        .get(draft.taskId);
      const task =
        row && readTasks([row]).find((value) => value.id === draft.taskId);
      if (
        !task ||
        task.deletedAt ||
        task.createdAt !== draft.createdAt ||
        draft.generation !== head.generation
      )
        throw new Error('Task identity changed.');
      await local.put(next, 'draft');
    } else await local.delete('draft');
    await done;
    return next;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      /* Transaction already closed. */
    }
    await done.catch(() => undefined);
    throw error;
  } finally {
    db.close();
  }
}

export function exportCopy(snapshot: Snapshot, abortSignal: AbortSignal) {
  return portableExport(name, authorityData(snapshot.head), abortSignal);
}

export async function commit(
  snapshot: Snapshot,
  request: string,
  operation: string,
  command: Command,
  draft?: string,
) {
  if (!/^[a-f0-9-]{36}$/.test(operation))
    throw new Error('Invalid operation identity.');
  const plan = makePlan(snapshot.model, command, new Date());
  encodePortable(plan.model);
  const intent = JSON.stringify({
    command,
    draft,
    request,
    baseline: authorityData(snapshot.head),
  });
  const db = await open();
  const tx = db.transaction(
    [
      ...new Set([
        'control',
        'deviceLocal',
        ...plan.changes.map((row) => row.store),
      ]),
    ],
    'readwrite',
  );
  const done = tx.done;
  void done.catch(() => undefined);
  try {
    const controls = tx.objectStore('control');
    const head = (await controls.get('head')) as Head | undefined;
    if (
      !head ||
      head.protocol !== protocol ||
      head.incarnation !== snapshot.head.incarnation ||
      head.generation !== snapshot.head.generation
    )
      throw new Error('Workspace generation changed.');
    const root = await serviceRoot(unwrap(tx), request, head);
    const local = tx.objectStore('deviceLocal');
    const key = 'receipt:h8g-op:' + operation;
    const previous = (await local.get(key)) as Receipt | undefined;
    if (previous) {
      if (
        previous.intent !== intent ||
        previous.witness.incarnation !== head.incarnation ||
        previous.witness.generation !== head.generation ||
        previous.witness.revision > head.revision
      )
        throw new Error('Operation identity or receipt differs.');
      await done;
      return authorityData(head);
    }
    if (!equal(head, snapshot.head))
      throw new Error('Workspace changed. Refresh and retry.');
    if (draft !== undefined) {
      const checked = decodeDraft(draft);
      const task = snapshot.model.base.tasks.find(
        (row) => row.id === checked?.taskId,
      );
      if (
        !checked ||
        command.kind !== 'edit-task' ||
        !task ||
        checked.createdAt !== task.createdAt ||
        !equal(draftValues(checked, task), command.values) ||
        checked.taskId !== command.id ||
        checked.generation !== head.generation ||
        (await local.get('draft')) !== draft
      )
        throw new Error('Task draft changed. Refresh and review it.');
      await local.delete('draft');
    }
    for (const change of plan.changes) {
      const store = tx.objectStore(change.store);
      if (change.store === 'tasks') {
        const existingKey = await store.index('taskIds').getKey(change.id);
        if (existingKey === undefined) {
          if (change.before || !change.after) throw new Error('Task changed.');
          await store.add({ ids: [change.id], value: change.after }, change.id);
        } else {
          const row = await store.get(existingKey);
          const prior = readTasks([row]).find((task) => task.id === change.id);
          if (!prior || !equal(prior, change.before) || !change.after)
            throw new Error('Task changed.');
          if ('values' in row) {
            const values = row.values.map((value: typeof prior) =>
              value.id === change.id ? change.after : value,
            );
            const packed = { ...row, values };
            if (new Blob([serializeBackupValue(packed)]).size > recordBytes)
              throw new Error(
                'This task page exceeds the compatibility write limit.',
              );
            await store.put(packed, existingKey);
          } else await store.put({ ...row, value: change.after }, existingKey);
        }
      } else {
        const row = (await store.get(change.id)) as
          { value: unknown } | undefined;
        if (!equal(row?.value ?? null, change.before))
          throw new Error('Record changed.');
        if (change.after && change.before)
          await store.put({ value: change.after }, change.id);
        else if (change.after)
          await store.add({ value: change.after }, change.id);
        else await store.delete(change.id);
      }
    }
    if (command.kind === 'task-state' && command.action === 'delete') {
      const focus: unknown = await local.get(focusKey);
      if (focus !== undefined) {
        if (!validRuntime(focus, head))
          throw new Error('Focus recovery evidence is unsupported.');
        if (
          focus.queued === command.id ||
          focus.active?.taskId === command.id
        ) {
          await local.put(
            {
              ...focus,
              revision: operation,
              queued: focus.queued === command.id ? null : focus.queued,
              active:
                focus.active?.taskId === command.id
                  ? { ...focus.active, taskId: null, taskTitleSnapshot: null }
                  : focus.active,
            },
            focusKey,
          );
        }
      }
    }
    const next: Head = {
      ...head,
      revision: head.revision + 1,
      data: {
        ...head.data,
        workspace: plan.model.workspace,
        exportedAt: plan.model.base.exportedAt,
        settings: plan.model.base.settings,
      },
    };
    if (!Number.isSafeInteger(next.revision) || sameAuthority(head, next))
      throw new Error('Revision limit reached.');
    await local.add({ intent, witness: authorityData(next) }, key);
    await local.put(continuation(request, root, next), continuationKey);
    await controls.put(next, 'head');
    await done;
    return authorityData(next);
  } catch (error) {
    try {
      tx.abort();
    } catch {
      /* Native transaction is already closed. */
    }
    await done.catch(() => undefined);
    throw error;
  } finally {
    db.close();
  }
}
