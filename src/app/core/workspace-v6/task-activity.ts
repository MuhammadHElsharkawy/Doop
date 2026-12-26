import { toLocalDate, type LocalDate } from '../clock/local-date';
import { createRecordId } from '../domain/record-id';
import type { Task } from '../domain/workspace-records';
import type { DevelopmentTransaction } from './development-workspace';
import type { Mixed } from './mixed-contract';

export type TaskOrder = Mixed['extensions']['taskOrders'][number];
export type TaskEvent = Mixed['extensions']['taskCompletionEvents'][number];

export function countDistinctCompletedTasks(
  events: readonly TaskEvent[],
  start: LocalDate,
  end: LocalDate,
): number {
  return new Set(
    events
      .filter(
        (event) =>
          event.transition === 'completed' &&
          event.date >= start &&
          event.date <= end,
      )
      .map((event) => event.taskId),
  ).size;
}

export async function recordTaskTransition(
  tx: DevelopmentTransaction,
  prior: Task | undefined,
  next: Task,
) {
  if (!prior || prior.status === next.status) return;
  const store = tx.objectStore('taskCompletionEvents');
  const last = await store
    .index('sequence')
    .openCursor(
      IDBKeyRange.bound([next.id, 1], [next.id, Number.MAX_SAFE_INTEGER]),
      'prev',
    );
  const previous = last?.value.value as TaskEvent | undefined;
  const at = next.completedAt ?? next.updatedAt;
  const date = new Date(at);
  const event: TaskEvent = {
    id: createRecordId(),
    taskId: next.id,
    transition: next.status === 'completed' ? 'completed' : 'reopened',
    at,
    date: toLocalDate(date),
    offsetMinutes: date.getTimezoneOffset(),
    sequence: (previous?.sequence ?? 0) + 1,
  };
  if (
    previous &&
    (previous.at > event.at || previous.transition === event.transition)
  )
    throw new DOMException(
      'Task completion history changed',
      'ConstraintError',
    );
  await store.add({ value: event }, event.id);
}

export async function updateTaskMembership(
  tx: DevelopmentTransaction,
  prior: Task | undefined,
  next: Task,
  revision: number,
) {
  const oldGroup = prior?.deletedAt === null ? prior.status : undefined;
  const newGroup = next.deletedAt === null ? next.status : undefined;
  if (oldGroup === newGroup) return;
  const store = tx.objectStore('taskOrders');
  const local = tx.objectStore('deviceLocal');
  const key = 'task-order-slot:' + next.id;
  if (oldGroup) {
    const order = (await store.get(oldGroup))?.value as TaskOrder | undefined;
    if (order) {
      const index = order.ids.indexOf(next.id);
      if (index < 0)
        throw new DOMException('Manual order changed', 'ConstraintError');
      if (next.deletedAt)
        await local.put(
          { before: order.ids[index - 1], after: order.ids[index + 1], index },
          key,
        );
      await store.put(
        {
          value: {
            ...order,
            revision,
            ids: order.ids.filter((id) => id !== next.id),
          },
        },
        oldGroup,
      );
    }
  }
  if (newGroup) {
    const order = (await store.get(newGroup))?.value as TaskOrder | undefined;
    if (order) {
      const ids = [...order.ids];
      const slot = prior?.deletedAt ? await local.get(key) : undefined;
      const after = slot ? ids.indexOf(slot.after) : -1;
      const before = slot ? ids.indexOf(slot.before) : -1;
      const position =
        after >= 0
          ? after
          : before >= 0
            ? before + 1
            : slot
              ? Math.min(slot.index, ids.length)
              : ids.length;
      ids.splice(position, 0, next.id);
      await store.put({ value: { ...order, revision, ids } }, newGroup);
    }
    if (prior?.deletedAt) await local.delete(key);
  }
}
