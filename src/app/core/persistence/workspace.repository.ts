import type { IDBPTransaction } from 'idb';
import type { TaskEvent, TaskOrder } from '../workspace-v6/task-activity';
import type { Mixed } from '../workspace-v6/mixed-contract';
import type { DurationGoal, GoalPreference } from '../domain/duration-goals';
import {
  isLocalDate,
  toIsoInstant,
  toLocalDate,
  type IsoInstant,
  type LocalDate,
} from '../clock/local-date';
import {
  StaleWorkspaceError,
  type Store,
  type WorkspaceDatabase,
  type WorkspaceSchema,
  type WorkspaceWriteTransaction,
} from '../database/workspace-database';
import {
  habitActivityOn,
  nonOverlappingSchedules,
  scheduleOn,
  validScheduleHistory,
  weekdayOf,
} from '../domain/habit-history';
import type {
  ActiveSession,
  FocusSession,
  Habit,
  HabitCompletion,
  HabitSchedule,
  PomodoroCycle,
  Task,
  WorkspaceRecords,
} from '../domain/workspace-records';
import {
  defaultPreferences,
  type Preferences,
} from '../preferences/preferences.service';
import {
  assertValidBackup,
  BackupExportError,
  BackupOutput,
  serializeBackupValue,
  validateBackupOutput,
  type BackupV2,
} from './backup';
import {
  InvalidActiveSessionError,
  InvalidRecordError,
  isTaskView,
  recordValidators,
  recoverLegacySettings,
} from './record-validation';
import { taskDraftRange } from './task-title-draft-key';
import type { TaskDraftRepository } from './task-title-drafts';

export type TaskUpdateSettlement = (
  tx: WorkspaceWriteTransaction,
  task: Task,
  changed: boolean,
) => Promise<void>;

function verify<K extends Store>(
  store: K,
  value: unknown,
): WorkspaceRecords[K] {
  if (
    !(store === 'tasks' ? isTaskView(value) : recordValidators[store](value))
  ) {
    if (store === 'activeSession')
      throw new InvalidActiveSessionError('Invalid active focus session');
    throw new InvalidRecordError('Invalid ' + store + ' record');
  }
  return value as WorkspaceRecords[K];
}

class Records<K extends Store> {
  constructor(
    protected readonly database: WorkspaceDatabase,
    protected readonly name: K,
  ) {}

  protected key(action: string, ...ids: string[]): string {
    return JSON.stringify([this.name, action, ...ids]);
  }

  async get(id: string): Promise<WorkspaceRecords[K] | undefined> {
    return this.database.run(
      [this.name],
      'readonly',
      async (tx) => {
        const value = await tx.objectStore(this.name).get(id);
        return value === undefined ? undefined : verify(this.name, value);
      },
      this.key('get', id),
    );
  }

  async list(): Promise<WorkspaceRecords[K][]> {
    return this.database.run(
      [this.name],
      'readonly',
      async (tx) =>
        (await tx.objectStore(this.name).getAll()).map((value) =>
          verify(this.name, value),
        ),
      this.key('list'),
    );
  }
}

class WritableRecords<K extends Store> extends Records<K> {
  async add(value: WorkspaceRecords[K], generation?: number): Promise<void> {
    const record = verify(this.name, value);
    await this.database.write(
      [this.name],
      async (tx) => {
        await tx.objectStore(this.name).add(record);
      },
      this.key('add', record.id),
      generation,
    );
  }

  async save(value: WorkspaceRecords[K]): Promise<void> {
    const record = verify(this.name, value);
    await this.database.write(
      [this.name],
      async (tx) => {
        await tx.objectStore(this.name).put(record);
      },
      this.key('save', record.id),
    );
  }
}

class HistoricalRecords<
  K extends 'tasks' | 'habits',
> extends WritableRecords<K> {
  override async save(value: WorkspaceRecords[K]): Promise<void> {
    const record = verify(this.name, value);
    await this.database.write(
      [this.name],
      async (tx) => {
        const store = tx.objectStore(this.name);
        const existing = await store.get(record.id);
        if (existing && verify(this.name, existing).deletedAt !== null) {
          throw new DOMException('The record is deleted', 'ConstraintError');
        }
        await store.put(record);
      },
      this.key('save', record.id),
    );
  }

  override async list({ includeDeleted = false } = {}): Promise<
    WorkspaceRecords[K][]
  > {
    const records = await super.list();
    return includeDeleted
      ? records
      : records.filter((record) => record.deletedAt === null);
  }

  protected markDeleted(
    id: string,
    tombstone: (record: WorkspaceRecords[K]) => WorkspaceRecords[K],
    generation?: number,
  ): Promise<boolean> {
    return this.database.write(
      [this.name],
      async (tx) => {
        const store = tx.objectStore(this.name);
        const record = await store.get(id);
        if (record === undefined) return false;
        const historical = verify(this.name, record);
        if (historical.deletedAt !== null) return false;
        await store.put(verify(this.name, tombstone(historical)));
        return true;
      },
      this.key('softDelete', id),
      generation,
    );
  }
}

interface TaskOrderAccess {
  orders(): Promise<TaskOrder[]>;
  move(
    group: Task['status'],
    expected: number | undefined,
    ids: string[],
    id: string,
    delta: number,
  ): Promise<TaskOrder>;
  completionEvents(): Promise<TaskEvent[]>;
}

class TaskRecords extends HistoricalRecords<'tasks'> {
  listForTasks() {
    return this.database.run(
      ['tasks'],
      'readonly',
      async (tx) => {
        const store = tx.objectStore('tasks');
        const manual = store as unknown as Partial<TaskOrderAccess>;
        const [rows, orders] = await Promise.all([
          store.getAll(),
          manual.orders?.() ?? [],
        ]);
        return {
          rows: rows
            .map((row) => verify('tasks', row))
            .filter((row) => !row.deletedAt),
          orders,
        };
      },
      this.key('taskList'),
    );
  }

  completionEvents(): Promise<TaskEvent[]> {
    return this.database.run(
      ['tasks'],
      'readonly',
      (tx) => {
        const store = tx.objectStore(
          'tasks',
        ) as unknown as Partial<TaskOrderAccess>;
        return store.completionEvents?.() ?? Promise.resolve([]);
      },
      this.key('completionEvents'),
    );
  }

