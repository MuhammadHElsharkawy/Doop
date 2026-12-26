import {
  isLocalDate,
  isIsoInstant,
  type IsoInstant,
} from '../clock/local-date';
import type { WorkspaceDatabase } from '../database/workspace-database';
import { createRecordId } from '../domain/record-id';
import { sameTaskValue, validTaskTags } from '../domain/task-fields';
import type { Task, WorkspaceMetadata } from '../domain/workspace-records';
import {
  choice,
  nullable,
  object,
  InvalidRecordError,
  isTaskView,
  recordValidators,
} from './record-validation';
import {
  taskDraftPrefix,
  taskTitleDraftPrefix,
  taskDraftRange,
} from './task-title-draft-key';
import type { TaskUpdateSettlement } from './workspace.repository';

export type DraftField =
  | 'title'
  | 'dueDate'
  | 'priority'
  | 'expectedSessions'
  | 'description'
  | 'tags';
type DraftValue = Task[DraftField];

export interface TaskDraftIntent {
  id: string;
  text: string;
}

export interface TaskDraftIdentity {
  id: string;
  field: DraftField;
  taskId: string;
  createdAt: IsoInstant;
  generation: number;
  owner: string;
}

export interface TaskDraft extends TaskDraftIdentity {
  kind: 'title-draft' | 'property-draft';
  version: 1;
  revision: string;
  baseline: DraftValue;
  input: TaskDraftIntent | null;
  prepared: { id: string; value: DraftValue } | null;
  receipt: { id: string; result: 'applied' | 'already-current' } | null;
}

const propertyPrefix = taskDraftPrefix + 'property:';

function taskPrefix(id: string, prefix: string): string {
  return prefix + JSON.stringify(id) + ':';
}

function fieldPrefix(id: string, field: DraftField): string {
  return field === 'title'
    ? taskPrefix(id, taskTitleDraftPrefix)
    : taskPrefix(id, propertyPrefix) + field + ':';
}

export function newTaskDraftIdentity(
  task: Task,
  generation: number,
  field: DraftField = 'title',
): TaskDraftIdentity {
  return {
    id: fieldPrefix(task.id, field) + createRecordId(),
    taskId: task.id,
    field,
    createdAt: task.createdAt,
    generation,
    owner: createRecordId(),
  };
}

const text = (value: unknown): value is string => typeof value === 'string';
const nonblank = (value: unknown): value is string =>
  text(value) && !!value.trim();
const integer = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const priority = choice('low', 'medium', 'high');

const commonShape = {
  id: nonblank,
  version: choice<1>(1),
  taskId: nonblank,
  createdAt: isIsoInstant,
  generation: integer,
  owner: nonblank,
  revision: nonblank,
  input: nullable(object<TaskDraftIntent>({ id: nonblank, text })),
  receipt: nullable(
    object<NonNullable<TaskDraft['receipt']>>({
      id: nonblank,
      result: choice('applied', 'already-current'),
    }),
  ),
};

type LegacyTitleDraft = Omit<
  TaskDraft,
  'field' | 'kind' | 'baseline' | 'prepared'
> & {
  kind: 'title-draft';
  baseline: string | null;
  prepared: { id: string; title: string } | null;
};

const titleShape = object<LegacyTitleDraft>({
  ...commonShape,
  kind: choice('title-draft'),
  baseline: nullable(nonblank),
  prepared: nullable(
    object<NonNullable<LegacyTitleDraft['prepared']>>({
      id: nonblank,
      title: (value): value is string =>
        nonblank(value) && value === value.trim(),
    }),
  ),
});

function valueShape(value: unknown): value is DraftValue {
  return (
    value === null || text(value) || integer(value) || validTaskTags(value)
  );
}

const propertyShape = object<TaskDraft>({
  ...commonShape,
  kind: choice('property-draft'),
  field: choice(
    'dueDate',
    'priority',
    'expectedSessions',
    'description',
    'tags',
  ),
  baseline: valueShape,
  prepared: nullable(
    object<NonNullable<TaskDraft['prepared']>>({
      id: nonblank,
      value: valueShape,
    }),
  ),
});

function validValue(field: DraftField, value: unknown): boolean {
  switch (field) {
    case 'title':
      return nonblank(value);
    case 'description':
      return value === null || (text(value) && value.length > 0);
    case 'tags':
      return validTaskTags(value);
    case 'dueDate':
      return value === null || isLocalDate(value);
    case 'priority':
      return priority(value);
    case 'expectedSessions':
      return value === null || (integer(value) && value > 0);
  }
}

