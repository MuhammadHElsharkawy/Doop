import {
  isLocalDate,
  toIsoInstant,
  toLocalDate,
} from '../../src/app/core/clock/local-date';
import {
  habitActivityOn,
  scheduleOn,
  weekdayOf,
} from '../../src/app/core/domain/habit-history';
import type {
  Habit,
  HabitCompletion,
  HabitSchedule,
  Task,
  FocusSession,
  WorkspaceSettings,
} from '../../src/app/core/domain/workspace-records';
import { defaultFocusSettings } from '../../src/app/features/focus/domain/focus-settings';
import type { Mixed } from '../read-only-recovery/mixed-contract';

type TaskPatch = Pick<
  Task,
  'title' | 'dueDate' | 'priority' | 'expectedSessions'
>;
export type Command =
  | { kind: 'create-task'; values: TaskPatch }
  | { kind: 'edit-task'; id: string; values: TaskPatch }
  | {
      kind: 'task-state';
      id: string;
      action: 'complete' | 'reopen' | 'delete' | 'undo';
    }
  | { kind: 'create-habit'; name: string; days: HabitSchedule['weekdays'] }
  | { kind: 'habit-archive'; id: string; archived: boolean }
  | { kind: 'habit-occurrence'; id: string; date: string; done: boolean }
  | { kind: 'focus-task'; id: string; taskId: string | null }
  | {
      kind: 'settings';
      appearance: 'system' | 'light' | 'dark';
      weekStart: 0 | 1 | 6;
      focus?: Pick<
        WorkspaceSettings,
        | 'focusDurationMinutes'
        | 'shortBreakDurationMinutes'
        | 'longBreakDurationMinutes'
        | 'focusSessionsBeforeLongBreak'
        | 'breakTransition'
      >;
    };

type Rows = {
  tasks: Task;
  habits: Habit;
  schedules: HabitSchedule;
  completions: HabitCompletion;
  sessions: FocusSession;
};
type Change = {
  [K in keyof Rows]: {
    store: K;
    id: string;
    before: Rows[K] | null;
    after: Rows[K] | null;
  };
}[keyof Rows];