  move(
    group: Task['status'],
    expected: number | undefined,
    ids: string[],
    id: string,
    delta: number,
    generation: number,
  ) {
    return this.database.write(
      ['tasks'],
      (tx) => {
        const store = tx.objectStore(
          'tasks',
        ) as unknown as Partial<TaskOrderAccess>;
        if (!store.move)
          throw new Error('Manual order requires a v6 workspace');
        return store.move(group, expected, ids, id, delta);
      },
      this.key('move', id),
      generation,
    );
  }
  update(
    id: string,
    change: (current: Task) => Task | undefined,
    action: 'edit' | 'complete' | 'reopen' | 'undo' | 'delete' | 'restore',
    generation?: number,
    settle?: TaskUpdateSettlement,
  ): Promise<Task | undefined> {
    return this.database.write(
      action === 'delete' ? ['tasks', 'activeSession'] : ['tasks'],
      async (tx) => {
        const store = tx.objectStore('tasks');
        const value = await store.get(id);
        if (value === undefined) return undefined;
        const current = verify('tasks', value);
        if ((current.deletedAt !== null) !== (action === 'restore'))
          return undefined;
        const next = change(current);
        if (
          !next ||
          next.id !== id ||
          (next.deletedAt !== null) !== (action === 'delete')
        )
          return undefined;
        if (next !== current) await store.put(verify('tasks', next));
        if (action === 'delete') {
          const activeStore = tx.objectStore('activeSession');
          const queue = activeStore as FocusQueueAccess;
          if ((await queue.getQueue?.()) === id) await queue.putQueue?.(null);
          const active = await activeStore.get('active');
          if (active?.taskId === id) {
            await activeStore.put(
              verify('activeSession', {
                ...active,
                taskId: null,
                taskTitleSnapshot: null,
              }),
            );
          }
        }
        await settle?.(tx, next, next !== current);
        return next;
      },
      this.key(action, id),
      generation,
    );
  }

  async softDelete(
    id: string,
    now: IsoInstant,
    generation?: number,
  ): Promise<boolean> {
    return !!(await this.update(
      id,
      (current) => ({
        ...current,
        deletedAt: now,
        updatedAt: now,
      }),
      'delete',
      generation,
    ));
  }

  deleteForUndo(
    id: string,
    now: IsoInstant,
    generation?: number,
    original?: Task,
  ) {
    return this.update(
      id,
      (current) => {
        if (original && current.createdAt !== original.createdAt)
          return undefined;
        const deletedAt = this.nextTimestamp(current, now);
        return { ...current, deletedAt, updatedAt: deletedAt };
      },
      'delete',
      generation,
    );
  }

  undoDelete(original: Task, now: IsoInstant, generation: number) {
    return this.update(
      original.id,
      (current) =>
        original.deletedAt !== null &&
        current.createdAt === original.createdAt &&
        current.deletedAt === original.deletedAt &&
        current.updatedAt === original.updatedAt
          ? {
              ...current,
              deletedAt: null,
              updatedAt: this.nextTimestamp(current, now),
            }
          : undefined,
      'restore',
      generation,
    );
  }

  private nextTimestamp(current: Task, now: IsoInstant): IsoInstant {
    return now > current.updatedAt
      ? now
      : toIsoInstant(new Date(Date.parse(current.updatedAt) + 1));
  }
}

function habitRevision(habit: Habit, now: IsoInstant): IsoInstant {
  return now > habit.updatedAt
    ? now
    : toIsoInstant(new Date(Date.parse(habit.updatedAt) + 1));
}

import {
  habitRuleOn,
  type HabitConfiguration,
  type HabitPortableAccess,
} from '../workspace-v6/habit-activity';

function habitPortable(tx: { objectStore(name: 'habits'): unknown }) {
  return (
    tx.objectStore('habits') as { habitPortable?: () => HabitPortableAccess }
  ).habitPortable?.();
}

class HabitRecords extends HistoricalRecords<'habits'> {
  changeTracking<K extends 'log' | 'clearHistory' | 'reorder'>(
    action: K,
    generation: number,
    args: Parameters<HabitPortableAccess[K]>,
  ) {
    return this.database.write(
      ['habits', 'schedules', 'completions'],
      async (tx) => {
        const access = habitPortable(tx);
        if (!access)
          throw new Error('Habit tracking requires the v6 workspace');
        const mutate = access[action] as (
          ...values: typeof args
        ) => Promise<void>;
        await mutate(...args);
      },
      this.key(action),
      generation,
    );
  }
  readHistory() {
    return this.database.run(
      ['habits', 'schedules', 'completions'],
      'readonly',
      async (tx) => {
        const [habits, schedules, completions] = await Promise.all([
          tx.objectStore('habits').getAll(),
          tx.objectStore('schedules').getAll(),
          tx.objectStore('completions').getAll(),
        ]);
        const portable = await habitPortable(tx)?.history();
        const history = {
          portable,
          habits: habits.map((row) => verify('habits', row)),
          schedules: schedules.map((row) => verify('schedules', row)),
          completions: completions.map((row) => verify('completions', row)),
        };
        if (!validScheduleHistory(history.habits, history.schedules))
          throw new InvalidRecordError('Invalid habit schedule history');
        return history;
      },
      this.key('readHistory'),
    );
  }

  async createWithSchedule(
    habit: Habit,
    schedule: HabitSchedule,
    generation?: number,
    configuration?: HabitConfiguration,
  ): Promise<void> {
    verify('habits', habit);
    verify('schedules', schedule);
    if (
      schedule.habitId !== habit.id ||
      schedule.effectiveFrom !== habit.startDate ||
      schedule.effectiveTo !== null ||
      habit.deletedAt !== null ||
      habit.status !== 'active'
    )
      throw new DOMException(
        'Invalid initial habit schedule',
        'ConstraintError',
      );
    await this.database.write(
      ['habits', 'schedules'],
      async (tx) => {
        await tx.objectStore('habits').add(habit);
        await tx.objectStore('schedules').add(schedule);
        if (configuration)
          await habitPortable(tx)?.configure(
            habit.id,
            configuration,
            habit.startDate,
          );
      },
      this.key('createWithSchedule', habit.id),
      generation,
    );
  }

