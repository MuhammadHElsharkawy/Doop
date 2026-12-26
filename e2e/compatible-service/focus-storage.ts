import { unwrap } from 'idb';
import { toIsoInstant } from '../../src/app/core/clock/local-date';
import {
  protocol,
  type Head,
  type Receipt,
  type Witness,
} from '../portable-v3/candidate-layout';
import { readTasks } from '../portable-v3/task-packing';
import {
  authorityData,
  continuation,
  continuationKey,
  serviceRoot,
} from './admission';
import {
  breakActive,
  focusKey,
  validRuntime,
  type Runtime,
} from './focus-contract';
import { planFocus, type FocusIntent } from './focus-plan';
import { open } from './workspace';

function workspaceHead(head: Head | undefined, expected: Witness): Head {
  if (
    !head ||
    head.protocol !== protocol ||
    head.incarnation !== expected.incarnation ||
    head.generation !== expected.generation
  )
    throw new Error('Workspace generation changed.');
  return head;
}

function runtimeValue(value: unknown, head: Head): Runtime | undefined {
  if (value === undefined) return;
  if (!validRuntime(value, head))
    throw new Error('Focus recovery evidence is unsupported.');
  return value;
}

export async function readFocus(request: string, expected: Witness) {
  const db = await open();
  const tx = db.transaction(['control', 'deviceLocal'], 'readonly');
  try {
    const head = workspaceHead(
      await tx.objectStore('control').get('head'),
      expected,
    );
    await serviceRoot(unwrap(tx), request, head);
    return {
      head,
      runtime: runtimeValue(
        await tx.objectStore('deviceLocal').get(focusKey),
        head,
      ),
    };
  } finally {
    try {
      await tx.done;
    } finally {
      db.close();
    }
  }
}

export async function writeFocus(
  request: string,
  expected: Witness,
  intent: FocusIntent,
) {
  const db = await open();
  const tx = db.transaction(
    ['control', 'deviceLocal', 'tasks', 'sessions', 'focusEvidence'],
    'readwrite',
  );
  const done = tx.done;
  void done.catch(() => undefined);
  try {
    const controls = tx.objectStore('control');
    const head = workspaceHead(await controls.get('head'), expected);
    const root = await serviceRoot(unwrap(tx), request, head);
    const local = tx.objectStore('deviceLocal');
    const previous = runtimeValue(await local.get(focusKey), head);
    const key = 'receipt:h8i-focus:' + intent.operation;
    const identity = JSON.stringify({ request, intent });
    const receipt = (await local.get(key)) as Receipt | undefined;
    if (receipt) {
      if (
        receipt.intent !== identity ||
        receipt.witness.incarnation !== head.incarnation ||
        receipt.witness.generation !== head.generation ||
        receipt.witness.revision > head.revision
      )
        throw new Error('Focus operation identity or receipt differs.');
      await done;
      return { head, runtime: previous, portable: true };
    }
    if (previous?.revision === intent.operation) {
      await done;
      return { head, runtime: previous, portable: false };
    }

    const active = previous?.active;
    const selecting =
      intent.action === 'assign-task' ||
      intent.action === 'queue' ||
      intent.action === 'start' ||
      intent.action === 'start-stopwatch';
    const id = selecting
      ? (intent.taskId ??
        (!active && intent.action !== 'queue' ? previous?.queued : null))
      : active && !breakActive(active)
        ? active.taskId
        : null;
    const row = id
      ? await tx.objectStore('tasks').index('taskIds').get(id)
      : undefined;
    const task =
      row &&
      readTasks([row]).find(
        (candidate) => candidate.id === id && !candidate.deletedAt,
      );
    if (selecting && intent.taskId && !task)
      throw new Error('This task is unavailable.');
    const change = planFocus(head, previous, intent, task);
    if (!validRuntime(change.next, head))
      throw new Error('Focus transition did not preserve verified evidence.');
    const portable = !!(change.session || change.cycle || !previous);
    let next = head;
    if (portable) {
      next = {
        ...head,
        revision: head.revision + 1,
        data: {
          ...head.data,
          focusCycle: change.cycle ?? head.data.focusCycle,
          exportedAt: toIsoInstant(new Date(intent.wall)),
          workspace: {
            ...head.data.workspace,
            snapshotId: intent.operation,
            sourceRevision: head.data.workspace.sourceRevision + 1,
          },
        },
      };
      if (
        !Number.isSafeInteger(next.revision) ||
        !Number.isSafeInteger(next.data.workspace.sourceRevision)
      )
        throw new Error('Focus revision limit reached.');
      if (change.session && change.evidence) {
        await tx
          .objectStore('sessions')
          .add({ value: change.session }, change.session.id);
        await tx
          .objectStore('focusEvidence')
          .add({ value: change.evidence }, change.session.id);
      }
      await local.add({ intent: identity, witness: authorityData(next) }, key);
      await local.put(continuation(request, root, next), continuationKey);
      await controls.put(next, 'head');
    }
    await local.put(change.next, focusKey);
    await done;
    return { head: next, runtime: change.next, portable };
  } catch (error) {
    try {
      tx.abort();
    } catch {
      /* The transaction has already settled. */
    }
    await done.catch(() => undefined);
    throw error;
  } finally {
    db.close();
  }
}