export function habitRestricted(model: Mixed, id: string) {
  const { extensions } = model;
  return (
    extensions.habitRules.some((row) => row.habitId === id) ||
    extensions.habitHistoryEpochs.some((row) => row.habitId === id)
  );
}
export function taskStateRestricted(model: Mixed, id: string) {
  return (
    model.extensions.taskOrders.length > 0 ||
    model.extensions.taskCompletionEvents.some((row) => row.taskId === id)
  );
}
export function makePlan(source: Mixed, command: Command, date: Date) {
  const model = structuredClone(source);
  const { base, extensions } = model;
  const now = toIsoInstant(date);
  const today = toLocalDate(date);
  const changes: Change[] = [];
  const task = (id: string) => {
    const row = base.tasks.find((task) => task.id === id);
    if (!row) throw new Error('Task is unavailable.');
    return row;
  };
  function taskFields(values: TaskPatch): TaskPatch {
    return {
      title: values.title.trim(),
      dueDate: values.dueDate,
      priority: values.priority,
      expectedSessions: values.expectedSessions,
    };
  }
  switch (command.kind) {
    case 'create-task': {
      if (extensions.taskOrders.length)
        throw new Error('Task creation requires manual-order compatibility.');
      const after: Task = {
        ...taskFields(command.values),
        id: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        status: 'pending',
        completedAt: null,
      };
      base.tasks.push(after);
      changes.push({ store: 'tasks', id: after.id, before: null, after });
      break;
    }
    case 'edit-task':
    case 'task-state': {
      const before = task(command.id);
      if (
        !!before.deletedAt !==
        (command.kind === 'task-state' && command.action === 'undo')
      )
        throw new Error('Task action differs from its current state.');
      let after: Task = { ...before, updatedAt: now };
      if (command.kind === 'edit-task')
        after = { ...after, ...taskFields(command.values) };
      else {
        if (taskStateRestricted(model, before.id))
          throw new Error(
            'Task lifecycle is unavailable for records with v6 history or manual order.',
          );
        switch (command.action) {
          case 'complete':
            if (before.status === 'completed')
              throw new Error('Task is already complete.');
            after = { ...after, status: 'completed', completedAt: now };
            break;
          case 'reopen':
            if (before.status === 'pending')
              throw new Error('Task is already open.');
            after = { ...after, status: 'pending', completedAt: null };
            break;
          case 'delete':
            after.deletedAt = now;
            break;
          case 'undo':
            after.deletedAt = null;
            break;
        }
      }
      base.tasks[base.tasks.indexOf(before)] = after;
      changes.push({ store: 'tasks', id: after.id, before, after });
      break;
    }
    case 'create-habit': {
      if (extensions.habitOrder)
        throw new Error('Habit creation requires manual-order compatibility.');
      const habit: Habit = {
        id: crypto.randomUUID(),
        name: command.name.trim(),
        description: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        deletedLocalDate: null,
        startDate: today,
        status: 'active',
        archivedAt: null,
        archivePeriods: [],
      };
      const schedule: HabitSchedule = {
        id: crypto.randomUUID(),
        habitId: habit.id,
        weekdays: [...command.days],
        effectiveFrom: today,
        effectiveTo: null,
        createdAt: now,
      };
      base.habits.push(habit);
      base.schedules.push(schedule);
      changes.push(
        { store: 'habits', id: habit.id, before: null, after: habit },
        { store: 'schedules', id: schedule.id, before: null, after: schedule },
      );
      break;
    }
    case 'habit-archive': {
      const before = base.habits.find((row) => row.id === command.id);
      if (
        !before ||
        before.deletedAt ||
        habitRestricted(model, command.id) ||
        (before.status === 'archived') === command.archived
      )
        throw new Error('This habit lifecycle action is unavailable.');
      const periods = [...before.archivePeriods];
      const last = periods.at(-1);
      if (
        (last && today < (last.until ?? last.from)) ||
        (!command.archived && !last)
      )
        throw new Error('The saved archive dates do not permit this action.');
      if (command.archived) periods.push({ from: today, until: null });
      else if (last)
        periods[periods.length - 1] = { from: last.from, until: today };
      const after: Habit = {
        ...before,
        archivePeriods: periods,
        archivedAt: command.archived ? now : null,
        status: command.archived ? 'archived' : 'active',
        updatedAt:
          now > before.updatedAt
            ? now
            : toIsoInstant(new Date(Date.parse(before.updatedAt) + 1)),
      };
      base.habits[base.habits.indexOf(before)] = after;
      changes.push({ store: 'habits', id: after.id, before, after });
      break;
    }
    case 'habit-occurrence': {
      const habit = base.habits.find((row) => row.id === command.id);
      const day = command.date;
      if (
        !habit ||
        habit.deletedAt ||
        habit.status !== 'active' ||
        habitRestricted(model, command.id) ||
        !isLocalDate(day) ||
        day > today ||
        habitActivityOn(habit, day) !== 'active' ||
        !scheduleOn(
          base.schedules.filter((row) => row.habitId === habit.id),
          day,
        )?.weekdays.includes(weekdayOf(day))
      )
        throw new Error(
          'This habit occurrence cannot be changed in the compatibility service.',
        );
      const prior = base.completions.find(
        (row) => row.habitId === habit.id && row.scheduledDate === day,
      );
      if (!!prior === command.done)
        throw new Error('Habit occurrence already has that state.');
      if (prior) {
        base.completions.splice(base.completions.indexOf(prior), 1);
        changes.push({
          store: 'completions',
          id: prior.id,
          before: prior,
          after: null,
        });
      } else {
        const after: HabitCompletion = {
          id: crypto.randomUUID(),
          habitId: habit.id,
          habitNameSnapshot: habit.name,
          scheduledDate: day,
          completedAt: now,
        };
        base.completions.push(after);
        changes.push({
          store: 'completions',
          id: after.id,
          before: null,
          after,
        });
      }
      break;
    }
    case 'focus-task': {
      const before = base.sessions.find((row) => row.id === command.id);
      const linked = command.taskId === null ? null : task(command.taskId);
      if (
        !before ||
        extensions.focusTombstones.some((row) => row.sessionId === before.id) ||
        linked?.deletedAt
      )
        throw new Error('This Focus history association is unavailable.');
      const after: FocusSession = {
        ...before,
        taskId: linked?.id ?? null,
        taskTitleSnapshot: linked?.title ?? null,
      };
      base.sessions[base.sessions.indexOf(before)] = after;
      changes.push({ store: 'sessions', id: before.id, before, after });
      break;
    }
    case 'settings': {
      const { settings } = base;
      base.settings = {
        preferences: {
          ...settings.preferences,
          appearance: command.appearance,
        },
        workspace: {
          ...(settings.workspace ?? defaultFocusSettings),
          ...command.focus,
          weekStartsOn: command.weekStart,
        },
      };
      break;
    }
    default:
      throw new Error('Unsupported compatibility operation.');
  }
  model.workspace = {
    ...model.workspace,
    snapshotId: crypto.randomUUID(),
    sourceRevision: model.workspace.sourceRevision + 1,
  };
  model.base.exportedAt = now;
  return { model, changes };
}