  async editWithSchedule(
    original: Habit,
    next: Pick<Habit, 'name' | 'description' | 'startDate'>,
    weekdays: HabitSchedule['weekdays'],
    scheduleId: string,
    today: LocalDate,
    now: IsoInstant,
    generation?: number,
    configuration?: HabitConfiguration,
  ): Promise<void> {
    await this.database.write(
      ['habits', 'schedules'],
      async (tx) => {
        const habits = tx.objectStore('habits');
        const value = await habits.get(original.id);
        const current = requireLiveHabit(value);
        if (
          current.updatedAt !== original.updatedAt ||
          (current.startDate <= today && next.startDate !== current.startDate)
        )
          throw new DOMException(
            'Habit details changed while editing',
            'ConstraintError',
          );

        const schedules = tx.objectStore('schedules');
        const history = (
          await schedules.index('byHabit').getAll(current.id)
        ).map((row) => verify('schedules', row));
        if (!nonOverlappingSchedules(history))
          throw new InvalidRecordError('Invalid habit schedule history');
        const open = history.find((row) => row.effectiveTo === null);
        if (
          next.startDate !== current.startDate &&
          history.some((row) => row.effectiveFrom <= today)
        )
          throw new DOMException(
            'Cannot change a start date with schedule history',
            'ConstraintError',
          );
        if (
          !open ||
          next.startDate !== current.startDate ||
          weekdays.length !== open.weekdays.length ||
          weekdays.some((day) => !open.weekdays.includes(day))
        ) {
          const effectiveFrom = next.startDate > today ? next.startDate : today;
          const replaced = history.filter((row) => row.effectiveFrom >= today);
          const reusable =
            replaced.find((row) => row.effectiveFrom === effectiveFrom) ??
            replaced.find((row) => row.id === open?.id);
          const previous = scheduleOn(history, today);
          const schedule = verify('schedules', {
            id: reusable?.id ?? scheduleId,
            habitId: current.id,
            weekdays,
            effectiveFrom,
            effectiveTo: null,
            createdAt: now,
          });
          // Keep the historical prefix, including the part of an older version
          // before today. Same-day and pending versions can be superseded.
          if (previous && previous.effectiveFrom < today)
            await schedules.put({ ...previous, effectiveTo: today });
          for (const row of replaced)
            if (row.id !== reusable?.id) await schedules.delete(row.id);
          if (reusable) await schedules.put(schedule);
          else await schedules.add(schedule);
        }
        if (configuration)
          await habitPortable(tx)?.configure(
            current.id,
            configuration,
            next.startDate > today ? next.startDate : today,
          );
        await habits.put(
          verify('habits', {
            ...current,
            ...next,
            updatedAt: habitRevision(current, now),
          }),
        );
      },
      this.key('editWithSchedule', original.id),
      generation,
    );
  }

  async setArchived(
    id: string,
    archived: boolean,
    today: LocalDate,
    now: IsoInstant,
    generation?: number,
    expected?: IsoInstant,
  ): Promise<void> {
    await this.database.write(
      ['habits'],
      async (tx) => {
        const store = tx.objectStore('habits');
        const habit = requireLiveHabit(await store.get(id));
        if (expected !== undefined && habit.updatedAt !== expected)
          throw new DOMException(
            'Habit changed before archive action',
            'ConstraintError',
          );
        if ((habit.status === 'archived') === archived) return;
        const last = habit.archivePeriods.at(-1);
        if (last && today < (last.until ?? last.from))
          throw new DOMException(
            'Archive change precedes previous history',
            'ConstraintError',
          );
        const archivePeriods = [...habit.archivePeriods];
        if (archived) {
          archivePeriods.push({ from: today, until: null });
        } else {
          if (!last) throw new InvalidRecordError('Missing archive period');
          archivePeriods[archivePeriods.length - 1] = {
            from: last.from,
            until: today,
          };
        }
        await store.put(
          verify('habits', {
            ...habit,
            archivePeriods,
            archivedAt: archived ? now : null,
            status: archived ? 'archived' : 'active',
            updatedAt: habitRevision(habit, now),
          }),
        );
      },
      this.key(archived ? 'archive' : 'restore', id),
      generation,
    );
  }

  async softDelete(
    id: string,
    deletedAt: IsoInstant,
    deletedLocalDate: LocalDate,
    generation?: number,
  ): Promise<boolean> {
    if (!isLocalDate(deletedLocalDate))
      throw new TypeError('Invalid effective habit deletion date');
    return this.markDeleted(
      id,
      (record: Habit) => ({
        ...record,
        deletedAt,
        deletedLocalDate,
        updatedAt: deletedAt,
      }),
      generation,
    );
  }

  deleteForUndo(
    original: Habit,
    now: IsoInstant,
    date: LocalDate,
    generation: number,
  ): Promise<Habit> {
    return this.changeDeletion(original, now, date, generation);
  }

  undoDelete(
    tombstone: Habit,
    now: IsoInstant,
    generation: number,
  ): Promise<Habit> {
    return this.changeDeletion(tombstone, now, null, generation);
  }

  private changeDeletion(
    original: Habit,
    now: IsoInstant,
    date: LocalDate | null,
    generation: number,
  ): Promise<Habit> {
    return this.database.write(
      ['habits'],
      async (tx) => {
        const store = tx.objectStore('habits');
        const value = await store.get(original.id);
        const current = value && verify('habits', value);
        if (
          !current ||
          current.createdAt !== original.createdAt ||
          current.updatedAt !== original.updatedAt ||
          current.deletedAt !== original.deletedAt ||
          current.deletedLocalDate !== original.deletedLocalDate ||
          (current.deletedAt === null) !== (date !== null)
        )
          throw new DOMException(
            'Habit changed before deletion action',
            'ConstraintError',
          );
        const next = verify('habits', {
          ...current,
          deletedAt: date === null ? null : now,
          deletedLocalDate: date,
          updatedAt: habitRevision(current, now),
        });
        await store.put(next);
        return next;
      },
      this.key(date === null ? 'undoDelete' : 'softDelete', original.id),
      generation,
    );
  }
}

