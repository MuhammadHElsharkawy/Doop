import {
  isLocalDate,
  projectLocalDate,
  type LocalDate,
} from '../../../core/clock/local-date';
import { countsTowardFocus } from '../../../core/domain/focus-metrics';
import type {
  FocusSession,
  Task,
} from '../../../core/domain/workspace-records';

export const priorities = ['low', 'medium', 'high'] as const;
export const filters = ['all', 'pending', 'completed', 'overdue'] as const;
export const sorts = ['dueDate', 'priority', 'created', 'manual'] as const;
export type TaskFilter = (typeof filters)[number];
export type TaskSort = (typeof sorts)[number];
export const dateGroups = ['overdue', 'today', 'upcoming', 'undated'] as const;
export type TaskGroup = (typeof dateGroups)[number] | Task['status'];

export function taskGroup(
  task: Task,
  today: LocalDate,
  sort: TaskSort,
): TaskGroup {
  if (task.status === 'completed' || sort === 'manual') return task.status;
  if (task.dueDate === null) return 'undated';
  if (task.dueDate === today) return 'today';
  return task.dueDate < today ? 'overdue' : 'upcoming';
}

export type TaskDraft = Pick<
  Task,
  'title' | 'priority' | 'dueDate' | 'expectedSessions' | 'description' | 'tags'
>;
type DraftFields = { [K in keyof TaskDraft]: string };
export type DraftField = keyof DraftFields;

const rank = { low: 0, medium: 1, high: 2 };

export function isOverdue(task: Task, today: LocalDate): boolean {
  return (
    task.status === 'pending' && task.dueDate !== null && task.dueDate < today
  );
}

const withPriority = (a: Task, b: Task) => rank[b.priority] - rank[a.priority];
const byUpdated = (a: Task, b: Task) => b.updatedAt.localeCompare(a.updatedAt);
const byDue = (a: Task, b: Task) => {
  if (a.dueDate === b.dueDate) return 0;
  if (a.dueDate === null) return 1;
  if (b.dueDate === null) return -1;
  return a.dueDate.localeCompare(b.dueDate);
};

export function selectTasks(
  tasks: readonly Task[],
  today: LocalDate,
  filter: TaskFilter,
  sort: TaskSort,
): Task[] {
  const comparing = {
    dueDate: (a: Task, b: Task) => byDue(a, b) || withPriority(a, b),
    priority: (a: Task, b: Task) => withPriority(a, b) || byDue(a, b),
    created: (a: Task, b: Task) => b.createdAt.localeCompare(a.createdAt),
    manual: (a: Task, b: Task) => byDue(a, b) || withPriority(a, b),
  }[sort];
  return tasks
    .filter(
      (task) =>
        task.deletedAt === null &&
        (filter === 'all' ||
          (filter === 'overdue'
            ? isOverdue(task, today)
            : task.status === filter)),
    )
    .sort(
      (a, b) => comparing(a, b) || byUpdated(a, b) || a.id.localeCompare(b.id),
    );
}

export function selectTodayTasks(
  tasks: readonly Task[],
  today: LocalDate,
): Task[] {
  return selectTasks(tasks, today, 'pending', 'priority');
}

export function selectOverviewWorkload(
  tasks: readonly Task[],
  today: LocalDate,
) {
  const pending = selectTodayTasks(tasks, today);
  // One current record per task ID, regardless of how often it was reopened.
  let completed = 0;
  for (const task of tasks) {
    if (
      task.deletedAt === null &&
      task.status === 'completed' &&
      task.completedAt !== null &&
      projectLocalDate(new Date(task.completedAt)) === today
    ) {
      completed++;
    }
  }
  return { pending, totals: { completed, total: completed + pending.length } };
}

export function countTaskSessions(
  sessions: readonly FocusSession[],
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const session of sessions) {
    if (session.taskId !== null && countsTowardFocus(session)) {
      counts.set(session.taskId, (counts.get(session.taskId) ?? 0) + 1);
    }
  }
  return counts;
}

export function isExpectedSessions(value: number | null): boolean {
  return value === null || (Number.isSafeInteger(value) && value > 0);
}

export function parseExpectedSessions(
  input: string,
): number | null | undefined {
  const expected = input
    .trim()
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) =>
      String(digit.charCodeAt(0) & 15),
    );
  const value =
    expected === '' ? null : /^\d+$/.test(expected) ? Number(expected) : NaN;
  return isExpectedSessions(value) ? value : undefined;
}

export function parseTaskTitle(value: string): string | undefined {
  return value.trim() || undefined;
}

import { parseDescription, parseTags } from '../../../core/domain/task-fields';

export function validateTaskDraft(
  fields: DraftFields,
  malformedDate = false,
): { valid: true; draft: TaskDraft } | { valid: false; invalid: DraftField[] } {
  const title = parseTaskTitle(fields.title);
  const priority = priorities.find((choice) => choice === fields.priority);
  const dueDate = isLocalDate(fields.dueDate) ? fields.dueDate : null;
  const expectedSessions = parseExpectedSessions(fields.expectedSessions);
  const description = parseDescription(fields.description ?? '');
  const tags = parseTags(fields.tags ?? '');
  const invalid: DraftField[] = [];
  if (description === undefined) invalid.push('description');
  if (tags === undefined) invalid.push('tags');

  if (!title) invalid.push('title');
  if (!priority) invalid.push('priority');
  if (malformedDate || (fields.dueDate !== '' && dueDate === null))
    invalid.push('dueDate');
  if (expectedSessions === undefined) invalid.push('expectedSessions');

  if (invalid.length || !title || !priority || expectedSessions === undefined)
    return { valid: false, invalid };
  if (description === undefined || tags === undefined)
    return { valid: false, invalid };
  return {
    valid: true,
    draft: {
      title,
      priority,
      dueDate,
      expectedSessions,
      ...(fields.description === undefined ? {} : { description }),
      ...(fields.tags === undefined ? {} : { tags }),
    },
  };
}