function validInput(field: DraftField, value: string): boolean {
  if (field === 'dueDate') return value === '' || isLocalDate(value);
  if (field === 'priority') return priority(value);
  return true;
}

function decodeDraft(value: unknown): TaskDraft | undefined {
  const draft: TaskDraft | undefined = titleShape(value)
    ? {
        ...value,
        field: 'title',
        prepared: value.prepared && {
          id: value.prepared.id,
          value: value.prepared.title,
        },
      }
    : propertyShape(value)
      ? value
      : undefined;
  if (!draft) return undefined;
  const prefix = fieldPrefix(draft.taskId, draft.field);
  if (!draft.id.startsWith(prefix) || draft.id.length === prefix.length)
    return undefined;
  if (!draft.input)
    return draft.baseline === null && draft.prepared === null
      ? draft
      : undefined;
  if (
    !validValue(draft.field, draft.baseline) ||
    !validInput(draft.field, draft.input.text) ||
    (draft.prepared && !validValue(draft.field, draft.prepared.value))
  )
    return undefined;
  return draft;
}

function owns(
  row: TaskDraft | undefined,
  identity: TaskDraftIdentity,
): row is TaskDraft {
  return (
    !!row &&
    row.id === identity.id &&
    row.owner === identity.owner &&
    row.generation === identity.generation &&
    row.field === identity.field &&
    row.taskId === identity.taskId &&
    row.createdAt === identity.createdAt
  );
}

function sameTask(task: Task, draft: TaskDraftIdentity): boolean {
  return (
    task.deletedAt === null &&
    task.id === draft.taskId &&
    task.createdAt === draft.createdAt
  );
}

function readTask(value: unknown): Task | undefined {
  if (value === undefined) return undefined;
  if (!isTaskView(value)) throw new InvalidRecordError('Invalid task record');
  return value;
}

function superseded(): never {
  throw new DOMException('Task draft changed', 'ConstraintError');
}

// The metadata store accepts key families. Its canonical workspace validator is unchanged.
function metadataValue(draft: TaskDraft): WorkspaceMetadata {
  const { field, prepared, ...record } = draft;
  return (field === 'title'
    ? {
        ...record,
        prepared: prepared && { id: prepared.id, title: prepared.value },
      }
    : draft) as unknown as WorkspaceMetadata;
}

export class TaskDraftRepository {
  constructor(private readonly database: WorkspaceDatabase) {}

  list(taskId: string) {
    return this.database.run(
      ['tasks', 'metadata'],
      'readonly',
      async (tx) => {
        const task = readTask(await tx.objectStore('tasks').get(taskId));
        const store = tx.objectStore('metadata');
        const workspace = await store.get('workspace');
        if (!recordValidators.metadata(workspace))
          throw new InvalidRecordError('Invalid workspace metadata');
        const groups = await Promise.all(
          [taskTitleDraftPrefix, propertyPrefix].map((prefix) =>
            store.getAll(taskDraftRange(taskPrefix(taskId, prefix))),
          ),
        );
        const drafts: TaskDraft[] = [];
        let unavailable = false;
        for (const value of groups.flat()) {
          const draft = decodeDraft(value);
          if (!draft) unavailable = true;
          else if (
            draft.input !== null &&
            task &&
            sameTask(task, draft) &&
            draft.generation === workspace.generation
          )
            drafts.push(draft);
        }
        return { drafts, unavailable };
      },
      'title-draft:list',
    );
  }

  checkpoint(
    identity: TaskDraftIdentity,
    existing: boolean,
    baseline: DraftValue,
    input: TaskDraftIntent,
    prepared: TaskDraft['prepared'] = null,
  ) {
    return this.database.write(
      ['tasks'],
      async (tx) => {
        const task = readTask(
          await tx.objectStore('tasks').get(identity.taskId),
        );
        if (!task || !sameTask(task, identity)) superseded();
        const store = tx.objectStore('metadata');
        const stored = await store.get(identity.id);
        const previous = decodeDraft(stored);
        if (existing ? !owns(previous, identity) : stored !== undefined)
          superseded();
        const receipt = previous?.receipt ?? null;
        if (prepared && prepared.id === receipt?.id) superseded();
        const row: TaskDraft = {
          id: identity.id,
          field: identity.field,
          taskId: identity.taskId,
          createdAt: identity.createdAt,
          generation: identity.generation,
          owner: identity.owner,
          kind: identity.field === 'title' ? 'title-draft' : 'property-draft',
          version: 1,
          revision: createRecordId(),
          baseline,
          input,
          prepared,
          receipt,
        };
        if (!decodeDraft(metadataValue(row)))
          throw new InvalidRecordError('Invalid task draft');
        await store.put(metadataValue(row));
      },
      'title-draft:checkpoint',
      identity.generation,
    );
  }