function requireLiveHabit(value: unknown): Habit {
  const habit = value === undefined ? undefined : verify('habits', value);
  if (!habit || habit.deletedAt !== null) {
    throw new DOMException(
      'Schedule requires a habit that has not been deleted',
      'ConstraintError',
    );
  }
  return habit;
}

class ScheduleRecords extends Records<'schedules'> {
  async add(value: HabitSchedule): Promise<void> {
    const next = verify('schedules', value);
    await this.database.write(
      ['habits', 'schedules'],
      async (tx) => {
        requireLiveHabit(await tx.objectStore('habits').get(next.habitId));
        const store = tx.objectStore('schedules');
        const history = (await store.index('byHabit').getAll(next.habitId)).map(
          (row) => verify('schedules', row),
        );
        if (!nonOverlappingSchedules([...history, next])) {
          throw new DOMException(
            'Schedule overlaps existing history',
            'ConstraintError',
          );
        }
        await store.add(next);
      },
      this.key('add', next.id),
    );
  }

  async replace(value: HabitSchedule): Promise<void> {
    const next = verify('schedules', value);
    await this.database.write(
      ['habits', 'schedules'],
      async (tx) => {
        requireLiveHabit(await tx.objectStore('habits').get(next.habitId));
        const store = tx.objectStore('schedules');
        const history = (await store.index('byHabit').getAll(next.habitId)).map(
          (row) => verify('schedules', row),
        );
        const current = history.find((row) => row.effectiveTo === null);
        if (
          !current ||
          next.effectiveTo !== null ||
          next.effectiveFrom <= current.effectiveFrom
        ) {
          throw new DOMException(
            'Replacement requires a later start date and an open schedule',
            'ConstraintError',
          );
        }
        const closed = { ...current, effectiveTo: next.effectiveFrom };
        if (
          !nonOverlappingSchedules([
            ...history.filter((row) => row.id !== current.id),
            closed,
            next,
          ])
        ) {
          throw new DOMException(
            'Schedule overlaps existing history',
            'ConstraintError',
          );
        }
        await store.put(closed);
        await store.add(next);
      },
      this.key('replace', next.id),
    );
  }
}

class DeletableRecords<
  K extends 'completions' | 'sessions' | 'activeSession',
> extends WritableRecords<K> {
  async delete(id: string, generation?: number): Promise<void> {
    await this.database.write(
      [this.name],
      (tx) => tx.objectStore(this.name).delete(id),
      this.key('delete', id),
      generation,
    );
  }
}

type FocusHistoryAccess = {
  historyEvidence?(): Promise<Mixed['extensions']['focusEvidence']>;
  tombstone?(
    id: string,
    change: IsoInstant | number | undefined,
  ): Promise<boolean | number>;
  completionReceipt?(id: string): Promise<FocusSession | undefined>;
};

class SessionRecords extends DeletableRecords<'sessions'> {
  historySnapshot() {
    return this.database.run(
      ['sessions', 'metadata'],
      'readonly',
      async (tx) => {
        const store = tx.objectStore('sessions');
        const [rows, metadata, evidence] = await Promise.all([
          store.getAll(),
          tx.objectStore('metadata').get('workspace'),
          (store as FocusHistoryAccess).historyEvidence?.(),
        ]);
        return {
          rows: rows.map((row) => verify('sessions', row)),
          metadata: verify('metadata', metadata),
          evidence: evidence ?? [],
        };
      },
      'sessions:history-snapshot',
    );
  }

  editHistory(
    expected: FocusSession,
    generation: number,
    change: 'delete' | { taskId: string | null } | { undoRevision: number },
  ) {
    return this.database
      .write(
        ['sessions', 'tasks'],
        async (tx) => {
          const store = tx.objectStore('sessions');
          const stored = await store.get(expected.id);
          if (!stored) return 'conflict' as const;
          const current = verify('sessions', stored);
          const access = store as FocusHistoryAccess;
          if (typeof change === 'object' && 'undoRevision' in change)
            return (await access.tombstone?.(current.id, change.undoRevision))
              ? ('saved' as const)
              : ('conflict' as const);
          if (
            Object.entries(current).some(
              ([field, value]) =>
                value !== expected[field as keyof FocusSession],
            )
          )
            return 'conflict' as const;
          if (change === 'delete') {
            const revision = await access.tombstone?.(
              current.id,
              toIsoInstant(new Date()),
            );
            return typeof revision === 'number'
              ? revision
              : ('conflict' as const);
          } else {
            if ((await access.tombstone?.(current.id, undefined)) === false)
              return 'conflict' as const;
            const { taskId } = change;
            const storedTask = taskId
              ? await tx.objectStore('tasks').get(taskId)
              : undefined;
            const task = storedTask ? verify('tasks', storedTask) : undefined;
            if (taskId && (!task || task.deletedAt))
              return 'task-unavailable' as const;
            await store.put(
              verify('sessions', {
                ...current,
                taskId,
                taskTitleSnapshot: task?.title ?? null,
              }),
            );
          }
          return 'saved' as const;
        },
        this.key('edit-history', expected.id),
        generation,
      )
      .catch((error: unknown) => {
        if (error instanceof StaleWorkspaceError) return 'conflict' as const;
        throw error;
      });
  }

  async saveIfAbsent(value: FocusSession): Promise<boolean> {
    const record = verify('sessions', value);
    return this.database.write(
      ['sessions'],
      async (tx) => {
        const store = tx.objectStore('sessions');
        if ((await store.getKey(record.id)) !== undefined) return false;
        await store.add(record);
        return true;
      },
      this.key('saveIfAbsent', record.id),
    );
  }
}

