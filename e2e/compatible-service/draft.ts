import type { Task } from '../../src/app/core/domain/workspace-records';
import { isLocalDate } from '../../src/app/core/clock/local-date';

export const fields = [
  'title',
  'dueDate',
  'priority',
  'expectedSessions',
] as const;
export type Field = (typeof fields)[number];
export type Inputs = Record<Field, string>;
const prefix = 'doop:h8h-task-draft:1:';
export type Draft = {
  taskId: string;
  createdAt: string;
  generation: number;
  baseline: Inputs;
  input: Inputs;
  revision: string;
};
export function taskInputs(task: Task): Inputs {
  return {
    title: task.title,
    dueDate: task.dueDate ?? '',
    priority: task.priority,
    expectedSessions: task.expectedSessions?.toString() ?? '',
  };
}
function inputs(value: unknown): value is Inputs {
  if (
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).length !== fields.length
  )
    return false;
  const input = value as Inputs;
  return fields.every(
    (field) =>
      typeof input[field] === 'string' && input[field].length <= 16_384,
  );
}
export function decodeDraft(raw: unknown): Draft | undefined {
  if (
    typeof raw !== 'string' ||
    !raw.startsWith(prefix) ||
    raw.length > 300_000
  )
    return;
  try {
    const value = JSON.parse(raw.slice(prefix.length)) as Draft | null;
    if (
      value &&
      Object.keys(value).length === 6 &&
      typeof value.taskId === 'string' &&
      typeof value.createdAt === 'string' &&
      Number.isSafeInteger(value.generation) &&
      typeof value.revision === 'string' &&
      inputs(value.baseline) &&
      inputs(value.input)
    )
      return value;
  } catch {
    /* Unknown local data stays untouched. */
  }
  return undefined;
}
export function encodeDraft(draft: Draft) {
  const encoded = prefix + JSON.stringify(draft);
  if (!decodeDraft(encoded))
    throw new Error('Task draft exceeds the compatibility limit.');
  return encoded;
}
export function taskPatch(
  input: Inputs,
): Pick<Task, (typeof fields)[number]> | undefined {
  const { title, dueDate, priority, expectedSessions } = input;
  const estimate = expectedSessions === '' ? null : Number(expectedSessions);
  if (
    !title.trim() ||
    (dueDate !== '' && !isLocalDate(dueDate)) ||
    (priority !== 'low' && priority !== 'medium' && priority !== 'high') ||
    (estimate !== null && (!Number.isSafeInteger(estimate) || estimate < 1))
  )
    return;
  return {
    title: title.trim(),
    dueDate: isLocalDate(dueDate) ? dueDate : null,
    priority,
    expectedSessions: estimate,
  };
}
export function draftValues(
  draft: Pick<Draft, 'baseline' | 'input'>,
  task: Task,
) {
  const current = taskInputs(task);
  for (const field of fields) {
    if (draft.baseline[field] === draft.input[field]) continue;
    if (current[field] !== draft.baseline[field])
      throw new Error('Task changed. Refresh and review the draft.');
    current[field] = draft.input[field];
  }
  return taskPatch(current);
}