  settle(
    identity: TaskDraftIdentity,
    attempt: TaskDraftIntent,
  ): TaskUpdateSettlement {
    return async (tx, task, changed) => {
      const store = tx.objectStore('metadata');
      const stored = await store.get(identity.id);
      const row = decodeDraft(stored);
      if (
        !owns(row, identity) ||
        !sameTask(task, identity) ||
        row.prepared?.id !== attempt.id ||
        !sameTaskValue(row.prepared.value, task[identity.field])
      )
        superseded();
      const input = row.input?.id === attempt.id ? null : row.input;
      const result: TaskDraft = {
        ...row,
        baseline: input === null ? null : task[identity.field],
        revision: createRecordId(),
        prepared: null,
        input,
        receipt: {
          id: attempt.id,
          result: changed ? 'applied' : 'already-current',
        },
      };
      await store.put(metadataValue(result));
    };
  }

  claim(draft: TaskDraft, expectedValue: DraftValue): Promise<TaskDraft> {
    return this.database.write(
      ['tasks'],
      async (tx) => {
        const task = readTask(await tx.objectStore('tasks').get(draft.taskId));
        const store = tx.objectStore('metadata');
        const row = decodeDraft(await store.get(draft.id));
        if (
          !task ||
          !sameTask(task, draft) ||
          !sameTaskValue(task[draft.field], expectedValue) ||
          !owns(row, draft) ||
          row.revision !== draft.revision ||
          row.input === null
        )
          superseded();
        const claimed: TaskDraft = {
          ...row,
          owner: createRecordId(),
          revision: createRecordId(),
          prepared: null,
          receipt: null,
          baseline: task[draft.field],
        };
        await store.put(metadataValue(claimed));
        return claimed;
      },
      'title-draft:claim',
      draft.generation,
    );
  }

  outcome(
    identity: TaskDraftIdentity,
    attempt: TaskDraftIntent,
  ): Promise<Task | 'prepared' | undefined> {
    return this.database.run(
      ['tasks', 'metadata'],
      'readonly',
      async (tx) => {
        const store = tx.objectStore('metadata');
        const workspace = await store.get('workspace');
        if (!recordValidators.metadata(workspace))
          throw new InvalidRecordError('Invalid workspace metadata');
        if (workspace.generation !== identity.generation) return undefined;
        const stored = await store.get(identity.id);
        const row = decodeDraft(stored);
        if (!owns(row, identity)) return undefined;
        if (row.prepared?.id === attempt.id) return 'prepared';
        if (row.receipt?.id !== attempt.id) return undefined;
        const task = readTask(
          await tx.objectStore('tasks').get(identity.taskId),
        );
        return task && sameTask(task, identity) ? task : undefined;
      },
      'title-draft:outcome',
    );
  }

  discard(
    identity: TaskDraftIdentity,
    revision?: string,
    settledAttempt?: string,
  ) {
    return this.database.write(
      [],
      async (tx) => {
        const store = tx.objectStore('metadata');
        const stored = await store.get(identity.id);
        const row = decodeDraft(stored);
        if (
          stored === undefined &&
          revision === undefined &&
          settledAttempt === undefined
        )
          return;
        if (
          revision === undefined &&
          settledAttempt === undefined &&
          row &&
          row.owner !== identity.owner &&
          row.taskId === identity.taskId &&
          row.createdAt === identity.createdAt &&
          row.generation === identity.generation
        )
          return;
        if (
          !owns(row, identity) ||
          (revision !== undefined && row.revision !== revision) ||
          (settledAttempt !== undefined &&
            (row.input !== null || row.receipt?.id !== settledAttempt))
        )
          superseded();
        await store.delete(identity.id);
      },
      'title-draft:discard',
      identity.generation,
    );
  }
}