class CompletionRecords extends DeletableRecords<'completions'> {
  setOccurrence(
    habitId: string,
    date: LocalDate,
    change:
      | { complete: true; id: string; now: IsoInstant }
      | { complete: false; id: string },
    generation?: number,
    observed?: {
      today: LocalDate;
      schedule: HabitSchedule;
      followsToday: boolean;
      updatedAt?: IsoInstant;
    },
  ): Promise<void> {
    return this.database.write(
      ['habits', 'schedules', 'completions'],
      async (tx) => {
        const habit = requireLiveHabit(
          await tx.objectStore('habits').get(habitId),
        );
        const schedules = (
          await tx.objectStore('schedules').index('byHabit').getAll(habitId)
        ).map((row) => verify('schedules', row));
        const schedule = scheduleOn(schedules, date);
        const today = observed?.today ?? toLocalDate(new Date());
        const portable = await habitPortable(tx)?.history();
        const rule =
          portable &&
          habitRuleOn(
            portable.habitRules.filter((row) => row.habitId === habitId),
            date,
          );
        if (
          !isLocalDate(date) ||
          (observed?.updatedAt !== undefined &&
            observed.updatedAt !== habit.updatedAt) ||
          rule?.kind === 'measurable' ||
          date > today ||
          (observed?.followsToday && date !== toLocalDate(new Date())) ||
          habitActivityOn(habit, date) !== 'active' ||
          !schedule?.weekdays.includes(weekdayOf(date)) ||
          (observed &&
            (observed.schedule.id !== schedule.id ||
              observed.schedule.weekdays.length !== schedule.weekdays.length ||
              !schedule.weekdays.every((day) =>
                observed.schedule.weekdays.includes(day),
              )))
        )
          throw new DOMException(
            'Habit is not scheduled on that date',
            'ConstraintError',
          );
        const store = tx.objectStore('completions');
        const value = await store.index('byOccurrence').get([habitId, date]);
        const current =
          value === undefined ? undefined : verify('completions', value);
        if (change.complete && !current) {
          const completion: HabitCompletion = {
            id: change.id,
            habitId,
            habitNameSnapshot: habit.name,
            scheduledDate: date,
            completedAt: change.now,
          };
          await store.add(verify('completions', completion));
        } else if (!change.complete && current?.id === change.id) {
          await store.delete(current.id);
        } else if (!change.complete && current) {
          throw new DOMException(
            'Completion changed before undo',
            'ConstraintError',
          );
        }
      },
      this.key(change.complete ? 'complete' : 'undo', habitId, date),
      generation,
    );
  }

  async getOccurrence(
    habitId: string,
    date: LocalDate,
  ): Promise<WorkspaceRecords['completions'] | undefined> {
    return this.database.run(
      ['completions'],
      'readonly',
      async (tx) => {
        const value = await tx
          .objectStore('completions')
          .index('byOccurrence')
          .get([habitId, date]);
        return value === undefined ? undefined : verify('completions', value);
      },
      this.key('getOccurrence', habitId, date),
    );
  }
}

export function sameFocusRevision(
  left: ActiveSession | undefined,
  right: ActiveSession | undefined,
): boolean {
  if (!left || !right) return left === right;
  if (left.sessionId !== right.sessionId) return false;
  if (left.timing || right.timing)
    return left.timing?.revision === right.timing?.revision;
  return (
    left.startedAt === right.startedAt &&
    left.resumedAt === right.resumedAt &&
    left.status === right.status &&
    left.type === right.type &&
    left.accumulatedActiveMs === right.accumulatedActiveMs &&
    left.plannedDurationMs === right.plannedDurationMs &&
    left.taskId === right.taskId &&
    left.taskTitleSnapshot === right.taskTitleSnapshot
  );
}

export class UnavailableFocusTaskError extends Error {}

export type WorkspaceClearIntent = Readonly<{ id: string; generation: number }>;
export function isWorkspaceClearIntent(
  value: unknown,
): value is WorkspaceClearIntent {
  return (
    !!value &&
    typeof value === 'object' &&
    'id' in value &&
    typeof value.id === 'string' &&
    /^[a-z0-9-]{1,100}$/i.test(value.id) &&
    'generation' in value &&
    typeof value.generation === 'number' &&
    Number.isSafeInteger(value.generation) &&
    value.generation >= 0
  );
}
type ClearReceipt = Readonly<{
  id: string;
  kind: 'clear-workspace';
  generation: number;
}>;

interface FocusSnapshot {
  metadata: WorkspaceRecords['metadata'];
  active: ActiveSession | undefined;
  cycle: PomodoroCycle | undefined;
  settings: WorkspaceRecords['settings'] | undefined;
  queuedTask: string | null;
  cues: FocusCueSettings | null;
  ownsTimer: boolean;
}

type FocusQueueAccess = {
  getQueue?(): Promise<string | null>;
  putQueue?(taskId: string | null): Promise<unknown>;
  ownsTimer?(): Promise<boolean>;
};

export type FocusCueSettings = NonNullable<
  Mixed['extensions']['focusCueSettings']
>;
export type FocusCuePreferences = Omit<FocusCueSettings, 'revision'>;
interface DurationGoalAccess {
  readGoals(): Promise<DurationGoal[]>;
  writeGoal(
    date: LocalDate,
    observed: DurationGoal | undefined,
    preference: GoalPreference,
  ): Promise<void>;
}

type FocusCueAccess = {
  getCues?(): Promise<FocusCueSettings | null>;
  putCues?(cues: FocusCuePreferences): Promise<FocusCueSettings>;
};

function sameCycle(
  left: PomodoroCycle | undefined,
  right: PomodoroCycle | undefined,
): boolean {
  return (
    left?.revision === right?.revision &&
    left?.pendingBreak === right?.pendingBreak &&
    left?.completedFocusSessions === right?.completedFocusSessions
  );
}

export class WorkspaceRepository {
  taskDrafts(Repository: typeof TaskDraftRepository): TaskDraftRepository {
    return new Repository(this.database);
  }
  readonly tasks;
  readonly habits;
  readonly schedules;
  readonly completions;
  readonly sessions;
  readonly activeSession;
  readonly cycle;
  readonly settings;

  async readMetadata() {
    const metadata = await this.database.run(
      ['metadata'],
      'readonly',
      async (tx) =>
        verify('metadata', await tx.objectStore('metadata').get('workspace')),
      'workspace:metadata',
    );
    this.database.observeGeneration(metadata.generation);
    return metadata;
  }

  writePreferences(
    change: (current: Preferences) => Preferences,
    generation?: number,
  ) {
    return this.database.write(
      ['metadata'],
      async (tx) => {
        const store = tx.objectStore('metadata');
        const current = verify('metadata', await store.get('workspace'));
        const preferences = change(current.preferences ?? defaultPreferences);
        const metadata = verify('metadata', {
          ...current,
          revision: current.revision + 1,
          preferences,
        });
        await store.put(metadata);
        return metadata;
      },
      'workspace:preferences',
      generation,
    );
  }

