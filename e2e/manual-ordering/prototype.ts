import { toLocalDate } from '../../src/app/core/clock/local-date';
import {
  WorkspaceDatabase,
  type WorkspaceWriteTransaction,
} from '../../src/app/core/database/workspace-database';
import type {
  Task,
  WorkspaceMetadata,
} from '../../src/app/core/domain/workspace-records';
import {
  InvalidRecordError,
  choice,
  object,
  recordValidators,
} from '../../src/app/core/persistence/record-validation';
import { selectTasks } from '../../src/app/features/tasks/domain/task-rules';

export const orderKey = 'order:tasks';
const groups = ['pending', 'completed'] as const;
type Groups = Record<Task['status'], string[]>;
interface OrderTx {
  objectStore(name: 'tasks'): { getAll(): Promise<Task[]> };
  objectStore(name: 'metadata'): { get(id: string): Promise<unknown> };
}

interface OrderRecord extends Groups {
  id: typeof orderKey;
  kind: 'task-order';
  version: 1;
  generation: number;
  revision: number;
}

export interface OrderView {
  generation: number;
  revision: number | null;
  live: Groups;
}

function conflict(message: string): never {
  throw new DOMException(message, 'ConstraintError');
}

const safeInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function equal(left: readonly string[], right: readonly string[]) {
  return (
    left.length === right.length &&
    left.every((id, index) => id === right[index])
  );
}

function initial(tasks: readonly Task[]): Groups {
  const sorted = selectTasks(
    tasks.map((task) => ({ ...task, deletedAt: null })),
    toLocalDate(new Date()),
    'all',
    'dueDate',
  );
  return {
    pending: sorted
      .filter((task) => task.status === 'pending')
      .map((task) => task.id),
    completed: sorted
      .filter((task) => task.status === 'completed')
      .map((task) => task.id),
  };
}

function parseOrder(
  raw: unknown,
  rows: Map<string, Task>,
  generation: number,
): OrderRecord | undefined {
  if (raw === undefined) return;
  const ids = (value: unknown): value is string[] =>
    Array.isArray(value) &&
    value.length <= rows.size &&
    Array.from(value).every(
      (id: unknown) => typeof id === 'string' && !!id.trim(),
    );
  const valid = object<OrderRecord>({
    id: choice<typeof orderKey>(orderKey),
    kind: choice<'task-order'>('task-order'),
    version: choice<1>(1),
    generation: safeInteger,
    revision: safeInteger,
    pending: ids,
    completed: ids,
  });
  if (!valid(raw) || raw.revision === 0 || raw.generation !== generation) {
    throw new InvalidRecordError(
      'Manual order metadata is invalid for this workspace',
    );
  }
  const seen = new Set<string>();
  for (const group of groups) {
    for (const id of raw[group]) {
      if (seen.has(id))
        throw new InvalidRecordError('Manual order contains duplicate tasks');
      seen.add(id);
      if (rows.get(id)?.status !== group)
        conflict('Task membership changed outside manual ordering');
    }
  }
  if (seen.size !== rows.size)
    conflict('Task membership changed outside manual ordering');
  return raw;
}

async function read(tx: OrderTx) {
  const [tasks, workspace, raw] = await Promise.all([
    tx.objectStore('tasks').getAll(),
    tx.objectStore('metadata').get('workspace'),
    tx.objectStore('metadata').get(orderKey),
  ]);
  if (
    !recordValidators.metadata(workspace) ||
    !tasks.every(recordValidators.tasks)
  )
    throw new InvalidRecordError('Invalid workspace or Task');
  const rows = new Map(tasks.map((task) => [task.id, task]));
  const record = parseOrder(raw, rows, workspace.generation);
  const order = record ?? initial(tasks);
  const live = {
    pending: order.pending.filter((id) => rows.get(id)?.deletedAt === null),
    completed: order.completed.filter((id) => rows.get(id)?.deletedAt === null),
  };
  const view: OrderView = {
    generation: workspace.generation,
    revision: record?.revision ?? null,
    live,
  };
  return { rows, order, view };
}

async function putOrder(
  tx: WorkspaceWriteTransaction,
  order: Groups,
  view: OrderView,
) {
  const revision = (view.revision ?? 0) + 1;
  if (!Number.isSafeInteger(revision))
    throw new InvalidRecordError('Manual order revision exhausted');
  const value: OrderRecord = {
    id: orderKey,
    kind: 'task-order',
    version: 1,
    generation: view.generation,
    revision,
    pending: order.pending,
    completed: order.completed,
  };
  // The existing metadata store is keyed by id and already supports separate record families.
  await tx.objectStore('metadata').put(value as unknown as WorkspaceMetadata);
  return revision;
}

/** Isolated engineering fixture. App startup and routes do not import this module. */
export class ManualOrderPrototype {
  readonly database: WorkspaceDatabase;

  constructor(name: string) {
    if (!/^doop-h3k-prototype-[a-f0-9-]{36}$/i.test(name))
      throw new Error(
        'Manual ordering prototype requires a disposable database name',
      );
    this.database = new WorkspaceDatabase(name);
  }

  load(): Promise<OrderView> {
    return this.database.run(
      ['tasks', 'metadata'],
      'readonly',
      async (tx) => (await read(tx)).view,
    );
  }

  move(
    expected: OrderView,
    group: Task['status'],
    id: string,
    direction: -1 | 1,
  ): Promise<OrderView> {
    return this.database.write(
      ['tasks'],
      async (tx) => {
        const { order, view } = await read(tx);
        if (
          expected.revision !== view.revision ||
          !groups.every((key) => equal(expected.live[key], view.live[key]))
        )
          conflict('Manual order changed. Refresh before moving again');
        const live = view.live[group];
        const index = live.indexOf(id);
        const target = live[index + direction];
        if (index < 0 || target === undefined || target === id)
          conflict('Task or valid adjacent destination is unavailable');
        const ids = [...order[group]];
        ids.splice(ids.indexOf(id), 1);
        ids.splice(ids.indexOf(target) + (direction === 1 ? 1 : 0), 0, id);
        const revision = await putOrder(tx, { ...order, [group]: ids }, view);
        const moved = [...live];
        [moved[index], moved[index + direction]] = [target, id];
        return { ...view, revision, live: { ...view.live, [group]: moved } };
      },
      'prototype:manual-order-move',
      expected.generation,
    );
  }

  /** Synthetic Task transitions used to prove sidecar and task-row atomicity. */
  transition(
    generation: number,
    id: string,
    change: (task: Task | undefined) => Task,
  ): Promise<void> {
    return this.database.write(
      ['tasks'],
      async (tx) => {
        const { rows, order, view } = await read(tx);
        const before = rows.get(id);
        const after = change(before);
        if (
          after.id !== id ||
          !recordValidators.tasks(after) ||
          (before && before.createdAt !== after.createdAt)
        )
          throw new InvalidRecordError('Invalid fixture Task transition');
        const store = tx.objectStore('tasks');
        if (before) await store.put(after);
        else await store.add(after);
        if (
          view.revision === null ||
          (before?.status === after.status &&
            before.deletedAt === after.deletedAt)
        )
          return;
        if (before?.status !== after.status) {
          if (before)
            order[before.status] = order[before.status].filter(
              (key) => key !== id,
            );
          order[after.status] = [...order[after.status], id];
        }
        await putOrder(tx, order, view);
      },
      'prototype:manual-order-transition',
      generation,
    );
  }
}