  initializePreferences(preferences: Preferences, generation?: number) {
    return this.database.write(
      ['metadata'],
      async (tx) => {
        const store = tx.objectStore('metadata');
        const current = verify('metadata', await store.get('workspace'));
        if (current.preferences) return current;
        const metadata = verify('metadata', {
          ...current,
          revision: current.revision + 1,
          preferences,
        });
        await store.put(metadata);
        return metadata;
      },
      'workspace:initializePreferences',
      generation,
    );
  }

  readDurationGoals() {
    return this.database.run(
      ['settings', 'metadata'],
      'readonly',
      async (tx) => {
        const metadata = verify(
          'metadata',
          await tx.objectStore('metadata').get('workspace'),
        );
        const goals = await (
          tx.objectStore('settings') as unknown as DurationGoalAccess
        ).readGoals();
        return { generation: metadata.generation, goals };
      },
      'focus:duration-goals',
    );
  }

  setDurationGoal(
    date: LocalDate,
    observed: DurationGoal | undefined,
    preference: GoalPreference,
    generation: number,
  ) {
    return this.database.write(
      ['settings'],
      (tx) =>
        (tx.objectStore('settings') as unknown as DurationGoalAccess).writeGoal(
          date,
          observed,
          preference,
        ),
      'focus:save-duration-goal',
      generation,
    );
  }

  focusSnapshot() {
    return this.database.run(
      ['activeSession', 'cycle', 'settings', 'metadata'],
      'readonly',
      async (tx) => {
        const activeStore = tx.objectStore('activeSession');
        const settingsStore = tx.objectStore('settings');
        const [active, cycle, settings, metadata, queuedTask, cues, ownsTimer] =
          await Promise.all([
            activeStore.get('active'),
            tx.objectStore('cycle').get('cycle'),
            tx.objectStore('settings').get('settings'),
            tx.objectStore('metadata').get('workspace'),
            (activeStore as FocusQueueAccess).getQueue?.(),
            (settingsStore as FocusCueAccess).getCues?.(),
            (activeStore as FocusQueueAccess).ownsTimer?.(),
          ]);
        return {
          metadata: verify('metadata', metadata),
          queuedTask: queuedTask ?? null,
          cues: cues ?? null,
          ownsTimer: ownsTimer ?? true,
          active:
            active === undefined ? undefined : verify('activeSession', active),
          cycle: cycle === undefined ? undefined : verify('cycle', cycle),
          settings:
            settings === undefined
              ? undefined
              : recoverLegacySettings(settings),
        };
      },
      'focus:read',
    );
  }

  queueFocusTask(taskId: string | null, generation: number) {
    return this.database.write(
      ['activeSession', 'tasks'],
      async (tx) => {
        const store = tx.objectStore('activeSession');
        const active = await store.get('active');
        if (active && (active.type === 'timer' || active.type === 'stopwatch'))
          return false;
        if (taskId) {
          const task = await tx.objectStore('tasks').get(taskId);
          if (!task || verify('tasks', task).deletedAt)
            throw new UnavailableFocusTaskError(
              'Task is no longer available for focus',
            );
        }
        await (store as FocusQueueAccess).putQueue?.(taskId);
        return true;
      },
      'focus:queue-task',
      generation,
    );
  }

  focusCompletionCommitted(expected: FocusSession, generation: number) {
    return this.database.run(
      ['sessions', 'activeSession', 'metadata'],
      'readonly',
      async (tx) => {
        const metadata = verify(
          'metadata',
          await tx.objectStore('metadata').get('workspace'),
        );
        const active = await tx.objectStore('activeSession').get('active');
        const sessions = tx.objectStore('sessions');
        const receipt = await (
          sessions as FocusHistoryAccess
        ).completionReceipt?.(expected.id);
        const stored = receipt ?? (await sessions.get(expected.id));
        if (
          metadata.generation !== generation ||
          stored === undefined ||
          (active && verify('activeSession', active).sessionId === expected.id)
        )
          return false;
        return Object.entries(verify('sessions', stored)).every(
          ([key, value]) =>
            key === 'taskTitleSnapshot' ||
            value === expected[key as keyof FocusSession],
        );
      },
      'focus:completion-status',
    );
  }

  updateFocus(
    expected: Pick<FocusSnapshot, 'active' | 'cycle' | 'metadata'>,
    transition: (
      snapshot: FocusSnapshot,
      task?: Pick<ActiveSession, 'taskId' | 'taskTitleSnapshot'>,
    ) =>
      | {
          active: ActiveSession | null;
          completion?: FocusSession;
          cycle?: PomodoroCycle;
          cue?: 'focus' | 'break';
        }
      | undefined,
    action: string,
    requestedTaskId?: string,
  ) {
    return this.database
      .write(
        ['activeSession', 'sessions', 'cycle', 'settings', 'tasks', 'metadata'],
        async (tx) => {
          const activeStore = tx.objectStore('activeSession');
          const cycleStore = tx.objectStore('cycle');
          const stored = await activeStore.get('active');
          const storedCycle = await cycleStore.get('cycle');
          const active =
            stored === undefined ? undefined : verify('activeSession', stored);
          const cycle =
            storedCycle === undefined
              ? undefined
              : verify('cycle', storedCycle);
          const storedSettings = await tx
            .objectStore('settings')
            .get('settings');
          const settings =
            storedSettings === undefined
              ? undefined
              : recoverLegacySettings(storedSettings);
          const metadata = verify(
            'metadata',
            await tx.objectStore('metadata').get('workspace'),
          );
          const queue = activeStore as FocusQueueAccess;
          const queuedTask = (await queue.getQueue?.()) ?? null;
          const cues =
            (await (
              tx.objectStore('settings') as FocusCueAccess
            ).getCues?.()) ?? null;
          const ownsTimer = (await queue.ownsTimer?.()) ?? true;
          const snapshot = {
            active,
            cycle,
            settings,
            metadata,
            queuedTask,
            cues,
            ownsTimer,
          };
          if (
            expected.metadata.generation !== metadata.generation ||
            !sameFocusRevision(expected.active, active) ||
            !sameCycle(expected.cycle, cycle)
          )
            return { ...snapshot, result: 'conflict' as const };
          if (!ownsTimer && (action === 'checkpoint' || action === 'recover'))
            return { ...snapshot, result: 'unchanged' as const };
          const tasks = tx.objectStore('tasks');
          let association:
            Pick<ActiveSession, 'taskId' | 'taskTitleSnapshot'> | undefined;
          if (
            requestedTaskId &&
            (action === 'assign-task' || (!active && !cycle?.pendingBreak))
          ) {
            const row = await tasks.get(requestedTaskId);
            const task = row === undefined ? undefined : verify('tasks', row);
            if (!task || task.deletedAt)
              throw new UnavailableFocusTaskError(
                'Task is no longer available for focus',
              );
            association = { taskId: task.id, taskTitleSnapshot: task.title };
          }
          const next = transition(snapshot, association);
          if (!next) return { ...snapshot, result: 'unchanged' as const };
          if (
            storedSettings !== undefined &&
            !recordValidators.settings(storedSettings) &&
            settings
          )
            await tx.objectStore('settings').put(verify('settings', settings));

          if (next.completion) {
            const row = active?.taskId
              ? await tasks.get(active.taskId)
              : undefined;
            const completion = verify('sessions', {
              ...next.completion,
              taskTitleSnapshot: isTaskView(row)
                ? row.title
                : next.completion.taskTitleSnapshot,
            });
            if (
              active?.sessionId !== completion.id ||
              next.active?.sessionId === completion.id
            )
              throw new InvalidRecordError(
                'Focus completion does not match active session',
              );
            const sessions = tx.objectStore('sessions');
            if ((await sessions.getKey(completion.id)) !== undefined)
              throw new InvalidActiveSessionError(
                'Focus session is both active and in history',
              );
            await sessions.add(completion);
          }
          if (next.cycle) await cycleStore.put(verify('cycle', next.cycle));
          if (next.active)
            await activeStore.put(verify('activeSession', next.active));
          else await activeStore.delete('active');
          const startedFocus =
            action === 'start' || action === 'start-stopwatch';
          if (startedFocus && queuedTask) await queue.putQueue?.(null);
          return {
            active: next.active ?? undefined,
            cycle: next.cycle ?? cycle,
            settings,
            metadata,
            cues,
            ownsTimer: true,
            queuedTask: startedFocus ? null : queuedTask,
            cue: next.cue,
            historyChanged: next.completion !== undefined,
            result: 'committed' as const,
          };
        },
        'focus:' + action,
        expected.metadata.generation,
      )
      .catch(async (error: unknown) => {
        if (!(error instanceof StaleWorkspaceError)) throw error;
        return { ...(await this.focusSnapshot()), result: 'conflict' as const };
      });
  }

  updateFocusSettings(
    change: (
      current: WorkspaceRecords['settings'] | undefined,
    ) => WorkspaceRecords['settings'],
    generation?: number,
    cues?: FocusCuePreferences,
  ) {
    return this.database.write(
      ['settings', 'metadata'],
      async (tx) => {
        const store = tx.objectStore('settings');
        const existing = await store.get('settings');
        const next = verify(
          'settings',
          change(
            existing === undefined
              ? undefined
              : recoverLegacySettings(existing),
          ),
        );
        await store.put(next);
        if (cues) await (store as FocusCueAccess).putCues?.(cues);
        return next;
      },
      'focus:settings',
      generation,
    );
  }

  constructor(private readonly database: WorkspaceDatabase) {
    this.tasks = new TaskRecords(database, 'tasks');
    this.habits = new HabitRecords(database, 'habits');
    this.schedules = new ScheduleRecords(database, 'schedules');
    this.completions = new CompletionRecords(database, 'completions');
    this.sessions = new SessionRecords(database, 'sessions');
    this.activeSession = new DeletableRecords(database, 'activeSession');
    this.cycle = new WritableRecords(database, 'cycle');
    this.settings = new WritableRecords(database, 'settings');
  }

  snapshot(exportedAt: IsoInstant): Promise<BackupV2> {
    return this.database.run(
      [
        'tasks',
        'habits',
        'schedules',
        'completions',
        'sessions',
        'settings',
        'metadata',
      ],
      'readonly',
      async (tx) => {
        const [
          tasks,
          habits,
          schedules,
          completions,
          sessions,
          settings,
          metadata,
        ] = await Promise.all([
          tx.objectStore('tasks').getAll(),
          tx.objectStore('habits').getAll(),
          tx.objectStore('schedules').getAll(),
          tx.objectStore('completions').getAll(),
          tx.objectStore('sessions').getAll(),
          tx.objectStore('settings').get('settings'),
          tx.objectStore('metadata').get('workspace'),
        ]);
        return {
          format: 'doop-backup',
          version: 2,
          exportedAt,
          tasks: tasks.map((value) => verify('tasks', value)),
          habits: habits.map((value) => verify('habits', value)),
          schedules: schedules.map((value) => verify('schedules', value)),
          completions: completions.map((value) => verify('completions', value)),
          sessions: sessions.map((value) => verify('sessions', value)),
          settings: {
            preferences:
              verify('metadata', metadata).preferences ?? defaultPreferences,
            workspace:
              settings === undefined ? null : recoverLegacySettings(settings),
          },
        };
      },
      'backup:snapshot',
    );
  }

  readProgress() {
    return this.database.run(
      ['tasks', 'habits', 'schedules', 'completions', 'sessions'],
      'readonly',
      async (tx) => {
        const [tasks, habits, schedules, completions, sessions] =
          await Promise.all([
            tx.objectStore('tasks').getAll(),
            tx.objectStore('habits').getAll(),
            tx.objectStore('schedules').getAll(),
            tx.objectStore('completions').getAll(),
            tx.objectStore('sessions').getAll(),
          ]);
        const rows = {
          tasks: tasks.map((row) => verify('tasks', row)),
          habits: habits.map((row) => verify('habits', row)),
          schedules: schedules.map((row) => verify('schedules', row)),
          completions: completions.map((row) => verify('completions', row)),
          sessions: sessions.map((row) => verify('sessions', row)),
          portableHabits: await habitPortable(tx)?.history(),
          taskEvents: await (
            tx.objectStore('tasks') as unknown as Partial<TaskOrderAccess>
          ).completionEvents?.(),
          focusEvidence: await (
            tx.objectStore('sessions') as FocusHistoryAccess
          ).historyEvidence?.(),
        };
        if (!validScheduleHistory(rows.habits, rows.schedules))
          throw new InvalidRecordError('Invalid habit schedule history');
        return rows;
      },
      'progress:read',
    );
  }

  async exportBackup(exportedAt: IsoInstant): Promise<Blob> {
    if (this.database.portableDevelopment)
      return this.database.exportPortable(exportedAt);
    const collections = [
      'tasks',
      'habits',
      'schedules',
      'completions',
      'sessions',
    ] as const;
    const file = await this.database.run(
      [...collections, 'settings', 'metadata'],
      'readonly',
      async (tx) => {
        try {
          const output = new BackupOutput();
          output.append(
            '{"format":"doop-backup","version":2,"exportedAt":' +
              serializeBackupValue(exportedAt),
          );
          for (const name of collections) {
            output.append(',' + serializeBackupValue(name) + ':[');
            let separator = '';
            for (
              let cursor = await tx.objectStore(name).openCursor();
              cursor;
              cursor = await cursor.continue()
            ) {
              const row = verify(name, cursor.value);
              output.append(separator);
              output.append(serializeBackupValue(row));
              separator = ',';
            }
            output.append(']');
          }
          const metadata = verify(
            'metadata',
            await tx.objectStore('metadata').get('workspace'),
          );
          const settings = await tx.objectStore('settings').get('settings');
          if (
            metadata.preferences === null ||
            (settings !== undefined && !recordValidators.settings(settings))
          )
            throw new BackupExportError('validation');
          output.append(
            ',"settings":' +
              serializeBackupValue({
                preferences: metadata.preferences,
                workspace:
                  settings === undefined ? null : verify('settings', settings),
              }) +
              '}',
          );
          return output.finish();
        } catch (error) {
          if (error instanceof BackupExportError) return error;
          throw error;
        }
      },
      'backup:export',
    );
    if (file instanceof BackupExportError) throw file;
    return validateBackupOutput(file);
  }

  async replaceWorkspace(
    backup: BackupV2 | null,
  ): Promise<WorkspaceRecords['metadata']> {
    if (backup && this.database.portableDevelopment)
      throw new Error(
        'Workspace replacement requires a separately qualified restore flow',
      );
    if (backup) assertValidBackup(backup);
    const metadata = await this.database.write(
      replacementStores,
      (tx) => replaceWorkspaceRecords(tx, backup),
      'backup:replace',
    );
    this.database.observeGeneration(metadata.generation);
    return metadata;
  }

  async wasWorkspaceCleared(intent: WorkspaceClearIntent): Promise<boolean> {
    if (!isWorkspaceClearIntent(intent))
      throw new TypeError('Invalid workspace operation identity');
    return this.database.run(['metadata'], 'readonly', async (tx) => {
      const row: unknown = await tx
        .objectStore('metadata')
        .get('receipt:clear:' + intent.id);
      if (row === undefined) return false;
      if (
        !row ||
        typeof row !== 'object' ||
        !('kind' in row) ||
        row.kind !== 'clear-workspace' ||
        !('generation' in row) ||
        row.generation !== intent.generation + 1
      )
        throw new InvalidRecordError('Workspace operation identity conflict');
      return true;
    });
  }

  // The receipt shares the transaction that clears records and advances the generation.
  async clearWorkspace(intent: WorkspaceClearIntent): Promise<void> {
    if (this.database.portableDevelopment)
      throw new Error('Use the protected data management operation');
    if (await this.wasWorkspaceCleared(intent)) return;
    try {
      const metadata = await this.database.write(
        replacementStores,
        async (tx) => {
          const result = await replaceWorkspaceRecords(tx, null);
          const receipt: ClearReceipt = {
            id: 'receipt:clear:' + intent.id,
            kind: 'clear-workspace',
            generation: result.generation,
          };
          // Reserved metadata keys do not change the v5 object-store schema.
          await tx
            .objectStore('metadata')
            .add(receipt as unknown as WorkspaceRecords['metadata']);
          return result;
        },
        'workspace:clear',
        intent.generation,
      );
      this.database.observeGeneration(metadata.generation);
    } catch (error) {
      // The transaction may have committed even if the response was lost.
      if (!(await this.wasWorkspaceCleared(intent))) throw error;
    }
  }
}

const replacedStores = [
  'tasks',
  'habits',
  'schedules',
  'completions',
  'sessions',
  'settings',
  'cycle',
  'activeSession',
] as const;

export const replacementStores = [...replacedStores, 'metadata'] as const;

// The caller validates the backup and controls the enclosing transaction.
export async function replaceWorkspaceRecords(
  tx: IDBPTransaction<WorkspaceSchema, Store[], 'readwrite'>,
  backup: BackupV2 | null,
): Promise<WorkspaceRecords['metadata']> {
  await Promise.all(replacedStores.map((name) => tx.objectStore(name).clear()));
  if (backup) {
    const { tasks, habits, schedules, completions, sessions, settings } =
      backup;
    await Promise.all([
      ...tasks.map((row) => tx.objectStore('tasks').add(row)),
      ...habits.map((row) => tx.objectStore('habits').add(row)),
      ...schedules.map((row) => tx.objectStore('schedules').add(row)),
      ...completions.map((row) => tx.objectStore('completions').add(row)),
      ...sessions.map((row) => tx.objectStore('sessions').add(row)),
      settings.workspace && tx.objectStore('settings').add(settings.workspace),
    ]);
  }
  const metadataStore = tx.objectStore('metadata');
  await metadataStore.delete(taskDraftRange());
  const previous = verify('metadata', await metadataStore.get('workspace'));
  const metadata = verify('metadata', {
    ...previous,
    generation: previous.generation + 1,
    revision: previous.revision + 1,
    preferences: backup?.settings.preferences ?? defaultPreferences,
  });
  await metadataStore.put(metadata);
  return metadata;
}
